\set ON_ERROR_STOP on
begin;
do $$
declare j jsonb; h uuid:=gen_random_uuid(); now_at timestamptz:=clock_timestamp();
begin
 if has_function_privilege('anon','pothead_private.menu_v2_customer_claim()','EXECUTE') or has_function_privilege('authenticated','pothead_private.menu_v2_customer_claim()','EXECUTE') or has_function_privilege('service_role','pothead_private.menu_v2_customer_claim()','EXECUTE') then raise exception 'private claim became directly callable';end if;
 insert into pothead_private.menu_v2_customer_payment_jobs(id,reservation_id,session_id,kind,due_at) values
 ('recover_priority_aged',h,'cs_test_priority','poll',now_at-interval '4 minutes'),
 ('recover_priority_recent',h,'cs_test_priority','poll',now_at-interval '30 seconds'),
 ('evt_priority_ready',h,'cs_test_priority','webhook',now_at),
 ('evt_priority_future',h,'cs_test_priority','webhook',now_at+interval '1 hour');
 j:=pothead_private.menu_v2_customer_claim();
 if j->>'id' is distinct from 'recover_priority_aged' then raise exception 'aged recovery starved: %',j->>'id';end if;
 j:=pothead_private.menu_v2_customer_claim();
 if j->>'id' is distinct from 'evt_priority_ready' or j->>'attempt' is distinct from '1' or j->>'lease' is null then raise exception 'webhook priority or lease failed';end if;
 j:=pothead_private.menu_v2_customer_claim();
 if j->>'id' is distinct from 'recover_priority_recent' then raise exception 'recent poll not claimed';end if;
 if pothead_private.menu_v2_customer_claim() is not null then raise exception 'future job or active lease claimed';end if;
 update pothead_private.menu_v2_customer_payment_jobs set lease_until=now_at-interval '1 second' where id='evt_priority_ready';
 j:=pothead_private.menu_v2_customer_claim();
 if j->>'id' is distinct from 'evt_priority_ready' or j->>'attempt' is distinct from '2' then raise exception 'expired lease not reclaimed';end if;
end $$;
rollback;
