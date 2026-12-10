-- PH-050M3: trusted sandbox transport. Disabled independently of legacy payments.
begin;
create table pothead_private.menu_v2_rehearsal_control(
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false
);
insert into pothead_private.menu_v2_rehearsal_control(singleton) values(true);
alter table pothead_private.menu_v2_rehearsal_control enable row level security;
revoke all on pothead_private.menu_v2_rehearsal_control from public,anon,authenticated,service_role;

-- A cancellation fence also covers a request whose response was lost before commit.
-- Lock the drop before checking or writing a fence; reserve uses the same lock.
create table pothead_private.menu_v2_rehearsal_cancelled(
 id uuid primary key, drop_id uuid not null references pothead_private.drops(id),
 cancelled_at timestamptz not null default now()
);
alter table pothead_private.menu_v2_rehearsal_cancelled enable row level security;
revoke all on pothead_private.menu_v2_rehearsal_cancelled from public,anon,authenticated,service_role;

-- Service-only worker; browser route must authenticate an owner before invoking.
-- No public/customer access, no contact collection, no payment or order conversion.
create function pothead_private.menu_v2_rehearsal_worker(p_action text,p_drop uuid,p_id uuid,p_envelope jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare r pothead_private.menu_v2_order_rehearsals%rowtype;h pothead_private.menu_v2_stock_holds%rowtype;d pothead_private.drops%rowtype;rev integer;plan jsonb;
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_PREVIEW_DISABLED';end if;
 if p_drop is null or p_action is null or p_action not in ('reserve','status','release','slots','list') then raise exception 'PH_INVALID_V2_REHEARSAL';end if;
 if p_action in ('reserve','slots') and not exists(select 1 from pothead_private.menu_v2_rehearsal_control where singleton and enabled) then raise exception 'PH_V2_REHEARSAL_DISABLED';end if;
 if p_action='slots' then
  if p_id is not null or p_envelope is not null then raise exception 'PH_INVALID_V2_REHEARSAL';end if;
  select * into d from pothead_private.drops where id=p_drop for update;
  if not found or d.status<>'draft' then raise exception 'PH_DRAFT_ONLY';end if;
  select max(revision) into rev from pothead_private.menu_v2_drop_snapshots where drop_id=p_drop;
  select budget into plan from pothead_private.menu_v2_stock_plans where drop_id=p_drop and revision=rev;
  if not found then raise exception 'PH_STOCK_PLAN_REQUIRED';end if;
  return jsonb_build_object('revision',rev,'slots',(select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'startsAt',s.starts_at,'endsAt',s.ends_at,'remaining',greatest(0,(plan->>('slot:'||s.id::text))::bigint-coalesce((select sum((sh.demand->>('slot:'||s.id::text))::bigint) from pothead_private.menu_v2_stock_holds sh where sh.drop_id=p_drop and sh.revision=rev and sh.state='held'),0))) order by s.starts_at),'[]'::jsonb) from pothead_private.pickup_slots s where s.drop_id=p_drop and plan ? ('slot:'||s.id::text)));
 end if;
 if p_action='list' then
  if p_id is not null or p_envelope is not null then raise exception 'PH_INVALID_V2_REHEARSAL';end if;
  if not exists(select 1 from pothead_private.drops where id=p_drop) then raise exception 'PH_INVALID_DROP';end if;
  return jsonb_build_object('active',(select coalesce(jsonb_agg(to_jsonb(x) order by x."createdAt",x.id),'[]'::jsonb) from (
   select rr.id,rr.revision,rr.subtotal_cents as "subtotalCents",rr.created_at as "createdAt",ps.starts_at as "pickupAt",sh.state
   from pothead_private.menu_v2_order_rehearsals rr join pothead_private.menu_v2_stock_holds sh on sh.id=rr.id join pothead_private.pickup_slots ps on ps.id=rr.slot_id
   where rr.drop_id=p_drop and sh.state='held' order by rr.created_at,rr.id limit 101
  ) x));
 end if;
 if p_id is null then raise exception 'PH_INVALID_V2_REHEARSAL';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_id::text,505055));
 perform 1 from pothead_private.drops where id=p_drop for update;
 if not found then raise exception 'PH_INVALID_DROP';end if;
 if exists(select 1 from pothead_private.menu_v2_rehearsal_cancelled where id=p_id) then
  if not exists(select 1 from pothead_private.menu_v2_rehearsal_cancelled where id=p_id and drop_id=p_drop) then raise exception 'PH_IDEMPOTENCY_CONFLICT';end if;
  return jsonb_build_object('id',p_id,'state','cancelled');
 end if;
 if p_action='reserve' then
  if jsonb_typeof(p_envelope) is distinct from 'object' or octet_length(p_envelope::text)>300000 or
    (select count(*) from jsonb_object_keys(p_envelope))<>8 or not(p_envelope ?& array['p_id','p_drop','p_revision','p_slot','p_request','p_quote','p_kitchen','p_demand']) or
    p_envelope->>'p_id' is distinct from p_id::text or p_envelope->>'p_drop' is distinct from p_drop::text or
    not pothead_private.menu_v2_int(p_envelope->'p_revision',1,2147483647) or coalesce(p_envelope->>'p_slot','') !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' then raise exception 'PH_INVALID_V2_REHEARSAL';end if;
  return pothead_private.menu_v2_reserve_rehearsal(p_id,p_drop,(p_envelope->>'p_revision')::integer,(p_envelope->>'p_slot')::uuid,p_envelope->'p_request',p_envelope->'p_quote',p_envelope->'p_kitchen',p_envelope->'p_demand');
 end if;
 if p_envelope is not null then raise exception 'PH_INVALID_V2_REHEARSAL';end if;
 perform 1 from pothead_private.drops where id=p_drop for update;
 if not found then raise exception 'PH_INVALID_DROP';end if;
 select * into r from pothead_private.menu_v2_order_rehearsals where id=p_id and drop_id=p_drop;
 if not found then
  if p_action='release' then
   if exists(select 1 from pothead_private.menu_v2_order_rehearsals where id=p_id) or exists(select 1 from pothead_private.menu_v2_stock_holds where id=p_id) then raise exception 'PH_IDEMPOTENCY_CONFLICT';end if;
   insert into pothead_private.menu_v2_rehearsal_cancelled(id,drop_id) values(p_id,p_drop) on conflict(id) do nothing;
   if not exists(select 1 from pothead_private.menu_v2_rehearsal_cancelled where id=p_id and drop_id=p_drop) then raise exception 'PH_IDEMPOTENCY_CONFLICT';end if;
   return jsonb_build_object('id',p_id,'state','cancelled');
  end if;
  return jsonb_build_object('id',p_id,'state','not_found');
 end if;
 if p_action='release' then perform pothead_private.menu_v2_release_stock(p_id,p_drop);end if;
 select * into strict h from pothead_private.menu_v2_stock_holds where id=p_id;
 return jsonb_build_object('id',p_id,'state',h.state,'revision',r.revision,'subtotalCents',r.subtotal_cents);
end $$;
create function public.pothead_menu_v2_rehearsal_worker(p_action text,p_drop uuid,p_id uuid,p_envelope jsonb) returns jsonb
language sql volatile security invoker set search_path='' as $$select pothead_private.menu_v2_rehearsal_worker(p_action,p_drop,p_id,p_envelope);$$;
revoke all on function pothead_private.menu_v2_rehearsal_worker(text,uuid,uuid,jsonb),public.pothead_menu_v2_rehearsal_worker(text,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_rehearsal_worker(text,uuid,uuid,jsonb),public.pothead_menu_v2_rehearsal_worker(text,uuid,uuid,jsonb) to service_role;
commit;
