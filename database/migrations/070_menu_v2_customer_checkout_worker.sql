-- PH-051G: narrow preview-only customer session/menu/reservation transport.
-- All writes remain server-authorized. No browser DB grants.
begin;
create index menu_v2_customer_sessions_issued_idx on pothead_private.menu_v2_customer_sessions(issued_epoch);
create function pothead_private.menu_v2_customer_checkout_worker(p_action text,p_session uuid,p_digest text,p_payload jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare s jsonb; a pothead_private.menu_v2_customer_allocations%rowtype;r pothead_private.menu_v2_customer_reservations%rowtype; d uuid; i uuid; n bigint; issued bigint;
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_PREVIEW_DISABLED';end if;
 if jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text)>300000 then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
 if p_action='issue' then
  if not exists(select 1 from pothead_private.menu_v2_customer_control where enabled) then raise exception 'PH_V2_CUSTOMER_DISABLED';end if;
  if not(p_payload?'issuedAt') or (select count(*) from jsonb_object_keys(p_payload))<>1 or jsonb_typeof(p_payload->'issuedAt') is distinct from 'number' then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
  if (p_payload->>'issuedAt')::numeric not between 1 and 253402293599 or trunc((p_payload->>'issuedAt')::numeric)<>(p_payload->>'issuedAt')::numeric then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
  issued:=(p_payload->>'issuedAt')::bigint;
  -- Bound global sandbox issuance, including concurrent cookie-less requests.
  -- Production requires a separate per-client abuse-control policy.
  perform pg_advisory_xact_lock(hashtextextended('pothead-v2-customer-issuance',0));
  s:=pothead_private.menu_v2_customer_session_read(p_session,p_digest);
  if s is not null then return s;end if;
  n:=floor(extract(epoch from clock_timestamp()));
  if (select count(*) from pothead_private.menu_v2_customer_sessions where issued_epoch>=n-60)>=30 then raise exception 'PH_CHECKOUT_RATE_LIMIT';end if;
  return pothead_private.menu_v2_customer_session_issue(p_session,p_digest,issued);
 end if;
 if p_action='menu' then
  if p_session is not null or p_digest is not null or not(p_payload?'dropId') or (select count(*) from jsonb_object_keys(p_payload))<>1 then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
  return pothead_private.menu_v2_customer_availability((p_payload->>'dropId')::uuid);
 end if;
 if p_session is null or p_digest is null then raise exception 'PH_CHECKOUT_SESSION_REQUIRED';end if;
 perform pg_advisory_xact_lock(hashtextextended('pothead-v2-checkout:'||p_session::text,0));
 s:=pothead_private.menu_v2_customer_session_read(p_session,p_digest);
 if s is null then raise exception 'PH_CHECKOUT_SESSION_REQUIRED';end if;
 if p_action='session' then
  if p_payload<>'{}'::jsonb then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
  return s;
 elsif p_action='current' then
  if p_payload<>'{}'::jsonb then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
  select * into a from pothead_private.menu_v2_customer_allocations where session_id=p_session order by (state='held') desc,created_at desc,id desc limit 1;
  if not found then return null;end if;
  return pothead_private.menu_v2_customer_reservation_status(p_session,p_digest,a.id)||jsonb_build_object('dropId',a.drop_id);
 elsif p_action='status' then
  if not(p_payload?'id') or (select count(*) from jsonb_object_keys(p_payload))<>1 then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
  select * into a from pothead_private.menu_v2_customer_allocations where id=(p_payload->>'id')::uuid and session_id=p_session;
  if not found then return null;end if;
  return pothead_private.menu_v2_customer_reservation_status(p_session,p_digest,a.id)||jsonb_build_object('dropId',a.drop_id);
 elsif p_action='recover' then
  if not(p_payload ?& array['id','slotId','quote']) or (select count(*) from jsonb_object_keys(p_payload))<>3 then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
  i:=(p_payload->>'id')::uuid;
  select * into a from pothead_private.menu_v2_customer_allocations where id=i and session_id=p_session;
  if not found then return null;end if;
  select * into strict r from pothead_private.menu_v2_customer_reservations where id=i;
  if a.slot_id is distinct from (p_payload->>'slotId')::uuid or r.request is distinct from p_payload->'quote' then raise exception 'PH_IDEMPOTENCY_CONFLICT';end if;
  return pothead_private.menu_v2_customer_reservation_status(p_session,p_digest,i);
 elsif p_action='reserve' then
  if not(p_payload ?& array['p_id','p_drop','p_revision','p_slot','p_request','p_quote','p_kitchen','p_demand']) or (select count(*) from jsonb_object_keys(p_payload))<>8 then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
  d:=(p_payload->>'p_drop')::uuid;
  i:=(p_payload->>'p_id')::uuid;
  return pothead_private.menu_v2_customer_reserve(p_session,p_digest,i,d,(p_payload->>'p_revision')::integer,(p_payload->>'p_slot')::uuid,p_payload->'p_request',p_payload->'p_quote',p_payload->'p_kitchen',p_payload->'p_demand');
 end if;
 raise exception 'PH_INVALID_CHECKOUT_COMMAND';
end $$;
create function public.pothead_menu_v2_customer_checkout_worker(p_action text,p_session uuid,p_digest text,p_payload jsonb) returns jsonb
language sql volatile security invoker set search_path='' as $$select pothead_private.menu_v2_customer_checkout_worker(p_action,p_session,p_digest,p_payload);$$;
revoke all on function pothead_private.menu_v2_customer_checkout_worker(text,uuid,text,jsonb),public.pothead_menu_v2_customer_checkout_worker(text,uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_customer_checkout_worker(text,uuid,text,jsonb),public.pothead_menu_v2_customer_checkout_worker(text,uuid,text,jsonb) to service_role;
commit;
 or (p_payload->>'issuedAt')::numeric not between 1 and 253402293599 then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
  issued:=(p_payload->>'issuedAt')::bigint;
  -- Bound global sandbox issuance, including concurrent cookie-less requests.
  -- Production requires a separate per-client abuse-control policy.
  perform pg_advisory_xact_lock(hashtextextended('pothead-v2-customer-issuance',0));
  s:=pothead_private.menu_v2_customer_session_read(p_session,p_digest);
  if s is not null then return s;end if;
  n:=floor(extract(epoch from clock_timestamp()));
  if (select count(*) from pothead_private.menu_v2_customer_sessions where issued_epoch>=n-60)>=30 then raise exception 'PH_CHECKOUT_RATE_LIMIT';end if;
  return pothead_private.menu_v2_customer_session_issue(p_session,p_digest,issued);
 end if;
 if p_action='menu' then
  if p_session is not null or p_digest is not null or not(p_payload?'dropId') or (select count(*) from jsonb_object_keys(p_payload))<>1 then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
  return pothead_private.menu_v2_customer_availability((p_payload->>'dropId')::uuid);
 end if;
 if p_session is null or p_digest is null then raise exception 'PH_CHECKOUT_SESSION_REQUIRED';end if;
 perform pg_advisory_xact_lock(hashtextextended('pothead-v2-checkout:'||p_session::text,0));
 s:=pothead_private.menu_v2_customer_session_read(p_session,p_digest);
 if s is null then raise exception 'PH_CHECKOUT_SESSION_REQUIRED';end if;
 if p_action='session' then
  if p_payload<>'{}'::jsonb then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
  return s;
 elsif p_action='current' then
  if p_payload<>'{}'::jsonb then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
  select * into a from pothead_private.menu_v2_customer_allocations where session_id=p_session order by (state='held') desc,created_at desc,id desc limit 1;
  if not found then return null;end if;
  return pothead_private.menu_v2_customer_reservation_status(p_session,p_digest,a.id);
 elsif p_action='status' then
  if not(p_payload?'id') or (select count(*) from jsonb_object_keys(p_payload))<>1 then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
  return pothead_private.menu_v2_customer_reservation_status(p_session,p_digest,(p_payload->>'id')::uuid);
 elsif p_action='recover' then
  if not(p_payload ?& array['id','slotId','quote']) or (select count(*) from jsonb_object_keys(p_payload))<>3 then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
  i:=(p_payload->>'id')::uuid;
  select * into a from pothead_private.menu_v2_customer_allocations where id=i and session_id=p_session;
  if not found then return null;end if;
  select * into strict r from pothead_private.menu_v2_customer_reservations where id=i;
  if a.slot_id is distinct from (p_payload->>'slotId')::uuid or r.request is distinct from p_payload->'quote' then raise exception 'PH_IDEMPOTENCY_CONFLICT';end if;
  return pothead_private.menu_v2_customer_reservation_status(p_session,p_digest,i);
 elsif p_action='reserve' then
  if not(p_payload ?& array['p_id','p_drop','p_revision','p_slot','p_request','p_quote','p_kitchen','p_demand']) or (select count(*) from jsonb_object_keys(p_payload))<>8 then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
  d:=(p_payload->>'p_drop')::uuid;
  i:=(p_payload->>'p_id')::uuid;
  return pothead_private.menu_v2_customer_reserve(p_session,p_digest,i,d,(p_payload->>'p_revision')::integer,(p_payload->>'p_slot')::uuid,p_payload->'p_request',p_payload->'p_quote',p_payload->'p_kitchen',p_payload->'p_demand');
 end if;
 raise exception 'PH_INVALID_CHECKOUT_COMMAND';
end $$;
create function public.pothead_menu_v2_customer_checkout_worker(p_action text,p_session uuid,p_digest text,p_payload jsonb) returns jsonb
language sql volatile security invoker set search_path='' as $$select pothead_private.menu_v2_customer_checkout_worker(p_action,p_session,p_digest,p_payload);$$;
revoke all on function pothead_private.menu_v2_customer_checkout_worker(text,uuid,text,jsonb),public.pothead_menu_v2_customer_checkout_worker(text,uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_customer_checkout_worker(text,uuid,text,jsonb),public.pothead_menu_v2_customer_checkout_worker(text,uuid,text,jsonb) to service_role;
commit;
 then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
  issued:=(p_payload->>'issuedAt')::bigint;
  -- Bound global sandbox issuance, including concurrent cookie-less requests.
  -- Production requires a separate per-client abuse-control policy.
  perform pg_advisory_xact_lock(hashtextextended('pothead-v2-customer-issuance',0));
  s:=pothead_private.menu_v2_customer_session_read(p_session,p_digest);
  if s is not null then return s;end if;
  n:=floor(extract(epoch from clock_timestamp()));
  if (select count(*) from pothead_private.menu_v2_customer_sessions where issued_epoch>=n-60)>=30 then raise exception 'PH_CHECKOUT_RATE_LIMIT';end if;
  return pothead_private.menu_v2_customer_session_issue(p_session,p_digest,issued);
 end if;
 if p_action='menu' then
  if p_session is not null or p_digest is not null or not(p_payload?'dropId') or (select count(*) from jsonb_object_keys(p_payload))<>1 then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
  return pothead_private.menu_v2_customer_availability((p_payload->>'dropId')::uuid);
 end if;
 if p_session is null or p_digest is null then raise exception 'PH_CHECKOUT_SESSION_REQUIRED';end if;
 perform pg_advisory_xact_lock(hashtextextended('pothead-v2-checkout:'||p_session::text,0));
 s:=pothead_private.menu_v2_customer_session_read(p_session,p_digest);
 if s is null then raise exception 'PH_CHECKOUT_SESSION_REQUIRED';end if;
 if p_action='session' then
  if p_payload<>'{}'::jsonb then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
  return s;
 elsif p_action='current' then
  if p_payload<>'{}'::jsonb then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
  select * into a from pothead_private.menu_v2_customer_allocations where session_id=p_session order by (state='held') desc,created_at desc,id desc limit 1;
  if not found then return null;end if;
  return pothead_private.menu_v2_customer_reservation_status(p_session,p_digest,a.id)||jsonb_build_object('dropId',a.drop_id);
 elsif p_action='status' then
  if not(p_payload?'id') or (select count(*) from jsonb_object_keys(p_payload))<>1 then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
  select * into a from pothead_private.menu_v2_customer_allocations where id=(p_payload->>'id')::uuid and session_id=p_session;
  if not found then return null;end if;
  return pothead_private.menu_v2_customer_reservation_status(p_session,p_digest,a.id)||jsonb_build_object('dropId',a.drop_id);
 elsif p_action='recover' then
  if not(p_payload ?& array['id','slotId','quote']) or (select count(*) from jsonb_object_keys(p_payload))<>3 then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
  i:=(p_payload->>'id')::uuid;
  select * into a from pothead_private.menu_v2_customer_allocations where id=i and session_id=p_session;
  if not found then return null;end if;
  select * into strict r from pothead_private.menu_v2_customer_reservations where id=i;
  if a.slot_id is distinct from (p_payload->>'slotId')::uuid or r.request is distinct from p_payload->'quote' then raise exception 'PH_IDEMPOTENCY_CONFLICT';end if;
  return pothead_private.menu_v2_customer_reservation_status(p_session,p_digest,i);
 elsif p_action='reserve' then
  if not(p_payload ?& array['p_id','p_drop','p_revision','p_slot','p_request','p_quote','p_kitchen','p_demand']) or (select count(*) from jsonb_object_keys(p_payload))<>8 then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
  d:=(p_payload->>'p_drop')::uuid;
  i:=(p_payload->>'p_id')::uuid;
  return pothead_private.menu_v2_customer_reserve(p_session,p_digest,i,d,(p_payload->>'p_revision')::integer,(p_payload->>'p_slot')::uuid,p_payload->'p_request',p_payload->'p_quote',p_payload->'p_kitchen',p_payload->'p_demand');
 end if;
 raise exception 'PH_INVALID_CHECKOUT_COMMAND';
end $$;
create function public.pothead_menu_v2_customer_checkout_worker(p_action text,p_session uuid,p_digest text,p_payload jsonb) returns jsonb
language sql volatile security invoker set search_path='' as $$select pothead_private.menu_v2_customer_checkout_worker(p_action,p_session,p_digest,p_payload);$$;
revoke all on function pothead_private.menu_v2_customer_checkout_worker(text,uuid,text,jsonb),public.pothead_menu_v2_customer_checkout_worker(text,uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_customer_checkout_worker(text,uuid,text,jsonb),public.pothead_menu_v2_customer_checkout_worker(text,uuid,text,jsonb) to service_role;
commit;
 or (p_payload->>'issuedAt')::numeric not between 1 and 253402293599 then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
  issued:=(p_payload->>'issuedAt')::bigint;
  -- Bound global sandbox issuance, including concurrent cookie-less requests.
  -- Production requires a separate per-client abuse-control policy.
  perform pg_advisory_xact_lock(hashtextextended('pothead-v2-customer-issuance',0));
  s:=pothead_private.menu_v2_customer_session_read(p_session,p_digest);
  if s is not null then return s;end if;
  n:=floor(extract(epoch from clock_timestamp()));
  if (select count(*) from pothead_private.menu_v2_customer_sessions where issued_epoch>=n-60)>=30 then raise exception 'PH_CHECKOUT_RATE_LIMIT';end if;
  return pothead_private.menu_v2_customer_session_issue(p_session,p_digest,issued);
 end if;
 if p_action='menu' then
  if p_session is not null or p_digest is not null or not(p_payload?'dropId') or (select count(*) from jsonb_object_keys(p_payload))<>1 then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
  return pothead_private.menu_v2_customer_availability((p_payload->>'dropId')::uuid);
 end if;
 if p_session is null or p_digest is null then raise exception 'PH_CHECKOUT_SESSION_REQUIRED';end if;
 perform pg_advisory_xact_lock(hashtextextended('pothead-v2-checkout:'||p_session::text,0));
 s:=pothead_private.menu_v2_customer_session_read(p_session,p_digest);
 if s is null then raise exception 'PH_CHECKOUT_SESSION_REQUIRED';end if;
 if p_action='session' then
  if p_payload<>'{}'::jsonb then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
  return s;
 elsif p_action='current' then
  if p_payload<>'{}'::jsonb then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
  select * into a from pothead_private.menu_v2_customer_allocations where session_id=p_session order by (state='held') desc,created_at desc,id desc limit 1;
  if not found then return null;end if;
  return pothead_private.menu_v2_customer_reservation_status(p_session,p_digest,a.id);
 elsif p_action='status' then
  if not(p_payload?'id') or (select count(*) from jsonb_object_keys(p_payload))<>1 then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
  return pothead_private.menu_v2_customer_reservation_status(p_session,p_digest,(p_payload->>'id')::uuid);
 elsif p_action='recover' then
  if not(p_payload ?& array['id','slotId','quote']) or (select count(*) from jsonb_object_keys(p_payload))<>3 then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
  i:=(p_payload->>'id')::uuid;
  select * into a from pothead_private.menu_v2_customer_allocations where id=i and session_id=p_session;
  if not found then return null;end if;
  select * into strict r from pothead_private.menu_v2_customer_reservations where id=i;
  if a.slot_id is distinct from (p_payload->>'slotId')::uuid or r.request is distinct from p_payload->'quote' then raise exception 'PH_IDEMPOTENCY_CONFLICT';end if;
  return pothead_private.menu_v2_customer_reservation_status(p_session,p_digest,i);
 elsif p_action='reserve' then
  if not(p_payload ?& array['p_id','p_drop','p_revision','p_slot','p_request','p_quote','p_kitchen','p_demand']) or (select count(*) from jsonb_object_keys(p_payload))<>8 then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
  d:=(p_payload->>'p_drop')::uuid;
  i:=(p_payload->>'p_id')::uuid;
  return pothead_private.menu_v2_customer_reserve(p_session,p_digest,i,d,(p_payload->>'p_revision')::integer,(p_payload->>'p_slot')::uuid,p_payload->'p_request',p_payload->'p_quote',p_payload->'p_kitchen',p_payload->'p_demand');
 end if;
 raise exception 'PH_INVALID_CHECKOUT_COMMAND';
end $$;
create function public.pothead_menu_v2_customer_checkout_worker(p_action text,p_session uuid,p_digest text,p_payload jsonb) returns jsonb
language sql volatile security invoker set search_path='' as $$select pothead_private.menu_v2_customer_checkout_worker(p_action,p_session,p_digest,p_payload);$$;
revoke all on function pothead_private.menu_v2_customer_checkout_worker(text,uuid,text,jsonb),public.pothead_menu_v2_customer_checkout_worker(text,uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_customer_checkout_worker(text,uuid,text,jsonb),public.pothead_menu_v2_customer_checkout_worker(text,uuid,text,jsonb) to service_role;
commit;
