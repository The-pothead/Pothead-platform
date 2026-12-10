\set ON_ERROR_STOP on
begin;
update pothead_private.preview_gate set enabled=true;
insert into pothead_private.menu_v2_customer_payment_jobs(id,reservation_id,session_id,kind,state,attempts,due_at,lease_token,lease_until) values
 ('recover_health_due',gen_random_uuid(),null,'unsent','queued',2,statement_timestamp()-interval '6 minutes',null,null),
 ('recover_health_future',gen_random_uuid(),null,'unsent','queued',0,statement_timestamp()+interval '1 hour',null,null),
 ('recover_health_expired',gen_random_uuid(),null,'unsent','running',1,statement_timestamp()-interval '4 minutes',gen_random_uuid(),statement_timestamp()-interval '1 minute'),
 ('recover_health_review',gen_random_uuid(),null,'unknown_create','review',8,statement_timestamp(),null,null);
do $$ begin
 if has_function_privilege('anon','public.pothead_preview_menu_v2_customer_recovery_health()','EXECUTE') or has_function_privilege('service_role','public.pothead_preview_menu_v2_customer_recovery_health()','EXECUTE') or has_table_privilege('authenticated','pothead_private.menu_v2_customer_payment_jobs','SELECT') then raise exception 'health grant leak';end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000000012"}',true);
do $$ begin
 begin perform public.pothead_preview_menu_v2_customer_recovery_health();raise exception 'nonowner health';exception when raise_exception then if sqlerrm<>'PH_OWNER_REQUIRED' then raise;end if;end;
end $$;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$ declare r jsonb;begin
 r:=public.pothead_preview_menu_v2_customer_recovery_health();
 if r->>'previewOnly'<>'true' or (r->>'queued')::int<>2 or (r->>'due')::int<>1 or (r->>'running')::int<>1 or (r->>'expiredLeases')::int<>1 or (r->>'review')::int<>1 or (r->>'retrying')::int<>1 or (r->>'oldestDueSeconds')::int<360 or r::text like '%recover_health_%' or r::text like '%lease_token%' then raise exception 'health projection mismatch';end if;
 if r->>'scheduler' not in ('unknown','disabled','stale','failed','recent') then raise exception 'invalid scheduler state';end if;
end $$;
reset role;
rollback;
