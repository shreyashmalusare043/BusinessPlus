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

const gstinPattern = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

interface GstDetails {
  gstin?: string;
  legal_name?: string;
  trade_name?: string | null;
  status?: string;
  address?: string;
  pincode?: string;
  state_code?: string;
}

interface ProviderResponse {
  success?: boolean;
  error?: string;
  data?: GstDetails;
}

type GstCategory = 'customer' | 'supplier';

function jsonResponse(body: unknown, status = 200) {
  return Response.json(body, { status, headers: corsHeaders });
}

function isCategory(value: unknown): value is GstCategory {
  return value === 'customer' || value === 'supplier';
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

  const authorization = req.headers.get('authorization');
  const token = authorization?.replace(/^Bearer\s+/i, '');
  if (!token) return jsonResponse({ error: 'Please sign in to verify a GSTIN' }, 401);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    console.error('Supabase service environment is not configured for GST lookup');
    return jsonResponse({ error: 'GST verification is not configured' }, 500);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  try {
    const body = await req.json();
    if (!body || typeof body !== 'object') {
      return jsonResponse({ error: 'Invalid request body' }, 400);
    }

    const requestBody = body as Record<string, unknown>;
    const category = requestBody.category;
    if (!isCategory(category)) {
      return jsonResponse({ error: 'Verification category must be customer or supplier' }, 400);
    }

    const { data: userResult, error: userError } = await admin.auth.getUser(token);
    if (userError || !userResult.user) return jsonResponse({ error: 'Please sign in again' }, 401);
    const userId = userResult.user.id;

    if (requestBody.action === 'usage') {
      const { data, error } = await admin.rpc('get_gst_verification_quota', {
        p_user_id: userId,
        p_category: category,
      });
      if (error) throw error;
      return jsonResponse(data);
    }

    const gstNumber =
      typeof requestBody.gstNumber === 'string' ? requestBody.gstNumber.trim().toUpperCase() : '';
    if (!gstinPattern.test(gstNumber)) {
      return jsonResponse({ error: 'Enter a valid 15-character GSTIN' }, 400);
    }

    const { data: reservation, error: reservationError } = await admin.rpc(
      'reserve_gst_verification',
      { p_user_id: userId, p_gstin: gstNumber, p_category: category },
    );
    if (reservationError) throw reservationError;

    if (!reservation?.allowed) {
      const status = reservation?.reason === 'verification_in_progress' ? 409 : 402;
      return jsonResponse(
        {
          error:
            reservation?.reason === 'verification_in_progress'
              ? 'This GSTIN is already being verified. Please wait.'
              : 'Free verifications are used. Buy a ₹250 pack for 250 more verifications.',
          quota: reservation,
        },
        status,
      );
    }

    let reservationPending = !reservation.already_verified;
    const cancelReservation = async () => {
      if (!reservationPending) return;
      const { error } = await admin.rpc('cancel_gst_verification', {
        p_user_id: userId,
        p_gstin: gstNumber,
        p_category: category,
      });
      if (error) console.error('Failed to release GST verification reservation:', error);
      reservationPending = false;
    };
    let sharedCacheLockToken: string | null = null;
    const releaseSharedCacheLock = async () => {
      if (!sharedCacheLockToken) return;
      const { error } = await admin.rpc('release_gst_verification_cache_refresh', {
        p_gstin: gstNumber,
        p_lock_token: sharedCacheLockToken,
      });
      if (error) console.error('Failed to release shared GST cache lock:', error);
      sharedCacheLockToken = null;
    };

    try {
      const { data: userVerification, error: userCacheError } = await admin
        .from('gst_user_verifications')
        .select('response')
        .eq('user_id', userId)
        .eq('gstin', gstNumber)
        .maybeSingle();
      if (userCacheError) throw userCacheError;

      let details = userVerification?.response as GstDetails | undefined;
      let cacheSource = details ? 'account' : '';
      let refreshSharedCache = false;

      if (!details) {
        const { data: sharedCache, error: sharedCacheError } = await admin
          .from('gst_verification_cache')
          .select('response')
          .eq('gstin', gstNumber)
          .gt('expires_at', new Date().toISOString())
          .maybeSingle();
        if (sharedCacheError) throw sharedCacheError;
        details = sharedCache?.response as GstDetails | undefined;
        if (details) cacheSource = 'shared';
      }

      if (!details) {
        const apiKey = Deno.env.get('GSTINAPI_API_KEY');
        if (!apiKey) {
          await cancelReservation();
          console.error('GSTINAPI_API_KEY is not configured');
          return jsonResponse({ error: 'GST verification is not configured' }, 500);
        }

        const { data: claim, error: claimError } = await admin.rpc(
          'claim_gst_verification_cache_refresh',
          { p_gstin: gstNumber },
        );
        if (claimError) throw claimError;

        if (!claim?.acquired) {
          for (let attempt = 0; attempt < 20; attempt += 1) {
            await new Promise((resolve) => setTimeout(resolve, 500));
            const { data: refreshedCache, error: refreshedCacheError } = await admin
              .from('gst_verification_cache')
              .select('response')
              .eq('gstin', gstNumber)
              .gt('expires_at', new Date().toISOString())
              .maybeSingle();
            if (refreshedCacheError) throw refreshedCacheError;
            if (refreshedCache?.response) {
              details = refreshedCache.response as GstDetails;
              cacheSource = 'shared';
              break;
            }
          }

          if (!details) {
            await cancelReservation();
            return jsonResponse({ error: 'GSTIN is being verified. Please retry in a few seconds.' }, 503);
          }
        } else {
          sharedCacheLockToken = claim.lock_token;

          const { data: refreshedCache, error: refreshedCacheError } = await admin
            .from('gst_verification_cache')
            .select('response')
            .eq('gstin', gstNumber)
            .gt('expires_at', new Date().toISOString())
            .maybeSingle();
          if (refreshedCacheError) throw refreshedCacheError;
          if (refreshedCache?.response) {
            details = refreshedCache.response as GstDetails;
            cacheSource = 'shared';
          }

          if (!details) {
            const apiResponse = await fetch(
              `https://www.gstinapi.in/v1/gstin/${encodeURIComponent(gstNumber)}`,
              {
                headers: { 'x-api-key': apiKey, Accept: 'application/json' },
                signal: AbortSignal.timeout(20000),
              },
            );

            let providerResponse: ProviderResponse;
            try {
              providerResponse = await apiResponse.json();
            } catch {
              await cancelReservation();
              return jsonResponse({ error: 'GST verification service returned an invalid response' }, 502);
            }

            if (!apiResponse.ok || !providerResponse.success || !providerResponse.data) {
              await cancelReservation();
              const errorByStatus: Record<number, string> = {
                401: 'GST verification API key is invalid',
                402: 'GST verification provider credits are exhausted',
                403: 'GST verification provider account is disabled',
                404: 'GSTIN was not found in the GST database',
                429: 'GST verification rate limit reached. Try again shortly',
                502: 'GST verification service is temporarily unavailable',
              };
              return jsonResponse(
                { error: errorByStatus[apiResponse.status] || providerResponse.error || 'Unable to verify this GSTIN' },
                apiResponse.status >= 400 && apiResponse.status < 600 ? apiResponse.status : 502,
              );
            }

            details = providerResponse.data;
            cacheSource = 'provider';
            refreshSharedCache = true;
          }
        }
      }

      const { data: quota, error: completeError } = await admin.rpc('complete_gst_verification', {
        p_user_id: userId,
        p_gstin: gstNumber,
        p_category: category,
        p_response: details,
        p_refresh_shared_cache: refreshSharedCache,
      });
      if (completeError) throw completeError;
      reservationPending = false;

      return jsonResponse({
        ...details,
        quota,
        cache_source: cacheSource,
        api_call_made: cacheSource === 'provider',
      });
    } catch (error) {
      await cancelReservation();
      throw error;
    } finally {
      await releaseSharedCacheLock();
    }
  } catch (error) {
    console.error('GST lookup failed:', error);
    return jsonResponse({ error: 'Unable to complete GST verification' }, 500);
  }
});
