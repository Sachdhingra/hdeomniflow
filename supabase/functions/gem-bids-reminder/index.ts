import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { authenticateCronRequest } from '../_shared/cron-auth.ts';
import { gemServiceClient, sendGemPush } from '../_shared/gem-push.ts';
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const denied = authenticateCronRequest(req);
  if (denied) return json({ error: denied.status === 401 ? 'Unauthorized' : 'Reminder configuration missing' }, denied.status);
  try {
    const now = Date.now();
    const { count, error } = await gemServiceClient().from('gem_bids').select('id', { count: 'exact', head: true })
      .in('status', ['reviewing','bidding']).gt('end_date', new Date(now).toISOString()).lte('end_date', new Date(now + 3 * 86400000).toISOString());
    if (error) throw new Error(error.message);
    if (count) await sendGemPush('GeM bids closing soon', `${count} shortlisted GeM bids close within 3 days`);
    return json({ shortlisted: count ?? 0, skipped: !count });
  } catch (e) {
    console.error('GeM reminder error:', e instanceof Error ? e.message : 'Reminder failed');
    return json({ error: 'Reminder failed' }, 500);
  }
});
