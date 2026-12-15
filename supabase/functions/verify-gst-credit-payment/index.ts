export {};

// @ts-ignore Deno resolves npm specifiers in Supabase Edge Functions.
import { createClient } from 'npm:@supabase/supabase-js@2';

declare const Deno: {
  env: {
    get(name: string): string | undefined;
  };
  serve(handler: (req: Request) => Response | Promise<Response>): unknown;
};

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(body: unknown, status = 200) {
  return Response.json(body, { status, headers: corsHeaders });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return jsonResponse({ error: 'Please sign in to verify the payment' }, 401);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const razorpayKeyId = Deno.env.get('RAZORPAY_KEY_ID');
  const razorpayKeySecret = Deno.env.get('RAZORPAY_KEY_SECRET') || Deno.env.get('RAZORPAY_SECRET');
  if (!supabaseUrl || !serviceRoleKey || !razorpayKeyId || !razorpayKeySecret) {
    console.error('GST credit payment environment is not fully configured');
    return jsonResponse({ error: 'GST credit payments are not configured' }, 500);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  try {
    const { data: userResult, error: userError } = await admin.auth.getUser(token);
    if (userError || !userResult.user) return jsonResponse({ error: 'Please sign in again' }, 401);

    const body = await req.json();
    const orderId = typeof body?.razorpay_order_id === 'string' ? body.razorpay_order_id : '';
    const paymentId = typeof body?.razorpay_payment_id === 'string' ? body.razorpay_payment_id : '';
    const signature = typeof body?.razorpay_signature === 'string' ? body.razorpay_signature : '';
    if (!orderId || !paymentId || !/^[a-f0-9]{64}$/i.test(signature)) {
      return jsonResponse({ error: 'Invalid Razorpay payment details' }, 400);
    }

    const { data: purchase, error: purchaseError } = await admin
      .from('gst_verification_credit_purchases')
      .select('razorpay_order_id, razorpay_payment_id, amount_paise, credits, status')
      .eq('user_id', userResult.user.id)
      .eq('razorpay_order_id', orderId)
      .maybeSingle();
    if (purchaseError) throw purchaseError;
    if (!purchase) return jsonResponse({ error: 'GST credit order was not found' }, 404);

    if (purchase.status === 'paid') {
      if (purchase.razorpay_payment_id !== paymentId) {
        return jsonResponse({ error: 'This GST credit order has already been paid' }, 409);
      }
      const { data: balance, error: balanceError } = await admin
        .from('gst_verification_credit_balances')
        .select('credits')
        .eq('user_id', userResult.user.id)
        .single();
      if (balanceError) throw balanceError;
      return jsonResponse({ success: true, paid_credits: balance.credits, already_credited: true });
    }

    if (purchase.amount_paise !== 25000 || purchase.credits !== 250) {
      return jsonResponse({ error: 'GST credit order amount does not match the selected pack' }, 400);
    }

    const cryptoKey = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(razorpayKeySecret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const signatureHexBytes: string[] = signature.match(/.{2}/g) || [];
    const signatureBytes = Uint8Array.from(signatureHexBytes.map((byte) => Number.parseInt(byte, 16)));
    const validSignature = await crypto.subtle.verify(
      'HMAC',
      cryptoKey,
      signatureBytes,
      new TextEncoder().encode(`${orderId}|${paymentId}`),
    );
    if (!validSignature) return jsonResponse({ error: 'Razorpay payment signature is invalid' }, 400);

    const paymentResponse = await fetch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`,
      {
        headers: {
          Authorization: `Basic ${btoa(`${razorpayKeyId}:${razorpayKeySecret}`)}`,
          Accept: 'application/json',
        },
      },
    );
    const payment = await paymentResponse.json().catch(() => null);
    if (!paymentResponse.ok || !payment) {
      console.error('Razorpay payment status lookup failed:', paymentResponse.status);
      return jsonResponse({ error: 'Unable to confirm Razorpay payment status' }, 502);
    }
    if (
      payment.order_id !== orderId ||
      payment.amount !== 25000 ||
      payment.currency !== 'INR' ||
      payment.status !== 'captured'
    ) {
      return jsonResponse({ error: 'Razorpay payment is not captured for this GST credit order' }, 409);
    }

    const { data: grantResult, error: grantError } = await admin.rpc(
      'grant_gst_verification_credits',
      {
        p_user_id: userResult.user.id,
        p_order_id: orderId,
        p_payment_id: paymentId,
        p_signature: signature,
      },
    );
    if (grantError) throw grantError;
    return jsonResponse(grantResult);
  } catch (error) {
    console.error('GST credit payment verification failed:', error);
    return jsonResponse({ error: 'Unable to verify GST credit payment' }, 500);
  }
});
