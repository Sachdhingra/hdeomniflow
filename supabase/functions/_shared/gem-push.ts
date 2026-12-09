import { createClient } from 'npm:@supabase/supabase-js@2';
export function gemServiceClient() {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new Error('GeM backend configuration missing');
  return createClient(url, key, { auth: { persistSession: false } });
}
export async function sendGemPush(title: string, message: string) {
  const secret = Deno.env.get('LOYALTY_CRON_SECRET');
  if (!secret) throw new Error('GeM push configuration missing');
  const { data, error } = await gemServiceClient().functions.invoke('send-staff-push', {
    headers: { 'x-internal-secret': secret },
    body: { roles: ['admin'], type: 'gem_bids', title, message, data: { url: '/admin/gem-bids' } },
  });
  if (error || data?.error) throw new Error(`GeM push failed: ${error?.message ?? data.error}`);
}
