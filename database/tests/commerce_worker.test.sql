\set ON_ERROR_STOP on
begin;
do $$ begin
 if has_function_privilege('anon','public.pothead_commerce_worker(text,jsonb)','EXECUTE') or has_function_privilege('authenticated','public.pothead_commerce_worker(text,jsonb)','EXECUTE') or has_table_privilege('service_role','pothead_private.payment_jobs','UPDATE') or has_function_privilege('service_role','pothead_private.apply_test_payment_observation(uuid,text,text,jsonb)','EXECUTE') then raise exception 'worker grant leak';end if;
end $$;
set local role service_role;
do $$ begin
 begin perform public.pothead_commerce_worker('claim','{}');raise exception 'disabled worker ran';exception when raise_exception then if sqlerrm<>'PH_COMMERCE_WORKER_DISABLED' then raise;end if;end;
end $$;
reset role;
update pothead_private.commerce_control set worker_enabled=true;
set local role service_role;
do $$ declare h uuid:=gen_random_uuid();j jsonb;r jsonb;begin
 if public.pothead_commerce_worker('enqueue',jsonb_build_object('event','evt_bridge','hold',h,'session','cs_test_bridge'))<>'"queued"'::jsonb then raise exception 'enqueue failed';end if;
 j:=public.pothead_commerce_worker('claim','{}');
 if j->>'id'<>'evt_bridge' then raise exception 'claim failed';end if;
 r:=public.pothead_commerce_worker('finish',jsonb_build_object('job',j->>'id','lease',j->>'lease','facts','{}'::jsonb));
 if r->>'state'<>'review' or r->>'code'<>'unknown_hold' then raise exception 'unknown hold not reviewed';end if;
 begin perform public.pothead_commerce_worker('reserve','{}');raise exception 'unlisted action accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_WORKER_REQUEST' then raise;end if;end;
 raise notice 'PH-033A PASS: worker gate, service-only grants, allowlisted dispatch, durable enqueue and review';
end $$;
reset role;
rollback;
