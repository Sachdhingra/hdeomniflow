import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { createHash, timingSafeEqual } from 'node:crypto';
import { validateGemPayload } from '../_shared/gem-bids.ts';
import { gemServiceClient, sendGemPush } from '../_shared/gem-push.ts';
const headers = { ...corsHeaders, 'Access-Control-Allow-Headers': `${corsHeaders['Access-Control-Allow-Headers']}, x-gem-ingest-secret` };
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...headers, 'Content-Type': 'application/json' } });
Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const secret = Deno.env.get('GEM_INGEST_SECRET');
  const provided = req.headers.get('x-gem-ingest-secret');
  const digest = (s: string) => createHash('sha256').update(s).digest();
  if (!secret || !provided || !timingSafeEqual(digest(secret), digest(provided))) return json({ error: 'Unauthorized' }, 401);
  let received = 0;
  try {
    const text = await req.text();
    if (text.length > 5_000_000) return json({ error: 'Payload exceeds 5 MB' }, 413);
    let bids;
    try { bids = validateGemPayload(JSON.parse(text)); }
    catch (e) { return json({ error: e instanceof Error ? e.message : 'Invalid payload' }, 400); }
    received = bids.length;
    const db = gemServiceClient();
    const { data, error } = await db.rpc('gem_ingest_bids', { p_bids: bids });
    if (error) throw new Error(error.message);
    const { inserted, updated, uttarakhand } = data;
    if (inserted > 0) {
      try { await sendGemPush('New GeM furniture bids', `${inserted} new bids today · ${uttarakhand} in Uttarakhand`); }
      catch (e) {
        console.error('GeM new-bid notification:', e instanceof Error ? e.message : 'Notification failed');
        // The import already committed; never report it as failed or prompt a duplicate import.
      }
    }
    return json({ received, inserted, updated });
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Import failed';
    console.error('GeM ingest error:', message);
    const { error } = await gemServiceClient().from('gem_ingest_runs').insert({ received, inserted: 0, updated: 0, error: message });
    if (error) console.error('GeM run logging failed:', error.message);
    return json({ error: message }, 500);
  }
});
