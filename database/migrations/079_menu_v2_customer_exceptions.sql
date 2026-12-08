-- PH-051N: visible, bounded operational exception review. No forced settlement.
begin;
create table pothead_private.menu_v2_customer_recovery_actions(
 request_id uuid primary key,
 kind text not null check(kind in ('payment','refund')),
 target_id text not null check(length(target_id) between 1 and 160),
 action text not null check(action='retry_read'),
 recorded_at timestamptz not null default clock_timestamp()
);
alter table pothead_private.menu_v2_customer_recovery_actions enable row level security;
revoke all on pothead_private.menu_v2_customer_recovery_actions from public,anon,authenticated,service_role;
create function pothead_private.menu_v2_customer_exceptions(p_offset integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r jsonb;
begin
 perform pothead_private.preview_require_owner();
 if p_offset is null or p_offset<0 or p_offset>10000 or p_offset%20<>0 then raise exception 'PH_INVALID_RECOVERY_REQUEST';end if;
 with issues as materialized (
 select 'payment'::text as kind,j.id as target_id,j.reservation_id,a.drop_id,j.state,j.attempts,j.result_code,j.created_at as recorded_at,
 (j.state='review' and j.result_code='retry_exhausted' and j.session_id is not null and p.session_id=j.session_id and p.phase='attached' and a.state='held' and not exists(select 1 from pothead_private.menu_v2_customer_recovery_actions x where x.kind='payment' and x.target_id=j.id)) as retryable
 from pothead_private.menu_v2_customer_payment_jobs j
 left join pothead_private.menu_v2_customer_allocations a on a.id=j.reservation_id
 left join pothead_private.menu_v2_customer_payment_quotes p on p.reservation_id=j.reservation_id
 where j.state in ('queued','running','review')
 union all
 select 'refund',f.reservation_id::text,f.reservation_id,a.drop_id,f.state,f.attempts,f.result_code,f.updated_at,
 (f.state='review' and f.stripe_refund_id is not null and f.result_code in ('retryable_failure','retry_or_idempotency_limit','pending','requires_action') and not exists(select 1 from pothead_private.menu_v2_customer_recovery_actions x where x.kind='refund' and x.target_id=f.reservation_id::text))
 from pothead_private.menu_v2_customer_refunds f join pothead_private.menu_v2_customer_allocations a on a.id=f.reservation_id
 where f.state<>'succeeded'
 ), page as (
 select kind,target_id,reservation_id,drop_id,state,attempts,result_code,recorded_at,coalesce(retryable,false) as retryable
 from issues order by (state='review') desc,recorded_at,target_id limit 20 offset p_offset
 )
 select jsonb_build_object('previewOnly',true,'offset',p_offset,'total',(select count(*) from issues),'reviewCount',(select count(*) from issues where state='review'),'recoveryEnabled',(select recovery_enabled from pothead_private.menu_v2_customer_control where singleton),'items',(select coalesce(jsonb_agg(to_jsonb(page) order by (state='review') desc,recorded_at,target_id),'[]'::jsonb) from page)) into r;
 return r;
end $$;
create function pothead_private.menu_v2_customer_retry_read(p_kind text,p_target text,p_request uuid) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare j pothead_private.menu_v2_customer_payment_jobs%rowtype;f pothead_private.menu_v2_customer_refunds%rowtype;x pothead_private.menu_v2_customer_recovery_actions%rowtype;
begin
 perform pothead_private.preview_require_owner();
 if p_kind is null or p_kind not in ('payment','refund') or p_target is null or length(p_target) not between 1 and 160 or p_request is null then raise exception 'PH_INVALID_RECOVERY_REQUEST';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_request::text,505079));
 select * into x from pothead_private.menu_v2_customer_recovery_actions where request_id=p_request;
 if found then
  if x.kind<>p_kind or x.target_id<>p_target then raise exception 'PH_IDEMPOTENCY_CONFLICT';end if;
  return jsonb_build_object('previewOnly',true,'accepted',true);
 end if;
 if not exists(select 1 from pothead_private.menu_v2_customer_control where recovery_enabled) then raise exception 'PH_V2_CUSTOMER_RECOVERY_DISABLED';end if;
 if p_kind='payment' then
  select * into j from pothead_private.menu_v2_customer_payment_jobs where id=p_target for update;
  if not found or j.state<>'review' or j.result_code is distinct from 'retry_exhausted' or j.session_id is null then raise exception 'PH_RECOVERY_MANUAL_REVIEW';end if;
  perform pothead_private.menu_v2_customer_payment_lock(j.reservation_id);
  if not exists(select 1 from pothead_private.menu_v2_customer_payment_quotes p join pothead_private.menu_v2_customer_allocations a on a.id=p.reservation_id where p.reservation_id=j.reservation_id and p.phase='attached' and p.session_id=j.session_id and a.state='held') then raise exception 'PH_RECOVERY_MANUAL_REVIEW';end if;
  if exists(select 1 from pothead_private.menu_v2_customer_recovery_actions where kind=p_kind and target_id=p_target) then raise exception 'PH_RECOVERY_MANUAL_REVIEW';end if;
  update pothead_private.menu_v2_customer_payment_jobs set state='queued',attempts=0,due_at=clock_timestamp(),result_code='owner_retry_read' where id=j.id;
 else
  if p_target !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' then raise exception 'PH_INVALID_RECOVERY_REQUEST';end if;
  select * into f from pothead_private.menu_v2_customer_refunds where reservation_id=p_target::uuid for update;
  if not found or f.state<>'review' or f.stripe_refund_id is null or coalesce(f.result_code,'') not in ('retryable_failure','retry_or_idempotency_limit','pending','requires_action') then raise exception 'PH_RECOVERY_MANUAL_REVIEW';end if;
  if exists(select 1 from pothead_private.menu_v2_customer_recovery_actions where kind=p_kind and target_id=p_target) then raise exception 'PH_RECOVERY_MANUAL_REVIEW';end if;
  update pothead_private.menu_v2_customer_refunds set state='attached',attempts=0,due_at=clock_timestamp(),result_code='owner_retry_read',updated_at=clock_timestamp() where reservation_id=f.reservation_id;
 end if;
 insert into pothead_private.menu_v2_customer_recovery_actions(request_id,kind,target_id,action) values(p_request,p_kind,p_target,'retry_read');
 return jsonb_build_object('previewOnly',true,'accepted',true);
end $$;
create function public.pothead_preview_menu_v2_customer_exceptions(p_offset integer) returns jsonb language sql stable security invoker set search_path='' as $$select pothead_private.menu_v2_customer_exceptions(p_offset);$$;
create function public.pothead_preview_menu_v2_customer_retry_read(p_kind text,p_target text,p_request uuid) returns jsonb language sql volatile security invoker set search_path='' as $$select pothead_private.menu_v2_customer_retry_read(p_kind,p_target,p_request);$$;
revoke all on function pothead_private.menu_v2_customer_exceptions(integer),public.pothead_preview_menu_v2_customer_exceptions(integer),pothead_private.menu_v2_customer_retry_read(text,text,uuid),public.pothead_preview_menu_v2_customer_retry_read(text,text,uuid) from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_customer_exceptions(integer),public.pothead_preview_menu_v2_customer_exceptions(integer),pothead_private.menu_v2_customer_retry_read(text,text,uuid),public.pothead_preview_menu_v2_customer_retry_read(text,text,uuid) to authenticated;
commit;
