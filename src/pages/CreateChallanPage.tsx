import { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useForm, useFieldArray } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { toast } from 'sonner';
import { createChallan, createMaterialInventoryMovement, getChallanById, getMyBillsWithItemsByCustomer, getMyCustomers, checkSubscriptionStatus, updateChallan, getAvailableMaterialInventory, getDocumentNumberSettings, getNextChallanNo, updateDocumentNumberSettings } from '@/db/api';
import { Loader2, Plus, Trash2, Crown } from 'lucide-react';
import type { BillWithItems, DeliveryChallanForm, DeliveryChallanItemForm, Customer, MaterialInventoryMovement } from '@/types';
import { getNextDocumentNumber, type DocumentNumberMode } from '@/lib/documentNumbers';

const purposeOptions = [
  { value: 'job_work', label: 'Job Work' },
  { value: 'return_after_job_work', label: 'Return after Job Work' },
  { value: 'repair', label: 'For Repair' },
  { value: 'sample', label: 'For Sample' },
  { value: 'branch_transfer', label: 'Branch Transfer' },
  { value: 'sales', label: 'For Sales' },
];

export default function CreateChallanPage({ isEdit = false }: { isEdit?: boolean }) {
  const [loading, setLoading] = useState(false);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [hasPremium, setHasPremium] = useState(false);
  const [checkingPremium, setCheckingPremium] = useState(true);
  const [availableBills, setAvailableBills] = useState<BillWithItems[]>([]);
  const [selectedBillItems, setSelectedBillItems] = useState<Record<number, string>>({});
  const [availableJobOrders, setAvailableJobOrders] = useState<MaterialInventoryMovement[]>([]);
  const [selectedJobChallanNo, setSelectedJobChallanNo] = useState('');
  const [checkedJobOrderItems, setCheckedJobOrderItems] = useState<string[]>([]);
  const [outwardSourceByRow, setOutwardSourceByRow] = useState<Record<number, string>>({});
  const [challanNumberMode, setChallanNumberMode] = useState<DocumentNumberMode>('serial');
  const [challanNumber, setChallanNumber] = useState('');
  const [challanNumberPreview, setChallanNumberPreview] = useState('');
  const [numberSettingsLoading, setNumberSettingsLoading] = useState(true);
  const [numberSettingsBusy, setNumberSettingsBusy] = useState(false);
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();

  const form = useForm<DeliveryChallanForm>({
    defaultValues: {
      company_challan_no: '',
      challan_date: new Date().toISOString().split('T')[0],
      place_of_supply: '',
      party_name: '',
      party_address: '',
      party_gst: '',
      party_state: '',
      vehicle_number: '',
      purpose: 'job_work',
      items: [
        {
          item_name: '',
          description: '',
          hsn_code: '',
          quantity: 1,
          unit: 'Nos',
        },
      ],
    },
  });

  const { fields, append, remove, replace } = useFieldArray({
    control: form.control,
    name: 'items',
  });

  useEffect(() => {
    checkPremium();
    loadCustomers();
    if (isEdit && id) loadChallan(id);
  }, [isEdit, id]);

  useEffect(() => {
    if (isEdit) return;
    let active = true;

    const loadNumberSettings = async () => {
      try {
        const settings = await getDocumentNumberSettings();
        const preview = settings.challan_mode === 'serial'
          ? await getNextChallanNo(settings.challan_last_number)
          : '';
        if (!active) return;
        setChallanNumberMode(settings.challan_mode);
        setChallanNumber('');
        setChallanNumberPreview(preview);
      } catch (error) {
        console.error('Failed to load delivery challan number settings:', error);
        toast.error('Could not load delivery challan number settings');
      } finally {
        if (active) setNumberSettingsLoading(false);
      }
    };

    void loadNumberSettings();
    return () => {
      active = false;
    };
  }, [isEdit]);

  const loadChallan = async (challanId: string) => {
    try {
      const challan = await getChallanById(challanId);
      setChallanNumber(challan.challan_no);
      form.reset({
        company_challan_no: challan.company_challan_no || '',
        challan_date: challan.challan_date,
        place_of_supply: challan.place_of_supply,
        party_name: challan.party_name,
        party_address: challan.party_address || '',
        party_gst: challan.party_gst || '',
        party_state: challan.party_state || '',
        vehicle_number: challan.vehicle_number || '',
        purpose: challan.purpose,
        items: challan.challan_items.map((item) => ({
          item_name: item.item_name,
          description: item.description || '',
          hsn_code: item.hsn_code || '',
          quantity: item.quantity,
          unit: item.unit,
        })),
      });
    } catch (error: any) {
      toast.error(error.message || 'Failed to load delivery challan');
      navigate('/delivery-challans');
    }
  };

  const checkPremium = async () => {
    try {
      const premium = await checkSubscriptionStatus();
      setHasPremium(premium);
      
      // If not premium, redirect to subscription page
      if (!premium) {
        toast.error('Delivery Challan is a premium feature');
        navigate('/subscription');
      }
    } catch (error) {
      console.error('Failed to check subscription:', error);
      navigate('/subscription');
    } finally {
      setCheckingPremium(false);
    }
  };

  const loadCustomers = async () => {
    try {
      const data = await getMyCustomers();
      setCustomers(data);
    } catch (error) {
      console.error('Failed to load customers:', error);
    }
  };

  const handleCustomerSelect = (customerId: string) => {
    setSelectedCustomerId(customerId);
    setAvailableJobOrders([]);
    setSelectedJobChallanNo('');
    setCheckedJobOrderItems([]);
    setOutwardSourceByRow({});
    const customer = customers.find((c) => c.id === customerId);
    if (customer) {
      form.setValue('party_name', customer.company_name);
      form.setValue('party_address', customer.address || '');
      form.setValue('party_gst', customer.gst_number || '');
      getMyBillsWithItemsByCustomer(customer.company_name)
        .then(setAvailableBills)
        .catch((error) => {
          console.error('Failed to load customer bills:', error);
          toast.error('Failed to load customer bills');
        });
      getAvailableMaterialInventory(customer.company_name)
        .then((movements) => {
          setAvailableJobOrders(movements.filter(
            (movement) => typeof movement.document_number === 'string' && movement.document_number.trim().length > 0,
          ));
          setSelectedJobChallanNo('');
          setCheckedJobOrderItems([]);
          setOutwardSourceByRow({});
        })
        .catch((error) => {
          console.error('Failed to load customer job orders:', error);
          toast.error('Failed to load job orders for this customer');
        });
    }
  };

  const clearOutwardSource = (index: number) => {
    setOutwardSourceByRow((current) => {
      const remaining = { ...current };
      delete remaining[index];
      return remaining;
    });
  };

  const handleBillItemSelect = (index: number, itemId: string) => {
    const bill = availableBills.find((candidate) => candidate.bill_items.some((item) => item.id === itemId));
    const item = bill?.bill_items.find((candidate) => candidate.id === itemId);
    if (!bill || !item) return;
    setSelectedBillItems((current) => ({ ...current, [index]: itemId }));
    clearOutwardSource(index);
    form.setValue(`items.${index}.item_name`, item.item_name);
    form.setValue(`items.${index}.description`, item.description || '');
    form.setValue(`items.${index}.hsn_code`, item.hsn_code || '');
    form.setValue(`items.${index}.quantity`, Number(item.quantity));
    form.setValue(`items.${index}.unit`, item.unit || 'Nos');
  };

  const jobChallanNumbers = [...new Set(
    availableJobOrders
      .map((movement) => typeof movement.document_number === 'string' ? movement.document_number.trim() : '')
      .filter(Boolean),
  )];
  const selectedJobChallanItems = availableJobOrders.filter(
    (movement) => movement.document_number?.trim() === selectedJobChallanNo,
  );
  const addedJobOrderIds = new Set(Object.values(outwardSourceByRow));
  const selectableJobChallanItems = selectedJobChallanItems.filter(
    (movement) => !addedJobOrderIds.has(movement.id),
  );
  const handleAddJobOrderItems = () => {
    const selectedMovements = selectedJobChallanItems.filter((movement) => checkedJobOrderItems.includes(movement.id));
    if (!selectedMovements.length) {
      toast.error('Select at least one product from the job challan');
      return;
    }

    const currentItems = form.getValues('items');
    const existingRows = currentItems
      .map((item, index) => ({ item, sourceId: outwardSourceByRow[index] }))
      .filter(({ item }) => item.item_name.trim());
    const nextSources: Record<number, string> = {};
    existingRows.forEach(({ sourceId }, index) => {
      if (sourceId) nextSources[index] = sourceId;
    });

    const newItems = selectedMovements.map<DeliveryChallanItemForm>((movement, selectedIndex) => {
      nextSources[existingRows.length + selectedIndex] = movement.id;
      return {
        item_name: movement.item_name,
        description: movement.item_description || '',
        hsn_code: movement.hsn_code || '',
        quantity: Number(movement.quantity),
        unit: movement.unit || 'Nos',
      };
    });

    replace([...existingRows.map(({ item }) => item), ...newItems]);
    setOutwardSourceByRow(nextSources);
    setCheckedJobOrderItems([]);
    toast.success(`${newItems.length} item(s) added from challan ${selectedJobChallanNo}`);
  };

  const onSubmit = async (data: DeliveryChallanForm) => {
    if (!isEdit && numberSettingsLoading) return;
    if (!isEdit && challanNumberMode === 'manual' && !challanNumber.trim()) {
      toast.error('Delivery challan number is required in manual mode');
      return;
    }
    if (data.items.length === 0) {
      toast.error('Please add at least one item');
      return;
    }

    for (const [rowIndex, sourceMovementId] of Object.entries(outwardSourceByRow)) {
      const sourceMovement = availableJobOrders.find((movement) => movement.id === sourceMovementId);
      const challanItem = data.items[Number(rowIndex)];
      if (!sourceMovement || !challanItem) continue;
      if (Number(challanItem.quantity) > Number(sourceMovement.quantity)) {
        toast.error(`${sourceMovement.item_name} quantity exceeds the available quantity (${sourceMovement.quantity})`);
        return;
      }
    }

    setLoading(true);
    try {
      const challan = isEdit && id
        ? await updateChallan(id, data, challanNumber)
        : await createChallan(data, challanNumberMode === 'manual' ? challanNumber : undefined);
      if (!isEdit) {
        try {
          for (const [rowIndex, challanItem] of data.items.entries()) {
            const sourceMovementId = outwardSourceByRow[rowIndex];
            const sourceMovement = sourceMovementId
              ? availableJobOrders.find((movement) => movement.id === sourceMovementId)
              : undefined;
            if (sourceMovementId && !sourceMovement) {
              throw new Error(`The linked inventory item for ${challanItem.item_name} is no longer available`);
            }
            const quantity = Number(challanItem.quantity);
            if (sourceMovement && quantity > Number(sourceMovement.quantity)) {
              throw new Error(`${sourceMovement.item_name} quantity exceeds the available quantity (${sourceMovement.quantity})`);
            }
            const inventoryCategory = sourceMovement?.inventory_category
              || (data.purpose === 'sales'
                ? 'sales'
                : data.purpose === 'job_work' || data.purpose === 'return_after_job_work'
                  ? 'job_work'
                  : 'other');
            await createMaterialInventoryMovement({
              movement_type: 'out',
              inventory_category: inventoryCategory,
              movement_date: data.challan_date,
              document_date: data.challan_date,
              item_name: sourceMovement?.item_name || challanItem.item_name,
              hsn_code: sourceMovement?.hsn_code || challanItem.hsn_code || '',
              quantity,
              unit: challanItem.unit || sourceMovement?.unit || 'Nos',
              unit_price: Number(sourceMovement?.unit_price || 0),
              party_name: sourceMovement?.party_name || data.party_name,
              document_number: challan.challan_no,
              purchase_order_number: sourceMovement?.purchase_order_number || '',
              item_description: sourceMovement?.item_description || challanItem.description || '',
              document_type: 'delivery_challan',
              notes: `Outward from delivery challan ${challan.challan_no}`,
              ...(sourceMovement ? { source_inward_id: sourceMovement.id } : {}),
            }, { source: 'challan', documentId: challan.id });
          }
        } catch (outwardError: any) {
          console.error('Delivery challan created but inventory outward failed:', outwardError);
          toast.error(`Delivery challan ${challan.challan_no} was created, but inventory outward failed: ${outwardError.message || 'Unknown error'}`);
          navigate(`/delivery-challans/${challan.id}`);
          return;
        }
      }
      toast.success(isEdit ? 'Delivery challan updated successfully' : 'Delivery challan created successfully');
      navigate(`/delivery-challans/${challan.id}`);
    } catch (error: any) {
      toast.error(error.message || 'Failed to create delivery challan');
    } finally {
      setLoading(false);
    }
  };

  const toggleChallanNumberMode = async () => {
    setNumberSettingsBusy(true);
    try {
      if (challanNumberMode === 'serial') {
        await updateDocumentNumberSettings({ challan_mode: 'manual' });
        setChallanNumberMode('manual');
        setChallanNumber('');
      } else {
        const currentNumber = challanNumber.trim();
        if (!currentNumber) {
          toast.error('Enter a delivery challan number before switching to serial mode');
          return;
        }
        const nextNumber = getNextDocumentNumber(currentNumber);
        await updateDocumentNumberSettings({
          challan_mode: 'serial',
          challan_last_number: currentNumber,
        });
        setChallanNumberMode('serial');
        setChallanNumberPreview(nextNumber);
      }
    } catch (error) {
      console.error('Failed to update delivery challan number mode:', error);
      toast.error(error instanceof Error ? error.message : 'Could not update delivery challan number mode');
    } finally {
      setNumberSettingsBusy(false);
    }
  };

  // Show loading while checking premium status
  if (checkingPremium) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  // If not premium, show upgrade prompt (shouldn't reach here due to redirect, but safety check)
  if (!hasPremium) {
    return (
      <div className="space-y-6">
        <h1 className="text-3xl font-bold">{isEdit ? 'Edit Delivery Challan' : 'Create Delivery Challan'}</h1>
        <Alert className="border-orange-500 bg-orange-50 dark:bg-orange-950">
          <Crown className="h-4 w-4 text-orange-600" />
          <AlertTitle className="text-orange-900 dark:text-orange-100">Premium Feature</AlertTitle>
          <AlertDescription className="text-orange-800 dark:text-orange-200">
            Delivery Challan is available only for paid subscribers.
            <Button 
              variant="link" 
              className="p-0 h-auto ml-1 text-orange-600 hover:text-orange-700"
              onClick={() =>
                navigate('/help', {
                  state: {
                    subject: 'Premium access request',
                    message: 'I would like to request premium access for Delivery Challan. Please contact me with the next steps.',
                  },
                })
              }
            >
              Upgrade now
            </Button> to unlock this feature.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl font-bold sm:text-3xl">Create Delivery Challan</h1>
        <Button variant="outline" onClick={() => navigate('/delivery-challans')}>
          Cancel
        </Button>
      </div>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Party Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Customer Selection */}
              <div>
                <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
                  Select Party (Optional)
                </label>
                <Select value={selectedCustomerId} onValueChange={handleCustomerSelect}>
                  <SelectTrigger className="mt-2">
                    <SelectValue placeholder="Select from saved customers" />
                  </SelectTrigger>
                  <SelectContent>
                    {customers.map((customer) => (
                      <SelectItem key={customer.id} value={customer.id}>
                        {customer.company_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="party_name"
                  rules={{ required: 'Party name is required' }}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Party Name *</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder="Enter party name" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="challan_date"
                  rules={{ required: 'Challan date is required' }}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Challan Date *</FormLabel>
                      <FormControl>
                        <Input {...field} type="date" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                <div className="space-y-2">
                  <label htmlFor="delivery-challan-number" className="text-sm font-medium">Delivery Challan No. *</label>
                  <Input
                    id="delivery-challan-number"
                    value={isEdit || challanNumberMode === 'manual' ? challanNumber : challanNumberPreview}
                    onChange={(event) => setChallanNumber(event.target.value)}
                    placeholder={challanNumberMode === 'manual' || isEdit ? 'Enter delivery challan number' : 'Generating challan number...'}
                    readOnly={!isEdit && challanNumberMode === 'serial'}
                    disabled={!isEdit && (numberSettingsLoading || numberSettingsBusy)}
                    required
                  />
                </div>
                {!isEdit && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void toggleChallanNumberMode()}
                    disabled={numberSettingsLoading || numberSettingsBusy}
                  >
                    {challanNumberMode === 'serial' ? 'Convert to manual' : 'Convert to serial'}
                  </Button>
                )}
              </div>

              <FormField
                control={form.control}
                name="company_challan_no"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Company Challan No. (Optional)</FormLabel>
                    <FormControl>
                      <Input {...field} value={field.value || ''} placeholder="Enter company challan number" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="party_address"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Party Address</FormLabel>
                    <FormControl>
                      <Textarea {...field} placeholder="Enter party address" rows={2} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <FormField
                  control={form.control}
                  name="party_gst"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Party GSTIN</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder="Enter GSTIN" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="party_state"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Party State</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder="Enter state" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="place_of_supply"
                  rules={{ required: 'Place of supply is required' }}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Place of Supply *</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder="Enter place" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="vehicle_number"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Vehicle No. (Optional)</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder="Enter vehicle number" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <FormField
                control={form.control}
                name="purpose"
                rules={{ required: 'Purpose is required' }}
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Purpose of Delivery *</FormLabel>
                    <Select onValueChange={field.onChange} defaultValue={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Select purpose" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {purposeOptions.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle>Items</CardTitle>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    append({
                      item_name: '',
                      description: '',
                      hsn_code: '',
                      quantity: 1,
                      unit: 'Nos',
                    })
                  }
                >
                  <Plus className="mr-2 h-4 w-4" />
                  Add Item
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="rounded-md bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
                Every item on this delivery challan is recorded as inventory outward when the challan is created.
              </p>
              {jobChallanNumbers.length > 0 && (
                <div className="space-y-3 rounded-md border p-4">
                  <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                    <div className="space-y-2">
                      <Label>Job Challan No.</Label>
                      <Select
                        value={selectedJobChallanNo}
                        onValueChange={(value) => {
                          setSelectedJobChallanNo(value);
                          setCheckedJobOrderItems([]);
                        }}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Select job challan number" />
                        </SelectTrigger>
                        <SelectContent>
                          {jobChallanNumbers.map((challanNo) => (
                            <SelectItem key={challanNo} value={challanNo}>{challanNo}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <Button
                      type="button"
                      onClick={handleAddJobOrderItems}
                      disabled={checkedJobOrderItems.length === 0}
                    >
                      Add Selected Items ({checkedJobOrderItems.length})
                    </Button>
                  </div>
                  {selectedJobChallanNo && (
                    selectableJobChallanItems.length === 0 ? (
                      <p className="text-sm text-muted-foreground">All available products from this challan are already in the delivery challan.</p>
                    ) : (
                      <div className="space-y-2">
                        {selectableJobChallanItems.map((movement) => (
                          <label key={movement.id} className="flex cursor-pointer items-start gap-3 rounded-md border p-3">
                            <Checkbox
                              checked={checkedJobOrderItems.includes(movement.id)}
                              onCheckedChange={(checked) => {
                                setCheckedJobOrderItems((current) => checked
                                  ? [...current, movement.id]
                                  : current.filter((id) => id !== movement.id));
                              }}
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block font-medium">{movement.item_name}</span>
                              <span className="text-sm text-muted-foreground">
                                Available: {Number(movement.quantity)} {movement.unit}
                                {movement.hsn_code ? ` · HSN: ${movement.hsn_code}` : ''}
                              </span>
                            </span>
                          </label>
                        ))}
                      </div>
                    )
                  )}
                </div>
              )}
              <div className="overflow-x-auto">
                <Table className="min-w-[760px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[200px]">Item Name</TableHead>
                      <TableHead className="w-[250px]">Description</TableHead>
                      <TableHead className="w-[120px]">HSN/SAC</TableHead>
                      <TableHead className="w-[100px]">Quantity</TableHead>
                      <TableHead className="w-[100px]">Unit</TableHead>
                      <TableHead className="w-[80px]"></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {fields.map((field, index) => (
                      <TableRow key={field.id}>
                      <TableCell>
                        <FormField
                          control={form.control}
                          name={`items.${index}.item_name`}
                          rules={{ required: 'Required' }}
                          render={({ field }) => (
                            <FormItem>
                              <div className="flex items-start gap-2">
                                <FormControl>
                                  <Input
                                    {...field}
                                    placeholder="Item name"
                                    className="min-w-0 flex-1"
                                    onChange={(event) => {
                                      field.onChange(event);
                                      clearOutwardSource(index);
                                    }}
                                  />
                                </FormControl>
                                {availableBills.some((bill) => bill.bill_items.length > 0) && (
                                  <Select value={selectedBillItems[index] || ''} onValueChange={(value) => handleBillItemSelect(index, value)}>
                                    <SelectTrigger className="w-36 shrink-0" aria-label="Select item from bill">
                                      <SelectValue placeholder="Bill Item" />
                                    </SelectTrigger>
                                    <SelectContent className="w-[360px] max-w-[calc(100vw-2rem)]">
                                      {availableBills.flatMap((bill) => bill.bill_items.map((item) => (
                                        <SelectItem key={item.id} value={item.id} className="max-w-[340px] truncate">
                                          {bill.bill_no} - {item.item_name} ({Number(item.quantity)} {item.unit})
                                        </SelectItem>
                                      )))}
                                    </SelectContent>
                                  </Select>
                                )}
                              </div>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </TableCell>
                      <TableCell>
                        <FormField
                          control={form.control}
                          name={`items.${index}.description`}
                          render={({ field }) => (
                            <FormItem>
                              <FormControl>
                                <Input
                                  {...field}
                                  placeholder="Description"
                                  onChange={(event) => {
                                    field.onChange(event);
                                    clearOutwardSource(index);
                                  }}
                                />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </TableCell>
                      <TableCell>
                        <FormField
                          control={form.control}
                          name={`items.${index}.hsn_code`}
                          render={({ field }) => (
                            <FormItem>
                              <FormControl>
                                <Input
                                  {...field}
                                  placeholder="HSN/SAC"
                                  onChange={(event) => {
                                    field.onChange(event);
                                    clearOutwardSource(index);
                                  }}
                                />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </TableCell>
                      <TableCell>
                        <FormField
                          control={form.control}
                          name={`items.${index}.quantity`}
                          rules={{ required: 'Required', min: { value: 0.01, message: 'Must be > 0' } }}
                          render={({ field }) => (
                            <FormItem>
                              <FormControl>
                                <Input
                                  {...field}
                                  type="number"
                                  step="0.01"
                                  onChange={(e) => field.onChange(parseFloat(e.target.value))}
                                />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </TableCell>
                      <TableCell>
                        <FormField
                          control={form.control}
                          name={`items.${index}.unit`}
                          render={({ field }) => (
                            <FormItem>
                              <FormControl>
                                <Input
                                  {...field}
                                  placeholder="Unit"
                                  onChange={(event) => {
                                    field.onChange(event);
                                    clearOutwardSource(index);
                                  }}
                                />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </TableCell>
                      <TableCell>
                        {fields.length > 1 && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              remove(index);
                              setOutwardSourceByRow((current) => Object.fromEntries(
                                Object.entries(current)
                                  .filter(([rowIndex]) => Number(rowIndex) !== index)
                                  .map(([rowIndex, sourceId]) => [
                                    Number(rowIndex) > index ? Number(rowIndex) - 1 : Number(rowIndex),
                                    sourceId,
                                  ]),
                              ));
                            }}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end sm:gap-4">
            <Button type="button" variant="outline" onClick={() => navigate('/delivery-challans')}>
              Cancel
            </Button>
            <Button type="submit" disabled={loading || (!isEdit && numberSettingsLoading)}>
              {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Create Delivery Challan
            </Button>
          </div>
        </form>
      </Form>
    </div>
  );
}
