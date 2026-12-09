import { describe, expect, it } from 'vitest';
import { validateGemPayload, gemClosingSoon, gemTodayStart } from '../../supabase/functions/_shared/gem-bids';
import { filterGemBids, gemExportRows, gemCsv, GEM_DEFAULT_STATE, type GemBid, type GemFilters } from '../lib/gemBids';
const now = Date.parse('2026-12-09T03:30:00Z');
const bid = (patch: Partial<GemBid> = {}) => ({ id:'test',bid_number:'GEM/2026/B/1234567',buyer_state:'Uttarakhand',buyer_city:'Dehradun',items:'Office chairs',department:'Education',organisation:'School',status:'new',end_date:'2026-12-10T03:30:00Z',first_seen_at:'2026-12-09T01:00:00Z',...patch } as GemBid);
const filters: GemFilters = {state:'Uttarakhand',city:'',keyword:'',status:'all',from:'',to:'',hideClosed:true,sort:'closing',descending:false};
describe('GeM rules', () => {
 it('defaults to Uttarakhand',()=>expect(GEM_DEFAULT_STATE).toBe('Uttarakhand'));
 it('strips status assignment and notes from scraped imports',()=> {
   const [clean] = validateGemPayload({bids:[{bid_number:'GEM/2026/B/1234567',status:'won',assigned_to:'x',notes:'overwrite'}]});
   expect(clean).not.toHaveProperty('status'); expect(clean).not.toHaveProperty('assigned_to'); expect(clean).not.toHaveProperty('notes');
 });
 it('accepts the requested bid number and numeric quantity',()=>expect(validateGemPayload({bids:[{bid_number:'GEM/2026/B/1234567',quantity:12}]})[0].quantity).toBe(12));
 it('rejects duplicates within a single run',()=>expect(()=>validateGemPayload({bids:[{bid_number:'GEM/2026/B/1234567'},{bid_number:'GEM/2026/B/1234567'}]})).toThrow('Duplicate'));
 it('only reminders for reviewing or bidding',()=> {expect(gemClosingSoon(bid({status:'reviewing'}),now)).toBe(true); expect(gemClosingSoon(bid({status:'bidding'}),now)).toBe(true); for(const status of ['new','submitted','won','lost','not_relevant']) expect(gemClosingSoon(bid({status}),now)).toBe(false);});
 it('reminds through three days but not closed bids',()=> {expect(gemClosingSoon(bid({status:'reviewing',end_date:new Date(now+3*86400000).toISOString()}),now)).toBe(true); expect(gemClosingSoon(bid({status:'reviewing',end_date:new Date(now+3*86400000+1).toISOString()}),now)).toBe(false); expect(gemClosingSoon(bid({status:'reviewing',end_date:new Date(now).toISOString()}),now)).toBe(false);});
 it('hides closed bids by default and filters state',()=>expect(filterGemBids([bid(),bid({id:'closed',end_date:'2026-12-08T00:00:00Z'}),bid({id:'other',buyer_state:'Delhi'})],filters,now).map(b=>b.id)).toEqual(['test']));
 it('supports All India, city, keyword and status together',()=>expect(filterGemBids([bid({status:'reviewing'}),bid({id:'other',buyer_city:'Mumbai',status:'reviewing'})],{...filters,state:'All India',city:'dehra',keyword:'education',status:'reviewing'},now).map(b=>b.id)).toEqual(['test']));
 it('uses inclusive closing dates in IST',()=>expect(filterGemBids([bid({end_date:'2026-12-09T20:00:00Z'}),bid({id:'later',end_date:'2026-12-10T20:00:00Z'})],{...filters,from:'2026-12-10',to:'2026-12-10'},now).map(b=>b.id)).toEqual(['test']));
 it('sorts closing dates ascending',()=>expect(filterGemBids([bid({id:'later',end_date:'2026-12-12T00:00:00Z'}),bid()],filters,now).map(b=>b.id)).toEqual(['test','later']));
 it('counts today from IST midnight',()=>expect(gemTodayStart(new Date('2026-12-09T03:30:00Z'))).toBe('2026-12-08T18:30:00.000Z'));
 it('exports only the current filtered view',()=> {const rows=gemExportRows(filterGemBids([bid(),bid({id:'delhi',buyer_state:'Delhi',bid_number:'GEM/2026/B/888'})],filters,now),[]); expect(rows).toHaveLength(1);expect(gemCsv(rows)).toContain('GEM/2026/B/1234567');expect(gemCsv(rows)).not.toContain('GEM/2026/B/888');});
});
