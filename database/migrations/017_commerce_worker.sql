-- PH-033A: deliberately disabled, service-only bridge for payment jobs.
begin;
alter table pothead_private.commerce_control add column worker_enabled boolean not null default false;
-- Narrow RPC dispatcher, no arbitrary SQL, table access or browser grants.
create function pothead_private.commerce_worker(p_action text,p_payload jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
begin
 if not exists(select 1 from pothead_private.commerce_control where singleton and worker_enabled) or not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_COMMERCE_WORKER_DISABLED';end if;
 if p_payload is null or jsonb_typeof(p_payload)<>'object' or pg_column_size(p_payload)>12288 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 case p_action
 when 'enqueue' then
  if not(p_payload ?& array['event','hold','session']) or (select count(*) from jsonb_object_keys(p_payload))<>3 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
  return to_jsonb(pothead_private.enqueue_payment_event(p_payload->>'event',(p_payload->>'hold')::uuid,p_payload->>'session'));
 when 'schedule' then
  if not(p_payload?'limit') or (select count(*) from jsonb_object_keys(p_payload))<>1 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
  return to_jsonb(pothead_private.schedule_payment_recovery((p_payload->>'limit')::integer));
 when 'claim' then
  if p_payload<>'{}'::jsonb then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
  return pothead_private.claim_payment_job();
 when 'finish' then
  if not(p_payload ?& array['job','lease','facts']) or (select count(*) from jsonb_object_keys(p_payload))<>3 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
  return pothead_private.finish_payment_job(p_payload->>'job',(p_payload->>'lease')::uuid,nullif(p_payload->'facts','null'::jsonb));
 when 'fail' then
  if not(p_payload ?& array['job','lease']) or (select count(*) from jsonb_object_keys(p_payload))<>2 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
  return to_jsonb(pothead_private.fail_payment_job(p_payload->>'job',(p_payload->>'lease')::uuid));
 else raise exception 'PH_INVALID_WORKER_REQUEST';
 end case;
end $$;
create function public.pothead_commerce_worker(p_action text,p_payload jsonb) returns jsonb
language sql volatile security invoker set search_path='' as $$ select pothead_private.commerce_worker(p_action,p_payload); $$;
grant usage on schema pothead_private to service_role;
revoke all on function pothead_private.commerce_worker(text,jsonb),public.pothead_commerce_worker(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function pothead_private.commerce_worker(text,jsonb),public.pothead_commerce_worker(text,jsonb) to service_role;
commit;
