-- PH-051M2: leased test refund execution with bounded immutable idempotency.
begin;
alter table pothead_private.menu_v2_customer_refunds
 add column first_submit_epoch bigint,
 add column attempts integer not null default 0 check(attempts between 0 and 8),
 add column due_at timestamptz not null default clock_timestamp(),
 add column lease_token uuid,
 add column lease_until timestamptz,
 add column result_code text,
 add constraint customer_refund_lease_pair check((lease_token is null)=(lease_until is null)),
 add constraint customer_refund_submit_fence check(state not in ('creating','attached','succeeded') or first_submit_epoch is not null);
create index menu_v2_customer_refund_due on pothead_private.menu_v2_customer_refunds(due_at,lease_until) where state in ('approved','creating','attached');
create function pothead_private.menu_v2_customer_refund_claim(p_allow_submit boolean) returns jsonb
language plpgsql volatile set search_path='' as $$
declare f pothead_private.menu_v2_customer_refunds%rowtype;pi text;n bigint:=floor(extract(epoch from clock_timestamp()));can_submit boolean;
begin
 if p_allow_submit is null then raise exception 'PH_INVALID_CUSTOMER_REFUND';end if;
 select refund_enabled and p_allow_submit into can_submit from pothead_private.menu_v2_customer_control where singleton;
 update pothead_private.menu_v2_customer_refunds set state='review',result_code='retry_or_idempotency_limit',lease_token=null,lease_until=null,updated_at=clock_timestamp()
 where state in ('creating','attached') and (lease_until is null or lease_until<=clock_timestamp()) and (attempts>=8 or (state='creating' and first_submit_epoch<=n-72000));
 select * into f from pothead_private.menu_v2_customer_refunds
 where state in ('approved','creating','attached') and (state='attached' or coalesce(can_submit,false)) and attempts<8 and due_at<=clock_timestamp()
 and (lease_until is null or lease_until<=clock_timestamp()) order by due_at,reservation_id limit 1 for update skip locked;
 if not found then return null;end if;
 select po.payment_intent into strict pi from pothead_private.menu_v2_customer_payment_outcomes po join pothead_private.menu_v2_customer_test_paid pr on pr.reservation_id=po.reservation_id join pothead_private.menu_v2_customer_allocations a on a.id=po.reservation_id
 where po.reservation_id=f.reservation_id and po.outcome='paid' and a.state='consumed' and pr.amounts->'totalCents'=to_jsonb(f.amount_cents);
 update pothead_private.menu_v2_customer_refunds set state=case when state='approved' then 'creating' else state end,first_submit_epoch=coalesce(first_submit_epoch,n),attempts=attempts+1,lease_token=gen_random_uuid(),lease_until=clock_timestamp()+interval '90 seconds',updated_at=clock_timestamp() where reservation_id=f.reservation_id returning * into f;
 return jsonb_build_object('reservationId',f.reservation_id,'requestId',f.request_id,'paymentIntent',pi,'amountCents',f.amount_cents,'currency','usd','state',f.state,'refundId',f.stripe_refund_id,'firstSubmitEpoch',f.first_submit_epoch,'lease',f.lease_token);
end $$;
create function pothead_private.menu_v2_customer_refund_authorize(p_id uuid,p_lease uuid) returns boolean
language plpgsql volatile set search_path='' as $$
declare f pothead_private.menu_v2_customer_refunds%rowtype;
begin
 select * into f from pothead_private.menu_v2_customer_refunds where reservation_id=p_id for update;
 if not found or f.lease_token is distinct from p_lease or p_lease is null or f.lease_until<=clock_timestamp() or f.state<>'creating' or f.first_submit_epoch<=floor(extract(epoch from clock_timestamp()))-72000 or not exists(select 1 from pothead_private.menu_v2_customer_control where refund_enabled) then return false;end if;
 return true;
end $$;
create function pothead_private.menu_v2_customer_refund_finish(p_id uuid,p_lease uuid,p_facts jsonb,p_failed boolean) returns jsonb
language plpgsql volatile set search_path='' as $$
declare f pothead_private.menu_v2_customer_refunds%rowtype;pi text;rid text;target text;code text;
begin
 select * into f from pothead_private.menu_v2_customer_refunds where reservation_id=p_id for update;
 if not found or p_lease is null or f.lease_token is distinct from p_lease or f.lease_until<=clock_timestamp() or f.state not in ('creating','attached') then raise exception 'PH_JOB_LEASE_LOST';end if;
 rid:=f.stripe_refund_id;target:=f.state;
 if p_failed is true then
  if p_facts is not null then raise exception 'PH_INVALID_CUSTOMER_REFUND';end if;
  target:=case when f.attempts>=8 then 'review' else f.state end;code:='retryable_failure';
 else
  select payment_intent into strict pi from pothead_private.menu_v2_customer_payment_outcomes where reservation_id=p_id and outcome='paid';
  if jsonb_typeof(p_facts) is distinct from 'object' or octet_length(p_facts::text)>4096 or p_facts->>'object' is distinct from 'refund' or (p_facts?'livemode' and p_facts->'livemode' is distinct from 'false'::jsonb) or
   p_facts->>'id' is null or p_facts->>'id' !~ '^re_[A-Za-z0-9]+$' or length(p_facts->>'id')>200 or (rid is not null and rid is distinct from p_facts->>'id') or
   p_facts->>'payment_intent' is distinct from pi or p_facts->'amount' is distinct from to_jsonb(f.amount_cents) or p_facts->>'currency' is distinct from 'usd' or
   p_facts->'metadata'->>'refund_request_id' is distinct from f.request_id::text or p_facts->'metadata'->>'environment' is distinct from 'pothead-v2-customer-test' or p_facts->'metadata'->>'reservation_id' is distinct from p_id::text or
   coalesce(p_facts->>'status','') not in ('pending','requires_action','succeeded','failed','canceled') then target:='review';code:='evidence_mismatch';
  else
   rid:=p_facts->>'id';
   target:=case when p_facts->>'status'='succeeded' then 'succeeded' when p_facts->>'status' in ('pending','requires_action') and f.attempts<8 then 'attached' else 'review' end;
   code:=p_facts->>'status';
  end if;
 end if;
 if f.lease_until<=clock_timestamp() then raise exception 'PH_JOB_LEASE_LOST';end if;
 update pothead_private.menu_v2_customer_refunds set state=target,stripe_refund_id=rid,result_code=code,lease_token=null,lease_until=null,due_at=clock_timestamp()+make_interval(secs=>least(900,15*(1<<f.attempts))),updated_at=clock_timestamp() where reservation_id=p_id;
 return jsonb_build_object('state',target,'code',code);
end $$;
create function pothead_private.menu_v2_customer_refund_worker(p_action text,p_payload jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) or not exists(select 1 from pothead_private.menu_v2_customer_control where recovery_enabled) then raise exception 'PH_V2_CUSTOMER_RECOVERY_DISABLED';end if;
 if jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text)>8192 then raise exception 'PH_INVALID_CUSTOMER_REFUND';end if;
 if p_action='claim' and jsonb_typeof(p_payload->'allowSubmit')='boolean' and (select count(*) from jsonb_object_keys(p_payload))=1 then return pothead_private.menu_v2_customer_refund_claim((p_payload->>'allowSubmit')::boolean);
 elsif p_action='authorize' and p_payload ?& array['id','lease'] and (select count(*) from jsonb_object_keys(p_payload))=2 then return to_jsonb(pothead_private.menu_v2_customer_refund_authorize((p_payload->>'id')::uuid,(p_payload->>'lease')::uuid));
 elsif p_action='finish' and p_payload ?& array['id','lease','facts'] and (select count(*) from jsonb_object_keys(p_payload))=3 then return pothead_private.menu_v2_customer_refund_finish((p_payload->>'id')::uuid,(p_payload->>'lease')::uuid,nullif(p_payload->'facts','null'::jsonb),false);
 elsif p_action='fail' and p_payload ?& array['id','lease'] and (select count(*) from jsonb_object_keys(p_payload))=2 then return pothead_private.menu_v2_customer_refund_finish((p_payload->>'id')::uuid,(p_payload->>'lease')::uuid,null,true);
 end if;
 raise exception 'PH_INVALID_CUSTOMER_REFUND';
end $$;
create function public.pothead_menu_v2_customer_refund_worker(p_action text,p_payload jsonb) returns jsonb
language sql volatile security invoker set search_path='' as $$select pothead_private.menu_v2_customer_refund_worker(p_action,p_payload);$$;
revoke all on function pothead_private.menu_v2_customer_refund_claim(boolean),pothead_private.menu_v2_customer_refund_authorize(uuid,uuid),pothead_private.menu_v2_customer_refund_finish(uuid,uuid,jsonb,boolean),pothead_private.menu_v2_customer_refund_worker(text,jsonb),public.pothead_menu_v2_customer_refund_worker(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_customer_refund_worker(text,jsonb),public.pothead_menu_v2_customer_refund_worker(text,jsonb) to service_role;
create or replace function pothead_private.menu_v2_customer_finance(p_drop uuid,p_offset integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r jsonb;
begin
 perform pothead_private.preview_require_owner();
 if p_drop is null or p_offset is null or p_offset<0 or p_offset>10000 or p_offset%20<>0 then raise exception 'PH_INVALID_V2_FINANCE';end if;
 if not exists(select 1 from pothead_private.drops where id=p_drop) then raise exception 'PH_INVALID_DROP';end if;
 with paid as materialized (
  select pr.reservation_id as id,a.revision,pr.amounts,pr.confirmed_at,ps.starts_at as pickup_at,(pr.kitchen->>'jumboPotatoes')::bigint as potatoes,coalesce(rf.state,'none') as refund_state,case when rf.state='succeeded' then rf.amount_cents else 0 end as refunded_cents
  from pothead_private.menu_v2_customer_test_paid pr
  join pothead_private.menu_v2_customer_payment_outcomes po on po.reservation_id=pr.reservation_id and po.outcome='paid'
  join pothead_private.menu_v2_customer_allocations a on a.id=pr.reservation_id and a.state='consumed'
 join pothead_private.pickup_slots ps on ps.id=a.slot_id and ps.drop_id=a.drop_id
  left join pothead_private.menu_v2_customer_refunds rf on rf.reservation_id=a.id
  where a.drop_id=p_drop
 ), category as (
  select l.value->>'kind' as kind,sum((l.value->>'cents')::bigint) as cents,count(*) as charge_lines
  from paid p cross join lateral jsonb_array_elements(p.amounts->'lines') l group by l.value->>'kind'
 ), page as (
  select id,revision,confirmed_at,pickup_at,potatoes,(amounts->>'subtotalCents')::bigint as subtotal_cents,(amounts->>'taxCents')::bigint as tax_cents,(amounts->>'totalCents')::bigint as total_cents,refund_state,refunded_cents
  from paid order by confirmed_at desc,id limit 20 offset p_offset
 )
 select jsonb_build_object('previewOnly',true,'scope','customer_test','drop',p_drop,'offset',p_offset,'currency','usd',
 'paidOrders',(select count(*) from paid),
 'potatoes',(select coalesce(sum(potatoes),0) from paid),
 'subtotalCents',(select coalesce(sum((amounts->>'subtotalCents')::bigint),0) from paid),
 'taxCents',(select coalesce(sum((amounts->>'taxCents')::bigint),0) from paid),
 'totalCents',(select coalesce(sum((amounts->>'totalCents')::bigint),0) from paid),
 'refundedCents',(select coalesce(sum(refunded_cents),0) from paid),
 'netCollectedCents',(select coalesce(sum((amounts->>'totalCents')::bigint-refunded_cents),0) from paid),
 'categories',(select coalesce(jsonb_agg(to_jsonb(category) order by kind),'[]'::jsonb) from category),
 'receipts',(select coalesce(jsonb_agg(to_jsonb(page) order by confirmed_at desc,id),'[]'::jsonb) from page))
 into r;
 return r;
end $$;


commit;
