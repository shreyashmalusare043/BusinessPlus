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
  if (!token) return jsonResponse({ error: 'Please sign in to purchase credits' }, 401);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const razorpayKeyId = Deno.env.get('RAZORPAY_KEY_ID');
  const razorpayKeySecret = Deno.env.get('RAZORPAY_KEY_SECRET') || Deno.env.get('RAZORPAY_SECRET');
  if (!supabaseUrl || !serviceRoleKey || !razorpayKeyId || !razorpayKeySecret) {
    console.error('GST credit purchase environment is not fully configured');
    return jsonResponse({ error: 'GST credit payments are not configured' }, 500);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  try {
    const { data: userResult, error: userError } = await admin.auth.getUser(token);
    if (userError || !userResult.user) return jsonResponse({ error: 'Please sign in again' }, 401);

    const receipt = `gst_${crypto.randomUUID().replace(/-/g, '').slice(0, 32)}`;
    const razorpayResponse = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${btoa(`${razorpayKeyId}:${razorpayKeySecret}`)}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: 25000,
        currency: 'INR',
        receipt,
        notes: {
          product: 'gst_verification_credits',
          user_id: userResult.user.id,
          credits: '250',
        },
      }),
    });

    const orderBody = await razorpayResponse.json().catch(() => null);
    if (!razorpayResponse.ok || typeof orderBody?.id !== 'string') {
      console.error('Razorpay GST credit order creation failed:', razorpayResponse.status);
      return jsonResponse({ error: 'Unable to create GST credit payment order' }, 502);
    }

    const { error: purchaseError } = await admin
      .from('gst_verification_credit_purchases')
      .insert({
        user_id: userResult.user.id,
        razorpay_order_id: orderBody.id,
        amount_paise: 25000,
        credits: 250,
      });

    if (purchaseError) {
      console.error('Failed to store GST credit purchase order:', purchaseError);
      return jsonResponse({ error: 'Unable to save GST credit order' }, 500);
    }

    return jsonResponse({
      order_id: orderBody.id,
      key_id: razorpayKeyId,
      amount: 25000,
      currency: 'INR',
      credits: 250,
    });
  } catch (error) {
    console.error('GST credit order failed:', error);
    return jsonResponse({ error: 'Unable to create GST credit order' }, 500);
  }
});
