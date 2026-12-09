-- Tests for 20261201090000_lead_data_integrity.sql.
-- Needs a database with the leads table and migrations applied (not the stub prereq).
-- Everything runs in a transaction that is rolled back.
\set ON_ERROR_STOP on
\pset pager off
BEGIN;

CREATE OR REPLACE FUNCTION pg_temp.try_sql(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN EXECUTE p_sql; RETURN 'ok';
EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE; END $$;

CREATE OR REPLACE FUNCTION pg_temp.expect(p_name text, p_got text, p_want text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_got IS DISTINCT FROM p_want THEN
    RAISE EXCEPTION 'FAIL %: got %, want %', p_name, p_got, p_want;
  END IF;
  RAISE NOTICE 'PASS %', p_name;
END $$;

-- NOTE: adjust the uid below to a real auth.users id in the test database.
\set uid '''00000000-0000-0000-0000-000000000001'''

SELECT pg_temp.expect('insert value 0 rejected (sales)',
  pg_temp.try_sql(format($q$INSERT INTO public.leads (customer_name, customer_phone, category, value_in_rupees, status, source, created_by, updated_by)
    VALUES ('t','9999999901','Sofa',0,'new','sales',%s,%s)$q$, :uid, :uid)), '23514');

SELECT pg_temp.expect('insert negative rejected',
  pg_temp.try_sql(format($q$INSERT INTO public.leads (customer_name, customer_phone, category, value_in_rupees, status, source, created_by, updated_by)
    VALUES ('t','9999999902','Sofa',-10,'new','sales',%s,%s)$q$, :uid, :uid)), '23514');

SELECT pg_temp.expect('website lead at value 0 allowed while new',
  pg_temp.try_sql(format($q$INSERT INTO public.leads (customer_name, customer_phone, category, value_in_rupees, status, source, created_by, updated_by)
    VALUES ('t','9999999903','Sofa',0,'new','website',%s,%s)$q$, :uid, :uid)), 'ok');

SELECT pg_temp.expect('website lead cannot move to won at value 0',
  pg_temp.try_sql($q$UPDATE public.leads SET status='won' WHERE customer_phone='9999999903'$q$), '23514');

SELECT pg_temp.expect('valid lead insert ok',
  pg_temp.try_sql(format($q$INSERT INTO public.leads (customer_name, customer_phone, category, value_in_rupees, status, source, created_by, updated_by, next_follow_up_date, next_follow_up_time)
    VALUES ('t','9999999904','Sofa',50000,'new','sales',%s,%s,CURRENT_DATE,'10:00')$q$, :uid, :uid)), 'ok');

SELECT pg_temp.expect('lost without reason rejected',
  pg_temp.try_sql($q$UPDATE public.leads SET status='lost' WHERE customer_phone='9999999904'$q$), '23514');

SELECT pg_temp.expect('lost with reason ok',
  pg_temp.try_sql($q$UPDATE public.leads SET status='lost', why_lost='price' WHERE customer_phone='9999999904'$q$), 'ok');

SELECT pg_temp.expect('setting value to 0 on update rejected',
  pg_temp.try_sql($q$UPDATE public.leads SET value_in_rupees=0 WHERE customer_phone='9999999904'$q$), '23514');

ROLLBACK;
