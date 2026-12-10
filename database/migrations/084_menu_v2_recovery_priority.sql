-- PH-053 reliability: a two-minute priority credit for authenticated webhook jobs.
-- Eligible older polls and expiry recovery retain priority as their due time ages.
-- No change to leases, retry budget, settlement, permissions or gate configuration.
begin;
create or replace function pothead_private.menu_v2_customer_claim() returns jsonb
language plpgsql volatile set search_path='' as $$
declare j pothead_private.menu_v2_customer_payment_jobs%rowtype;
begin
 update pothead_private.menu_v2_customer_payment_jobs set state='review',result_code='retry_exhausted',lease_token=null,lease_until=null where state='running' and lease_until<=clock_timestamp() and attempts>=8;
 select * into j from pothead_private.menu_v2_customer_payment_jobs where attempts<8 and ((state='queued' and due_at<=clock_timestamp()) or (state='running' and lease_until<=clock_timestamp())) order by due_at - case when kind='webhook' then interval '2 minutes' else interval '0 seconds' end,due_at,id limit 1 for update skip locked;
 if not found then return null;end if;
 update pothead_private.menu_v2_customer_payment_jobs set state='running',attempts=attempts+1,lease_token=gen_random_uuid(),lease_until=clock_timestamp()+interval '90 seconds' where id=j.id returning * into j;
 return jsonb_build_object('id',j.id,'reservationId',j.reservation_id,'sessionId',j.session_id,'kind',j.kind,'lease',j.lease_token,'attempt',j.attempts);
end $$;

commit;
