import { useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, ExternalLink, Landmark, RefreshCw, ArrowDownUp } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { toast } from 'sonner';
import { filterGemBids, gemExportRows, gemCsv, safeGemUrl, GEM_STATUSES, GEM_DEFAULT_STATE, gemTodayStart, INDIAN_STATES, type GemBid, type GemFilters } from '@/lib/gemBids';
const statusName = (s: string) => s.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
const date = (s: string | null) => s ? new Date(s).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
const money = (n: number | null) => n === null ? '—' : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n);
function Choice({label, value, options, onChange}: {label: string; value: string; options: {value: string; label: string}[]; onChange: (v: string) => void}) {
  return <Select value={value} onValueChange={onChange}><SelectTrigger aria-label={label} className="min-w-0"><SelectValue /></SelectTrigger><SelectContent>{options.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent></Select>;
}
export default function AdminGemBids() {
  const { user, allProfiles } = useAuth();
  const qc = useQueryClient();
  const [filters, setFilters] = useState<GemFilters>(() => {
    let state = GEM_DEFAULT_STATE;
    try { const stored = localStorage.getItem('gem-bids-state'); if (stored === 'All India' || INDIAN_STATES.includes(stored ?? '')) state = stored ?? GEM_DEFAULT_STATE; } catch { /* Storage can be unavailable in private browsing. */ }
    return { state, city: '', keyword: '', status: 'all', from: '', to: '', hideClosed: true, sort: 'closing', descending: false };
  });
  const setFilter = <K extends keyof GemFilters>(key: K, value: GemFilters[K]) => {
    setFilters(f => ({...f, [key]: value}));
    if (key === 'state') try { localStorage.setItem('gem-bids-state', String(value)); } catch { /* optional preference */ }
  };
  const isAdmin = user?.role === 'admin';
  const query = useQuery({ queryKey: ['gem-bids', user?.id], enabled: isAdmin, refetchInterval: 60000, queryFn: async () => {
    const bids: GemBid[] = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabase.from('gem_bids').select('*').order('id').range(offset,offset+999);
      if (error) throw error;
      bids.push(...data);
      if (data.length < 1000) break;
    }
    return bids;
  }});
  const sync = useQuery({ queryKey: ['gem-sync',user?.id], enabled: isAdmin, refetchInterval: 60000, queryFn: async () => {
    const { data,error } = await supabase.from('gem_ingest_runs').select('*').order('ran_at',{ascending:false}).limit(1).maybeSingle();
    if (error) throw error; return data;
  }});
  const admins = allProfiles.filter(p => p.role === 'admin');
  const update = useMutation({ mutationFn: async ({id,patch}: {id:string; patch: Partial<Pick<GemBid,'status'|'assigned_to'|'notes'>>}) => {
    const { data,error } = await supabase.from('gem_bids').update(patch).eq('id',id).select('id').single();
    if (error || !data) throw error ?? new Error('Update was not saved');
  }, onSuccess: () => { qc.invalidateQueries({queryKey:['gem-bids']}); toast.success('Bid updated'); }, onError: () => { qc.invalidateQueries({queryKey:['gem-bids']}); toast.error('Could not save the bid. Please retry.'); }});
  const visible = useMemo(() => filterGemBids(query.data ?? [], filters), [query.data, filters]);
  const today = (query.data ?? []).filter(b => b.first_seen_at && b.first_seen_at >= gemTodayStart()).length;
  const [exporting,setExporting] = useState(false);
  const download = async (format: 'csv'|'xlsx') => {
    setExporting(true);
    try {
      const rows = gemExportRows(visible, admins);
      let blob: Blob;
      if (format === 'csv') blob = new Blob([gemCsv(rows)], {type:'text/csv;charset=utf-8'});
      else {
        const {default: ExcelJS} = await import('exceljs');
        const book = new ExcelJS.Workbook(); const sheet = book.addWorksheet('GeM Bids');
        const keys = Object.keys(rows[0] ?? {});
        sheet.columns = keys.map(k => ({header:k,key:k,width:24}));
        sheet.addRows(rows); sheet.getRow(1).font = {bold:true}; sheet.views = [{state:'frozen',ySplit:1}];
        blob = new Blob([await book.xlsx.writeBuffer()], {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
      }
      const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href=url; a.download=`GeM-bids-${new Date().toISOString().slice(0,10)}.${format}`; a.click(); setTimeout(() => URL.revokeObjectURL(url),1000);
    } catch { toast.error('Download failed. Please retry.'); } finally { setExporting(false); }
  };
  if (!isAdmin) return <Navigate to="/" replace />;
  return <div className="space-y-6 min-w-0">
    <header className="flex flex-wrap justify-between items-start gap-4">
      <div><h1 className="text-2xl font-bold flex items-center gap-2"><Landmark className="h-6 w-6 text-primary" />GeM Bids</h1>
      <p className="mt-2 text-sm text-muted-foreground">Last sync: {sync.isError ? 'Unavailable' : sync.data ? date(sync.data.ran_at) + ' IST' : 'Not synced yet'} <span className="mx-2">·</span><span className="font-medium text-foreground">{today} new today</span></p>
      {sync.data?.error && <p className="text-sm text-destructive mt-1">Last import failed: {sync.data.error}</p>}</div>
      <div className="flex gap-2"><Button variant="outline" size="icon" aria-label="Refresh GeM bids" title="Refresh" disabled={query.isFetching} onClick={() => {query.refetch(); sync.refetch();}}><RefreshCw className={`h-4 w-4 ${query.isFetching ? 'animate-spin' : ''}`} /></Button>
      <DropdownMenu><DropdownMenuTrigger asChild><Button disabled={!visible.length || exporting}><Download className="h-4 w-4 mr-2" />Download</Button></DropdownMenuTrigger><DropdownMenuContent align="end"><DropdownMenuItem onClick={() => download('xlsx')}>Excel (.xlsx)</DropdownMenuItem><DropdownMenuItem onClick={() => download('csv')}>CSV (.csv)</DropdownMenuItem></DropdownMenuContent></DropdownMenu></div>
    </header>
    <section className="border-y border-border py-4 space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <div className="space-y-1.5"><Label>State</Label><Choice label="State" value={filters.state} options={['All India',...INDIAN_STATES].map(s=>({value:s,label:s}))} onChange={v=>setFilter('state',v)} /></div>
        <div className="space-y-1.5"><Label htmlFor="gem-city">City</Label><Input id="gem-city" placeholder="Any city" value={filters.city} onChange={e=>setFilter('city',e.target.value)} /></div>
        <div className="space-y-1.5"><Label htmlFor="gem-keyword">Search</Label><Input id="gem-keyword" placeholder="Items, department, organisation" value={filters.keyword} onChange={e=>setFilter('keyword',e.target.value)} /></div>
        <div className="space-y-1.5"><Label>Status</Label><Choice label="Status filter" value={filters.status} options={[{value:'all',label:'All statuses'},...GEM_STATUSES.map(s=>({value:s,label:statusName(s)}))]} onChange={v=>setFilter('status',v)} /></div>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5 min-w-0"><Label htmlFor="gem-from">Closing from (IST)</Label><Input id="gem-from" type="date" value={filters.from} max={filters.to || undefined} onChange={e=>setFilter('from',e.target.value)} /></div>
        <div className="space-y-1.5 min-w-0"><Label htmlFor="gem-to">Closing to (IST)</Label><Input id="gem-to" type="date" value={filters.to} min={filters.from || undefined} onChange={e=>setFilter('to',e.target.value)} /></div>
        <div className="flex items-center gap-2 h-10"><Switch id="gem-hide" checked={filters.hideClosed} onCheckedChange={v=>setFilter('hideClosed',v)} /><Label htmlFor="gem-hide">Hide closed bids</Label></div>
        <div className="flex items-center gap-2 sm:ml-auto w-full sm:w-auto"><Choice label="Sort bids" value={filters.sort} options={[{value:'closing',label:'Closing date'},{value:'seen',label:'First seen'}]} onChange={v=>setFilter('sort',v as GemFilters['sort'])} /><Button variant="outline" size="icon" className="shrink-0" aria-label={filters.descending ? 'Sort ascending' : 'Sort descending'} title={filters.descending ? 'Descending' : 'Ascending'} onClick={()=>setFilter('descending',!filters.descending)}><ArrowDownUp className="h-4 w-4" /></Button></div>
      </div>
    </section>
    <p className="text-sm text-muted-foreground">{visible.length} bids <span className="mx-1">·</span> Closing times in IST</p>
    {query.isError ? <div role="alert" className="text-destructive">Could not load GeM bids. <Button variant="link" onClick={()=>query.refetch()}>Retry</Button></div> : query.isLoading ? <p className="py-12 text-center text-muted-foreground">Loading bids…</p> : !visible.length ? <div className="py-16 text-center"><Landmark className="w-10 h-10 mx-auto mb-3 text-muted-foreground" /><h2 className="font-semibold">No bids found</h2><p className="text-muted-foreground text-sm mt-1">{query.data?.length ? 'No bids match these filters.' : 'No GeM bids have been imported yet.'}</p></div> :
    <Table><TableHeader><TableRow>{['Bid no.','Items','Qty','Buyer','City','State','Closing date','EMD','Status','Assigned to','Notes'].map(h=><TableHead key={h} className="whitespace-nowrap">{h}</TableHead>)}</TableRow></TableHeader><TableBody>{visible.map(b=> {
      const url = safeGemUrl(b.bid_url); const soon = b.end_date && Date.parse(b.end_date)>Date.now() && Date.parse(b.end_date)<Date.now()+3*86400000;
      return <TableRow key={b.id}><TableCell className="min-w-[190px]">{url ? <a href={url} target="_blank" rel="noopener noreferrer" className="text-primary font-medium inline-flex items-center gap-1 break-all">{b.bid_number}<ExternalLink className="h-3 w-3 shrink-0" /></a> : <span className="font-medium">{b.bid_number}</span>}</TableCell>
      <TableCell className="min-w-[220px] max-w-[320px] whitespace-normal break-words">{b.items ?? '—'}</TableCell><TableCell>{b.quantity ?? '—'}</TableCell>
      <TableCell className="min-w-[180px] max-w-[260px] whitespace-normal break-words">{b.department ?? '—'}<p className="text-xs text-muted-foreground mt-1">{b.organisation}</p></TableCell><TableCell className="whitespace-nowrap">{b.buyer_city ?? '—'}</TableCell><TableCell className="whitespace-nowrap">{b.buyer_state ?? '—'}</TableCell>
      <TableCell className={`whitespace-nowrap ${soon ? 'text-destructive font-medium' : ''}`}>{date(b.end_date)}</TableCell><TableCell className="whitespace-nowrap">{money(b.emd_amount)}</TableCell>
      <TableCell className="min-w-[160px]"><Choice label={`Status for ${b.bid_number}`} value={b.status} options={GEM_STATUSES.map(s=>({value:s,label:statusName(s)}))} onChange={status=>update.mutate({id:b.id,patch:{status}})} /></TableCell>
      <TableCell className="min-w-[170px]"><Choice label={`Assigned to for ${b.bid_number}`} value={b.assigned_to ?? 'unassigned'} options={[{value:'unassigned',label:'Unassigned'},...admins.map(a=>({value:a.id,label:a.name}))]} onChange={v=>update.mutate({id:b.id,patch:{assigned_to:v==='unassigned'?null:v}})} /></TableCell>
      <TableCell className="min-w-[240px]"><Input key={`${b.id}-${b.updated_at}`} aria-label={`Notes for ${b.bid_number}`} placeholder="Add notes" defaultValue={b.notes ?? ''} maxLength={10000} onBlur={e=>{if(e.target.value !== (b.notes ?? '')) update.mutate({id:b.id,patch:{notes:e.target.value || null}});}} onKeyDown={e=>{if(e.key==='Enter') e.currentTarget.blur();}} /></TableCell></TableRow>;
    })}</TableBody></Table>}
  </div>;
}
