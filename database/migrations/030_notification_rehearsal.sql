-- PH-040C rehearsal queue. No sender or recipients; never marks an email sent.
begin;
alter table pothead_private.commerce_control add column notification_rehearsal_enabled boolean not null default false;
create table pothead_private.notification_rehearsal_jobs(
 intent_id uuid primary key references pothead_private.notification_intents(id) on delete restrict,
 state text not null default 'queued' check(state in ('queued','running','rendered','suppressed','review')),
 attempts integer not null default 0 check(attempts between 0 and 4),
 due_at timestamptz not null default clock_timestamp(),
 lease_token uuid unique,lease_until timestamptz,quote jsonb,
 template_version integer check(template_version=1),
 message_digest text check(message_digest ~ '^[a-f0-9]{64}$'),
 result_code text check(result_code in ('rendered','suppressed','stale','render_failure','retry_exhausted')),
 check((state='running' and lease_token is not null and lease_until is not null and quote is not null) or (state<>'running' and lease_token is null and lease_until is null and quote is null)),
 check((state='rendered')=(message_digest is not null and template_version is not null))
);
alter table pothead_private.notification_rehearsal_jobs enable row level security;
revoke all on pothead_private.notification_rehearsal_jobs from public,anon,authenticated,service_role;
create index notification_rehearsal_due on pothead_private.notification_rehearsal_jobs(state,due_at,lease_until);
create function pothead_private.notification_quote(p_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('kind',n.kind,'orderId',o.id,'orderStatus',o.status,'grossCents',o.subtotal_cents,
 'pickupStartsAt',s.starts_at,'pickupEndsAt',s.ends_at,'location',l.name,
 'items',(select coalesce(jsonb_agg(jsonb_build_object('name',x.menu_name_snapshot,'quantity',x.quantity_potatoes,'unitCents',x.unit_price_cents) order by x.menu_item_id),'[]'::jsonb) from pothead_private.order_lines x where x.order_id=o.id))
 || case when n.kind='refund_succeeded' then jsonb_build_object('refund',jsonb_build_object('requestId',r.id,'amountCents',r.amount_cents,'status',r.state)) else '{}'::jsonb end
 from pothead_private.notification_intents n join pothead_private.orders o on o.id=n.order_id and o.mode='stripe_test'
 join pothead_private.pickup_slots s on s.id=o.pickup_slot_id and s.drop_id=o.drop_id
 join pothead_private.drops d on d.id=o.drop_id join pothead_private.locations l on l.id=d.location_id
 left join pothead_private.refund_requests r on r.id=n.refund_request_id and r.order_id=o.id
 where n.id=p_id and (n.kind<>'refund_succeeded' or r.state='succeeded');
$$;
create function pothead_private.notification_rehearsal_worker(p_action text,p_payload jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare j pothead_private.notification_rehearsal_jobs%rowtype;n integer;q jsonb;decision text;digest text;v integer;
begin
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'PH_ISOLATION_REQUIRED';end if;
 if not exists(select 1 from pothead_private.preview_gate where enabled) or not exists(select 1 from pothead_private.commerce_control where singleton and notification_capture_enabled and notification_rehearsal_enabled) then raise exception 'PH_NOTIFICATION_REHEARSAL_DISABLED';end if;
 if p_payload is null or jsonb_typeof(p_payload)<>'object' or pg_column_size(p_payload)>4096 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 if p_action='schedule' and p_payload='{}'::jsonb then
  insert into pothead_private.notification_rehearsal_jobs(intent_id)
  select i.id from pothead_private.notification_intents i where not exists(select 1 from pothead_private.notification_rehearsal_jobs x where x.intent_id=i.id) order by i.created_at,i.id limit 100 on conflict do nothing;
  get diagnostics n=row_count;return to_jsonb(n);
 end if;
 if p_action='claim' and p_payload='{}'::jsonb then
  select * into j from pothead_private.notification_rehearsal_jobs where (state='queued' and due_at<=clock_timestamp()) or (state='running' and lease_until<=clock_timestamp()) order by due_at,intent_id limit 1 for update skip locked;
  if not found then return null;end if;
  if j.attempts>=4 then
   update pothead_private.notification_rehearsal_jobs set state='review',lease_token=null,lease_until=null,quote=null,result_code='retry_exhausted' where intent_id=j.intent_id;
   return null;
  end if;
  q:=pothead_private.notification_quote(j.intent_id);
  if q is null then
   update pothead_private.notification_rehearsal_jobs set state='review',lease_token=null,lease_until=null,quote=null,result_code='render_failure' where intent_id=j.intent_id;
   return null;
  end if;
  update pothead_private.notification_rehearsal_jobs set state='running',attempts=attempts+1,lease_token=gen_random_uuid(),lease_until=clock_timestamp()+interval '90 seconds',quote=q,due_at=clock_timestamp()+interval '90 seconds' where intent_id=j.intent_id returning * into j;
  return jsonb_build_object('intentId',j.intent_id,'lease',j.lease_token,'quote',j.quote);
 end if;
 if p_action not in ('finish','fail') or not(p_payload ?& array['intent','lease']) then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 select * into j from pothead_private.notification_rehearsal_jobs where intent_id=(p_payload->>'intent')::uuid for update;
 if not found or j.state<>'running' or j.lease_token is distinct from (p_payload->>'lease')::uuid or j.lease_until<=clock_timestamp() then raise exception 'PH_JOB_LEASE_LOST';end if;
 if p_action='fail' then
  if (select count(*) from jsonb_object_keys(p_payload))<>2 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
  decision:=case when j.attempts>=4 then 'review' else 'queued' end;
  update pothead_private.notification_rehearsal_jobs set state=decision,lease_token=null,lease_until=null,quote=null,result_code='render_failure',due_at=clock_timestamp()+make_interval(secs=>30*(1<<j.attempts)) where intent_id=j.intent_id;
  return jsonb_build_object('state',decision);
 end if;
 if not(p_payload ?& array['decision','version','digest']) or (select count(*) from jsonb_object_keys(p_payload))<>5 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 decision:=p_payload->>'decision';digest:=p_payload->>'digest';v:=(p_payload->>'version')::integer;
 if decision is null or decision not in ('rendered','suppressed') or v is distinct from 1 or (decision='rendered' and (digest is null or digest !~ '^[a-f0-9]{64}$')) or (decision='suppressed' and digest is not null) then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 perform 1 from pothead_private.orders o join pothead_private.notification_intents i on i.order_id=o.id where i.id=j.intent_id for update of o;
 q:=pothead_private.notification_quote(j.intent_id);
 if j.lease_until<=clock_timestamp() then raise exception 'PH_JOB_LEASE_LOST';end if;
 if q is distinct from j.quote then
  update pothead_private.notification_rehearsal_jobs set state=case when attempts>=4 then 'review' else 'queued' end,lease_token=null,lease_until=null,quote=null,result_code='stale',due_at=clock_timestamp()+interval '30 seconds' where intent_id=j.intent_id;
  return jsonb_build_object('state','stale');
 end if;
 update pothead_private.notification_rehearsal_jobs set state=decision,lease_token=null,lease_until=null,quote=null,result_code=decision,template_version=case when decision='rendered' then v else null end,message_digest=digest where intent_id=j.intent_id;
 return jsonb_build_object('state',decision);
end $$;
create function public.pothead_notification_rehearsal_worker(p_action text,p_payload jsonb) returns jsonb
language sql volatile security invoker set search_path='' as $$ select pothead_private.notification_rehearsal_worker(p_action,p_payload); $$;
revoke all on function pothead_private.notification_quote(uuid),pothead_private.notification_rehearsal_worker(text,jsonb),public.pothead_notification_rehearsal_worker(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function pothead_private.notification_rehearsal_worker(text,jsonb),public.pothead_notification_rehearsal_worker(text,jsonb) to service_role;
commit;
