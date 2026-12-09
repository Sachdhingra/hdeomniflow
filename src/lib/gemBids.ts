import type { Database } from '@/integrations/supabase/types';
export { GEM_STATUSES, GEM_DEFAULT_STATE, gemClosingSoon, gemTodayStart } from '../../supabase/functions/_shared/gem-bids';
export type GemBid = Database['public']['Tables']['gem_bids']['Row'];
export const INDIAN_STATES = ['Andaman and Nicobar Islands','Andhra Pradesh','Arunachal Pradesh','Assam','Bihar','Chandigarh','Chhattisgarh','Dadra and Nagar Haveli and Daman and Diu','Delhi','Goa','Gujarat','Haryana','Himachal Pradesh','Jammu and Kashmir','Jharkhand','Karnataka','Kerala','Ladakh','Lakshadweep','Madhya Pradesh','Maharashtra','Manipur','Meghalaya','Mizoram','Nagaland','Odisha','Puducherry','Punjab','Rajasthan','Sikkim','Tamil Nadu','Telangana','Tripura','Uttar Pradesh','Uttarakhand','West Bengal'];
export type GemFilters = { state: string; city: string; keyword: string; status: string; from: string; to: string; hideClosed: boolean; sort: 'closing' | 'seen'; descending: boolean };
export function filterGemBids(bids: GemBid[], f: GemFilters, now = Date.now()) {
  const clean = (s: string | null) => (s ?? '').trim().toLowerCase();
  const istDate = (s: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(s));
  return bids.filter(b => {
    if (f.state !== 'All India' && clean(b.buyer_state) !== clean(f.state)) return false;
    if (f.city && !clean(b.buyer_city).includes(clean(f.city))) return false;
    if (f.keyword && !clean([b.items,b.department,b.organisation].join(' ')).includes(clean(f.keyword))) return false;
    if (f.status !== 'all' && b.status !== f.status) return false;
    if (f.hideClosed && b.end_date && Date.parse(b.end_date) <= now) return false;
    if (f.from && (!b.end_date || istDate(b.end_date) < f.from)) return false;
    if (f.to && (!b.end_date || istDate(b.end_date) > f.to)) return false;
    return true;
  }).sort((a,b) => {
    const key = f.sort === 'closing' ? 'end_date' : 'first_seen_at';
    if (!a[key]) return b[key] ? 1 : 0;
    if (!b[key]) return -1;
    return (Date.parse(a[key]) - Date.parse(b[key])) * (f.descending ? -1 : 1);
  });
}
export function gemExportRows(bids: GemBid[], admins: {id: string; name: string}[]) {
  return bids.map(b => ({ 'Bid number': b.bid_number, 'Bid URL': b.bid_url ?? '', Items: b.items ?? '', Quantity: b.quantity ?? '', Ministry: b.ministry ?? '', Department: b.department ?? '', Organisation: b.organisation ?? '', City: b.buyer_city ?? '', State: b.buyer_state ?? '', 'Consignee location': b.consignee_location ?? '', 'Start date': b.start_date ?? '', 'Closing date': b.end_date ?? '', EMD: b.emd_amount ?? '', 'Estimated value': b.estimated_value ?? '', Keywords: b.matched_keywords?.join(', ') ?? '', Status: b.status, 'Assigned to': admins.find(a => a.id === b.assigned_to)?.name ?? '', Notes: b.notes ?? '', 'First seen': b.first_seen_at ?? '' }));
}
export function gemCsv(rows: ReturnType<typeof gemExportRows>) {
  if (!rows.length) return '';
  const quote = (v: unknown) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  return '\uFEFF' + [Object.keys(rows[0]), ...rows.map(Object.values)].map(r => r.map(quote).join(',')).join('\r\n');
}
export function safeGemUrl(url: string | null) {
  try { const u = new URL(url ?? ''); return u.protocol === 'https:' && (u.hostname === 'gem.gov.in' || u.hostname.endsWith('.gem.gov.in')) ? u.href : undefined; } catch { return undefined; }
}
