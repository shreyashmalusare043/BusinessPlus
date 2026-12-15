import { supabase } from '@/db/supabase';

export type GstVerificationCategory = 'customer' | 'supplier';

export interface GstQuota {
  category: GstVerificationCategory;
  free_limit: number;
  free_used: number;
  free_remaining: number;
  paid_credits: number;
}

export interface GstVerificationResult {
  gstin?: string;
  legal_name?: string;
  trade_name?: string | null;
  status?: string;
  address?: string;
  pincode?: string;
  state_code?: string;
  quota: GstQuota;
  cache_source: 'account' | 'shared' | 'provider';
  api_call_made: boolean;
}

interface GstCreditOrder {
  order_id: string;
  key_id: string;
  amount: number;
  currency: 'INR';
  credits: number;
}

interface RazorpayPaymentResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayOptions {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  handler: (response: RazorpayPaymentResponse) => void | Promise<void>;
  modal: { ondismiss: () => void };
}

type RazorpayConstructor = new (options: RazorpayOptions) => { open: () => void };

function getRazorpayConstructor() {
  return (window as Window & { Razorpay?: RazorpayConstructor }).Razorpay;
}

async function loadRazorpayCheckout(): Promise<RazorpayConstructor> {
  const existingConstructor = getRazorpayConstructor();
  if (existingConstructor) return existingConstructor;

  const src = 'https://checkout.razorpay.com/v1/checkout.js';
  let script = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
  if (!script) {
    script = document.createElement('script');
    script.src = src;
    script.async = true;
    document.body.appendChild(script);
  }

  await new Promise<void>((resolve, reject) => {
    script?.addEventListener('load', () => resolve(), { once: true });
    script?.addEventListener('error', () => reject(new Error('Could not load Razorpay checkout')), { once: true });
  });

  const constructor = getRazorpayConstructor();
  if (!constructor) throw new Error('Razorpay checkout did not initialize');
  return constructor;
}

async function functionError(error: { message: string; context?: unknown }): Promise<Error> {
  if (error.context instanceof Response) {
    const body = await error.context.clone().json().catch(() => null);
    if (typeof body?.error === 'string') return new Error(body.error);
  }
  if (error.context instanceof Error) return new Error(error.context.message);
  return new Error(error.message);
}

export async function getGstVerificationQuota(category: GstVerificationCategory): Promise<GstQuota> {
  const { data, error } = await supabase.functions.invoke<GstQuota>('gst-lookup', {
    body: { action: 'usage', category },
  });
  if (error) throw await functionError(error);
  if (!data) throw new Error('GST quota information is unavailable');
  return data;
}

export async function verifyGstNumber(
  gstNumber: string,
  category: GstVerificationCategory,
): Promise<GstVerificationResult> {
  const { data, error } = await supabase.functions.invoke<GstVerificationResult>('gst-lookup', {
    body: { gstNumber, category },
  });
  if (error) throw await functionError(error);
  if (!data) throw new Error('GST verification returned no company details');
  return data;
}

export async function purchaseGstVerificationCredits(
  onComplete: (quota: GstQuota) => void,
  category: GstVerificationCategory,
): Promise<void> {
  const Razorpay = await loadRazorpayCheckout();
  const { data: order, error: orderError } = await supabase.functions.invoke<GstCreditOrder>(
    'create-gst-credit-order',
    { body: {} },
  );
  if (orderError) throw await functionError(orderError);
  if (!order?.order_id || !order.key_id) throw new Error('Unable to create GST credit payment order');

  await new Promise<void>((resolve, reject) => {
    let paymentStarted = false;
    const checkout = new Razorpay({
      key: order.key_id,
      amount: order.amount,
      currency: order.currency,
      name: 'BusinessPlus',
      description: '250 GST verification credits',
      order_id: order.order_id,
      handler: async (payment) => {
        paymentStarted = true;
        try {
          const { error: verifyError } = await supabase.functions.invoke(
            'verify-gst-credit-payment',
            { body: payment },
          );
          if (verifyError) throw await functionError(verifyError);
          const quota = await getGstVerificationQuota(category);
          onComplete(quota);
          resolve();
        } catch (error) {
          reject(
            new Error(
              `Payment was received but credits could not be confirmed yet. Retry verification or contact support. ${
                error instanceof Error ? error.message : ''
              }`,
            ),
          );
        }
      },
      modal: {
        ondismiss: () => {
          if (!paymentStarted) reject(new Error('Payment cancelled'));
        },
      },
    });
    checkout.open();
  });
}
