CREATE TABLE public.gem_bids (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bid_number text UNIQUE NOT NULL, bid_url text, items text, quantity numeric,
 ministry text, department text, organisation text, buyer_state text, buyer_city text, consignee_location text,
 start_date timestamptz, end_date timestamptz, emd_amount numeric, estimated_value numeric, matched_keywords text[], raw jsonb,
 status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','reviewing','bidding','submitted','won','lost','not_relevant')),
 assigned_to uuid REFERENCES public.profiles(id), notes text, first_seen_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
);
GRANT SELECT, UPDATE, DELETE ON public.gem_bids TO authenticated;
GRANT ALL ON public.gem_bids TO service_role;
ALTER TABLE public.gem_bids ENABLE ROW LEVEL SECURITY;
CREATE POLICY gem_admin_select ON public.gem_bids FOR SELECT TO authenticated USING (public.has_role(auth.uid(),'admin'));
CREATE POLICY gem_admin_update ON public.gem_bids FOR UPDATE TO authenticated USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin'));
CREATE POLICY gem_admin_delete ON public.gem_bids FOR DELETE TO authenticated USING (public.has_role(auth.uid(),'admin'));
CREATE INDEX gem_bids_state_idx ON public.gem_bids(buyer_state);
CREATE INDEX gem_bids_end_idx ON public.gem_bids(end_date);
CREATE INDEX gem_bids_status_idx ON public.gem_bids(status);
CREATE INDEX gem_bids_seen_idx ON public.gem_bids(first_seen_at);
CREATE TABLE public.gem_ingest_runs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), ran_at timestamptz NOT NULL DEFAULT now(), received int NOT NULL DEFAULT 0, inserted int NOT NULL DEFAULT 0, updated int NOT NULL DEFAULT 0, error text);
GRANT SELECT ON public.gem_ingest_runs TO authenticated;
GRANT ALL ON public.gem_ingest_runs TO service_role;
ALTER TABLE public.gem_ingest_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY gem_runs_admin_read ON public.gem_ingest_runs FOR SELECT TO authenticated USING (public.has_role(auth.uid(),'admin'));
CREATE INDEX gem_runs_time_idx ON public.gem_ingest_runs(ran_at DESC);
CREATE FUNCTION public.gem_bid_updated() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF NEW.assigned_to IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=NEW.assigned_to AND role='admin') THEN
  RAISE EXCEPTION 'GeM bids may only be assigned to an admin';
 END IF;
 NEW.updated_at=now(); RETURN NEW;
END $$;
CREATE TRIGGER gem_bid_updated BEFORE INSERT OR UPDATE ON public.gem_bids FOR EACH ROW EXECUTE FUNCTION public.gem_bid_updated();
CREATE FUNCTION public.gem_ingest_bids(p_bids jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_inserted int:=0; v_updated int:=0; v_uk int:=0; v_row public.gem_bids; v_bid jsonb; v_new_id uuid;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext('gem_ingest_bids'));
 FOR v_bid IN SELECT value FROM jsonb_array_elements(p_bids) LOOP
  SELECT * INTO v_row FROM jsonb_populate_record(NULL::public.gem_bids, v_bid);
  INSERT INTO public.gem_bids (bid_number,bid_url,items,quantity,ministry,department,organisation,buyer_state,buyer_city,consignee_location,start_date,end_date,emd_amount,estimated_value,matched_keywords,raw)
  VALUES(v_row.bid_number,v_row.bid_url,v_row.items,v_row.quantity,v_row.ministry,v_row.department,v_row.organisation,v_row.buyer_state,v_row.buyer_city,v_row.consignee_location,v_row.start_date,v_row.end_date,v_row.emd_amount,v_row.estimated_value,v_row.matched_keywords,v_row.raw)
  ON CONFLICT (bid_number) DO NOTHING RETURNING id INTO v_new_id;
  IF v_new_id IS NOT NULL THEN
   v_inserted:=v_inserted+1;
   IF lower(trim(v_row.buyer_state))='uttarakhand' THEN v_uk:=v_uk+1; END IF;
  ELSE
   UPDATE public.gem_bids SET bid_url=v_row.bid_url,items=v_row.items,quantity=v_row.quantity,ministry=v_row.ministry,department=v_row.department,organisation=v_row.organisation,buyer_state=v_row.buyer_state,buyer_city=v_row.buyer_city,consignee_location=v_row.consignee_location,start_date=v_row.start_date,end_date=v_row.end_date,emd_amount=v_row.emd_amount,estimated_value=v_row.estimated_value,matched_keywords=v_row.matched_keywords,raw=v_row.raw WHERE bid_number=v_row.bid_number;
   v_updated:=v_updated+1;
  END IF;
 END LOOP;
 INSERT INTO public.gem_ingest_runs(received,inserted,updated) VALUES(jsonb_array_length(p_bids),v_inserted,v_updated);
 RETURN jsonb_build_object('received',jsonb_array_length(p_bids),'inserted',v_inserted,'updated',v_updated,'uttarakhand',v_uk);
END $$;
REVOKE ALL ON FUNCTION public.gem_ingest_bids(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gem_ingest_bids(jsonb) TO service_role;