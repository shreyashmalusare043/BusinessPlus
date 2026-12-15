import { supabase } from './supabase';
import type { WorkOrder, WorkOrderItemForm, WorkOrderWithDetails, WorkOrderForm } from '@/types';

function normalizeWorkOrderItems(workOrderData: WorkOrderForm): WorkOrderItemForm[] {
  const hasLineItems = Boolean(workOrderData.items?.length);
  const items = hasLineItems
    ? workOrderData.items
    : [{
        item_name: workOrderData.job_name,
        quantity_ordered: workOrderData.quantity_ordered,
        quantity_returned: workOrderData.quantity_returned || 0,
        rate_per_piece: workOrderData.rate_per_piece || 0,
        total_value: workOrderData.total_value,
      }];

  if (items.some((item) =>
    !item.item_name.trim()
    || !Number.isFinite(item.quantity_ordered)
    || item.quantity_ordered <= 0
    || !Number.isFinite(item.quantity_returned)
    || item.quantity_returned < 0
    || item.quantity_returned > item.quantity_ordered
    || !Number.isFinite(item.rate_per_piece)
    || item.rate_per_piece < 0
  )) {
    throw new Error('Each work order item needs a name, valid quantity, and valid rate');
  }

  return items.map((item) => ({
    id: item.id,
    item_name: item.item_name.trim(),
    quantity_ordered: Number(item.quantity_ordered),
    quantity_returned: Number(item.quantity_returned),
    rate_per_piece: Number(item.rate_per_piece),
    total_value: hasLineItems
      ? Number(item.quantity_ordered) * Number(item.rate_per_piece)
      : Number(item.total_value || 0),
    quantity_completed: item.quantity_completed || 0,
  }));
}

async function attachWorkOrderItems(orders: WorkOrder[]): Promise<WorkOrder[]> {
  if (orders.length === 0) return orders;

  const { data, error } = await supabase
    .from('work_order_items_with_progress')
    .select('*')
    .in('work_order_id', orders.map((order) => order.id))
    .order('created_at', { ascending: true });

  if (error) throw error;

  const itemsByOrder = new Map<string, NonNullable<WorkOrder['items']>>();
  (data || []).forEach((item) => {
    const items = itemsByOrder.get(item.work_order_id) || [];
    items.push(item);
    itemsByOrder.set(item.work_order_id, items);
  });

  return orders.map((order) => ({ ...order, items: itemsByOrder.get(order.id) || [] }));
}

async function filterPurchaseGeneratedWorkOrders(orders: WorkOrder[]): Promise<WorkOrder[]> {
  const generatedOrders = orders.filter(
    (order) => order.notes?.startsWith('Auto-created from Material Inventory') && order.notes.includes('P.O. No.:'),
  );
  if (generatedOrders.length === 0) return orders;

  const { data: purchaseMovements, error } = await supabase
    .from('material_inventory_movements')
    .select('party_name, item_name, movement_date, quantity, unit_price, purchase_order_number, document_number')
    .eq('source', 'purchase_order')
    .eq('movement_type', 'in')
    .eq('inventory_category', 'purchase');

  if (error) {
    console.error('Error fetching purchase inventory links for work orders:', error);
    throw error;
  }

  const purchaseGeneratedIds = new Set(
    generatedOrders
      .filter((order) => purchaseMovements?.some((movement) => {
        if (!movement.purchase_order_number || !movement.document_number) return false;
        return (
          order.company_name === movement.party_name
          && order.job_name === movement.item_name
          && order.work_start_date === movement.movement_date
          && Number(order.quantity_ordered) === Number(movement.quantity)
          && Number(order.rate_per_piece) === Number(movement.unit_price)
          && order.notes?.includes(`P.O. No.: ${movement.purchase_order_number}`)
          && order.notes.includes(`Document No.: ${movement.document_number}`)
        );
      }))
      .map((order) => order.id),
  );

  return orders.filter((order) => !purchaseGeneratedIds.has(order.id));
}

// Generate work order number
export async function generateWorkOrderNumber(): Promise<string> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('User not authenticated');

  const { count } = await supabase
    .from('work_orders')
    .select('*', { count: 'exact', head: true })
    .eq('user_id', user.id);

  const orderNumber = (count || 0) + 1;
  return `WO-${String(orderNumber).padStart(5, '0')}`;
}

// Get all work orders for the current user only
export async function getWorkOrders(): Promise<WorkOrder[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('User not authenticated');

  const { data, error } = await supabase
    .from('work_orders_with_progress')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching work orders:', error);
    return [];
  }

  const visibleOrders = await filterPurchaseGeneratedWorkOrders(Array.isArray(data) ? data : []);
  return attachWorkOrderItems(visibleOrders);
}

// Get work order by ID with details - only for current user
export async function getWorkOrderById(id: string): Promise<WorkOrderWithDetails | null> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('User not authenticated');

  // Fetch work order with progress from view - only if it belongs to current user
  const { data: workOrder, error } = await supabase
    .from('work_orders_with_progress')
    .select('*')
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle();

  if (error || !workOrder) {
    console.error('Error fetching work order:', error);
    return null;
  }

  const [visibleWorkOrder] = await filterPurchaseGeneratedWorkOrders([workOrder]);
  if (!visibleWorkOrder) return null;
  const [workOrderWithItems] = await attachWorkOrderItems([visibleWorkOrder]);

  // Fetch customer details if customer_id exists
  let customer = null;
  if (workOrderWithItems.customer_id) {
    const { data: customerData } = await supabase
      .from('customers')
      .select('*')
      .eq('id', workOrderWithItems.customer_id)
      .maybeSingle();
    customer = customerData;
  }

  // Fetch linked work logs
  const { data: workLogs } = await supabase
    .from('work_logs')
    .select('*')
    .eq('work_order_id', id)
    .order('log_date', { ascending: false });

  // Calculate work log statistics
  const workLogsArray = Array.isArray(workLogs) ? workLogs : [];
  const completedTasks = workLogsArray.filter(log => log.work_type === 'inhouse').length;
  const totalPictures = 0;
  const remainingTasks = 0;

  return {
    ...workOrderWithItems,
    customer: customer || undefined,
    work_logs: workLogsArray,
    work_logs_count: workLogsArray.length,
    completed_tasks: completedTasks,
    total_pictures: totalPictures,
    remaining_tasks: remainingTasks,
  };
}

// Create work order
export async function createWorkOrder(workOrderData: WorkOrderForm): Promise<WorkOrder | null> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    console.error('User not authenticated');
    return null;
  }

  const items = normalizeWorkOrderItems(workOrderData);
  const totalQuantity = items.reduce((total, item) => total + item.quantity_ordered, 0);
  const totalReturned = items.reduce((total, item) => total + item.quantity_returned, 0);
  const totalValue = items.reduce((total, item) => total + item.total_value, 0);
  const workOrderNumber = await generateWorkOrderNumber();

  const { data, error } = await supabase
    .from('work_orders')
    .insert({
      user_id: user.id,
      work_order_number: workOrderNumber,
      company_name: workOrderData.company_name,
      customer_id: workOrderData.customer_id || null,
      job_name: items[0].item_name,
      rate_per_piece: totalQuantity > 0 ? totalValue / totalQuantity : 0,
      total_value: totalValue,
      quantity_ordered: totalQuantity,
      quantity_returned: totalReturned,
      setup_count: workOrderData.setup_count || 0,
      setup_completed: workOrderData.setup_completed || 0,
      work_start_date: workOrderData.work_start_date,
      completion_date: workOrderData.completion_date || null,
      status: workOrderData.status || 'pending',
      notes: workOrderData.notes || null,
    })
    .select()
    .single();

  if (error) {
    console.error('Error creating work order:', error);
    return null;
  }

  const { error: itemsError } = await supabase.rpc('replace_work_order_items', {
    p_work_order_id: data.id,
    p_items: items,
  });

  if (itemsError) {
    const { error: cleanupError } = await supabase.from('work_orders').delete().eq('id', data.id).eq('user_id', user.id);
    if (cleanupError) {
      console.error('Failed to clean up incomplete work order:', cleanupError);
      throw new Error(`Work order was created but its items could not be saved: ${itemsError.message}`);
    }
    throw itemsError;
  }

  return data;
}

// Update work order - only for current user
export async function updateWorkOrder(
  id: string,
  updates: Partial<WorkOrderForm>
): Promise<WorkOrder | null> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('User not authenticated');

  const { items, ...parentUpdates } = updates;
  if (items) {
    const normalizedItems = normalizeWorkOrderItems({ ...updates } as WorkOrderForm);
    const { error: itemsError } = await supabase.rpc('replace_work_order_items', {
      p_work_order_id: id,
      p_items: normalizedItems,
    });
    if (itemsError) throw itemsError;
  }

  const { data, error } = await supabase
    .from('work_orders')
    .update(parentUpdates)
    .eq('id', id)
    .eq('user_id', user.id)
    .select()
    .single();

  if (error) {
    console.error('Error updating work order:', error);
    return null;
  }

  return data;
}

// Delete work order - only for current user
export async function deleteWorkOrder(id: string): Promise<boolean> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('User not authenticated');

  const { error } = await supabase
    .from('work_orders')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id);

  if (error) {
    console.error('Error deleting work order:', error);
    return false;
  }

  return true;
}

// Get work orders by status - only for current user
export async function getWorkOrdersByStatus(status: string): Promise<WorkOrder[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('User not authenticated');

  const { data, error } = await supabase
    .from('work_orders_with_progress')
    .select('*')
    .eq('user_id', user.id)
    .eq('status', status)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching work orders by status:', error);
    return [];
  }

  const visibleOrders = await filterPurchaseGeneratedWorkOrders(Array.isArray(data) ? data : []);
  return attachWorkOrderItems(visibleOrders);
}

// Get work orders by customer - only for current user
export async function getWorkOrdersByCustomer(customerId: string): Promise<WorkOrder[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('User not authenticated');

  const { data, error } = await supabase
    .from('work_orders_with_progress')
    .select('*')
    .eq('user_id', user.id)
    .eq('customer_id', customerId)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching work orders by customer:', error);
    return [];
  }

  const visibleOrders = await filterPurchaseGeneratedWorkOrders(Array.isArray(data) ? data : []);
  return attachWorkOrderItems(visibleOrders);
}

// Link work log to work order
export async function linkWorkLogToWorkOrder(
  workLogId: string,
  workOrderId: string
): Promise<boolean> {
  const { error } = await supabase
    .from('work_logs')
    .update({ work_order_id: workOrderId })
    .eq('id', workLogId);

  if (error) {
    console.error('Error linking work log to work order:', error);
    return false;
  }

  return true;
}

// Unlink work log from work order
export async function unlinkWorkLogFromWorkOrder(workLogId: string): Promise<boolean> {
  const { error } = await supabase
    .from('work_logs')
    .update({ work_order_id: null })
    .eq('id', workLogId);

  if (error) {
    console.error('Error unlinking work log from work order:', error);
    return false;
  }

  return true;
}

// Get active work orders (pending or in_progress) for Work Track dropdown
export async function getActiveWorkOrders(): Promise<WorkOrder[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('User not authenticated');

  const { data, error } = await supabase
    .from('work_orders_with_progress')
    .select('*')
    .eq('user_id', user.id)
    .in('status', ['pending', 'in_progress'])
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching active work orders:', error);
    return [];
  }

  const visibleOrders = await filterPurchaseGeneratedWorkOrders(Array.isArray(data) ? data : []);
  return attachWorkOrderItems(visibleOrders);
}
