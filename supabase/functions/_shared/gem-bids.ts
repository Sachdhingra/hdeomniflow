export const GEM_STATUSES = ['new', 'reviewing', 'bidding', 'submitted', 'won', 'lost', 'not_relevant'] as const;
export const GEM_DEFAULT_STATE = 'Uttarakhand';
const textFields = ['bid_url','items','ministry','department','organisation','buyer_state','buyer_city','consignee_location'] as const;
const numberFields = ['quantity','emd_amount','estimated_value'] as const;
const dateFields = ['start_date','end_date'] as const;
export function validateGemPayload(input: unknown): Record<string, unknown>[] {
  if (!input || typeof input !== 'object' || !('bids' in input) || !Array.isArray(input.bids) || input.bids.length > 2000) throw new Error('bids must be an array of at most 2000 records');
  const seen = new Set<string>();
  return input.bids.map((bid: unknown, index: number) => {
    if (!bid || typeof bid !== 'object' || Array.isArray(bid)) throw new Error(`Bid ${index + 1}: expected an object`);
    const b = bid as Record<string, unknown>;
    if (typeof b.bid_number !== 'string' || !/^GEM\/\d{4}\/[A-Z]+\/\d+$/i.test(b.bid_number.trim())) throw new Error(`Bid ${index + 1}: invalid bid_number`);
    const bid_number = b.bid_number.trim().toUpperCase();
    if (seen.has(bid_number)) throw new Error(`Duplicate bid_number: ${bid_number}`);
    seen.add(bid_number);
    const result: Record<string, unknown> = { bid_number };
    for (const key of textFields) {
      const value = b[key] ?? null;
      if (value !== null && (typeof value !== 'string' || value.length > 10000)) throw new Error(`${bid_number}: invalid ${key}`);
      result[key] = typeof value === 'string' ? value.trim() : null;
    }
    if (result.bid_url) {
      const url = new URL(String(result.bid_url));
      if (url.protocol !== 'https:' || (url.hostname !== 'gem.gov.in' && !url.hostname.endsWith('.gem.gov.in')) || url.username || url.password) throw new Error(`${bid_number}: bid_url must be an HTTPS GeM URL`);
    }
    for (const key of numberFields) {
      const value = b[key] ?? null;
      if (value !== null && (typeof value !== 'number' || !Number.isFinite(value) || value < 0)) throw new Error(`${bid_number}: ${key} must be a non-negative number or null`);
      result[key] = value;
    }
    for (const key of dateFields) {
      const value = b[key] ?? null;
      if (value !== null && (typeof value !== 'string' || !/T.*(Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value)))) throw new Error(`${bid_number}: ${key} needs an ISO date with timezone`);
      result[key] = value;
    }
    const keywords = b.matched_keywords ?? null;
    if (keywords !== null && (!Array.isArray(keywords) || keywords.length > 100 || keywords.some(k => typeof k !== 'string' || k.length > 200))) throw new Error(`${bid_number}: invalid matched_keywords`);
    result.matched_keywords = keywords;
    result.raw = b.raw ?? null;
    return result;
  });
}
export function gemClosingSoon(bid: { status: string; end_date: string | null }, now = Date.now()) {
  if (!['reviewing','bidding'].includes(bid.status) || !bid.end_date) return false;
  const end = Date.parse(bid.end_date);
  return end > now && end <= now + 3 * 86400000;
}
export function gemTodayStart(now = new Date()) {
  const local = new Date(now.getTime() + 330 * 60000);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - 330 * 60000).toISOString();
}
