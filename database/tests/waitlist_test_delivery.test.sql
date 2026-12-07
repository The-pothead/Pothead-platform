\set ON_ERROR_STOP on
begin;
update pothead_private.commerce_control set checkout_enabled=true,worker_enabled=true,waitlist_enabled=true;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
set local role authenticated;
do $$ begin
 perform set_config('pothead.wait_a',public.pothead_preview_issue_guest_pass()->>'code',true);
 perform set_config('pothead.wait_b',public.pothead_preview_issue_guest_pass()->>'code',true);
 perform set_config('pothead.wait_c',public.pothead_preview_issue_guest_pass()->>'code',true);
end $$;
reset role;
do $$ begin
 if has_table_privilege('anon','pothead_private.drop_waitlist','SELECT') or has_table_privilege('authenticated','pothead_private.drop_waitlist','SELECT') or has_table_privilege('service_role','pothead_private.drop_waitlist','INSERT') or has_function_privilege('anon','public.pothead_guest_waitlist(text,text,uuid,text,boolean)','EXECUTE') or has_function_privilege('authenticated','public.pothead_guest_waitlist(text,text,uuid,text,boolean)','EXECUTE') or has_function_privilege('service_role','public.pothead_preview_waitlist(uuid)','EXECUTE') then raise exception 'waitlist grants leaked';end if;
end $$;
set local role service_role;
do $$ declare d uuid:='41000000-0000-4000-8000-000000000001';a text:=current_setting('pothead.wait_a');begin
 begin perform public.pothead_guest_waitlist(a,'join',d,'test@example.invalid',true);raise exception 'available drop accepted waitlist';exception when raise_exception then if sqlerrm<>'PH_WAITLIST_UNAVAILABLE' then raise;end if;end;
end $$;
reset role;
-- An actual existing demo order fixture is preferred to fabricated payment state.
do $$ declare d uuid:='41000000-0000-4000-8000-000000000001';s uuid;begin
 -- Prior committed race fixture may contain a collected order; fill relative to actual booked count.
 select id into s from pothead_private.pickup_slots where drop_id=d order by starts_at limit 1;
 insert into pothead_private.stock_movements(id,inventory_item_id,kind,quantity_base,purchase_cost_cents,note,actor_user_id) values(gen_random_uuid(),'20000000-0000-4000-8000-000000000002','purchase',1,50,'CI waitlist fixture','00000000-0000-4000-8000-000000000001');
 update pothead_private.drops set capacity_potatoes=1+(select coalesce(sum(quantity_potatoes),0) from pothead_private.orders where drop_id=d and status<>'cancelled') where id=d;
 perform pothead_private.place_demo_order(d,s,gen_random_uuid(),'[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000}]');
 if not pothead_private.waitlist_capacity_full(d,clock_timestamp()) then raise exception 'fixture not full';end if;
 perform set_config('pothead.wait_orders',(select count(*)::text from pothead_private.orders),true);
 perform set_config('pothead.wait_holds',(select count(*)::text from pothead_private.payment_holds),true);
end $$;
set local role service_role;
do $$ declare d uuid:='41000000-0000-4000-8000-000000000001';a text:=current_setting('pothead.wait_a');b text:=current_setting('pothead.wait_b');c text:=current_setting('pothead.wait_c');r jsonb;begin
 begin perform public.pothead_guest_waitlist(a,'join',d,'test@example.invalid',false);raise exception 'no consent accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_WAITLIST' then raise;end if;end;
 begin perform public.pothead_guest_waitlist(a,'join',d,'test@gmail.com',true);raise exception 'nonfixture recipient accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_WAITLIST' then raise;end if;end;
 if public.pothead_guest_waitlist(a,'join',d,'test@example.invalid',true)->>'state'<>'submitted' then raise exception 'join failed';end if;
 if public.pothead_guest_waitlist(a,'join',d,'test@example.invalid',true)->>'state'<>'waiting' then raise exception 'retry failed';end if;
 if public.pothead_guest_waitlist(b,'join',d,'test@example.invalid',true)->>'state'<>'submitted' then raise exception 'duplicate email exposed';end if;
 if jsonb_array_length(public.pothead_guest_waitlist(b,'status',null,null,null)->'entries')<>0 then raise exception 'cross-pass leak';end if;
 perform public.pothead_guest_waitlist(c,'join',d,'delivered@resend.dev',true);
 perform public.pothead_guest_waitlist(b,'withdraw',d,null,null);
 r:=public.pothead_guest_waitlist(a,'status',null,null,null);
 if r->'entries'->0->>'state'<>'waiting' or r->'entries'->0?'email' then raise exception 'cross-pass withdrawal or PII leak';end if;
 perform public.pothead_guest_waitlist(a,'withdraw',d,null,null);
 perform public.pothead_guest_waitlist(a,'withdraw',d,null,null);
 if public.pothead_guest_waitlist(a,'join',d,'test@example.invalid',true)->>'state'<>'withdrawn' then raise exception 'withdrawal silently reversed';end if;
end $$;
reset role;
set local role authenticated;
do $$ declare r jsonb;begin
 r:=public.pothead_preview_waitlist('41000000-0000-4000-8000-000000000001');
 if (r->>'total')::int<>2 or (r->>'waiting')::int<>1 or (r->>'withdrawn')::int<>1 then raise exception 'owner counts mismatch: %',r;end if;
end $$;
reset role;
update pothead_private.commerce_control set notification_test_send_enabled=true,notification_webhook_enabled=true,waitlist_test_send_enabled=true,waitlist_rehearsal_enabled=true where singleton;
do $$ declare d uuid:='41000000-0000-4000-8000-000000000001';o uuid;r jsonb;begin
 if has_function_privilege('anon','public.pothead_waitlist_rehearsal_tick()','EXECUTE') or has_function_privilege('authenticated','public.pothead_waitlist_rehearsal_tick()','EXECUTE') or has_table_privilege('service_role','pothead_private.waitlist_rehearsals','INSERT') then raise exception 'rehearsal grant leak';end if;
 if public.pothead_waitlist_rehearsal_tick()->>'rendered'<>'0' then raise exception 'full drop alerted';end if;
 select id into strict o from pothead_private.orders where drop_id=d and status='confirmed';
 perform pothead_private.transition_demo_order(o,'cancelled');
 if not pothead_private.waitlist_can_order(d,clock_timestamp()) then raise exception 'cancelled inventory not available';end if;
 -- Stock unavailable despite an open capacity slot.
 insert into pothead_private.stock_movements(id,inventory_item_id,kind,quantity_base,note,actor_user_id) values(gen_random_uuid(),'20000000-0000-4000-8000-000000000002','waste',-1,'CI waitlist stock check','00000000-0000-4000-8000-000000000001');
 if pothead_private.waitlist_can_order(d,clock_timestamp()) then raise exception 'missing packaging ignored';end if;
 if public.pothead_waitlist_rehearsal_tick()->>'rendered'<>'0' then raise exception 'stock shortage alerted';end if;
 insert into pothead_private.stock_movements(id,inventory_item_id,kind,quantity_base,purchase_cost_cents,note,actor_user_id) values(gen_random_uuid(),'20000000-0000-4000-8000-000000000002','purchase',1,50,'CI waitlist restore','00000000-0000-4000-8000-000000000001');
 if public.pothead_waitlist_rehearsal_tick()->>'rendered'<>'1' then raise exception 'available capacity not detected';end if;
 if public.pothead_waitlist_rehearsal_tick()->>'rendered'<>'0' then raise exception 'duplicate alert';end if;
 if (select count(*) from pothead_private.waitlist_rehearsals)<>1 or exists(select 1 from pothead_private.waitlist_rehearsals r join pothead_private.drop_waitlist w on w.id=r.entry_id where w.withdrawn_at is not null) then raise exception 'withdrawn entry alerted';end if;
end $$;
do $$ declare j jsonb;p jsonb:=pothead_private.waitlist_test_payload();r jsonb;pid uuid:=gen_random_uuid();eid uuid;begin
 if has_function_privilege('anon','public.pothead_waitlist_test_worker(text,jsonb)','EXECUTE') or has_function_privilege('authenticated','public.pothead_waitlist_test_worker(text,jsonb)','EXECUTE') or has_table_privilege('service_role','pothead_private.waitlist_test_outbox','INSERT') then raise exception 'waitlist delivery grant leak';end if;
 if public.pothead_waitlist_test_worker('schedule','{}')<>'1'::jsonb or public.pothead_waitlist_test_worker('schedule','{}')<>'0'::jsonb then raise exception 'duplicate queue or non-simulator queued';end if;
 j:=public.pothead_waitlist_test_worker('claim','{}');eid:=(j->>'intentId')::uuid;
 if eid is null or j->'quote'->>'testRecipient'<>'delivered@resend.dev' then raise exception 'incorrect quote';end if;
 begin perform public.pothead_waitlist_test_worker('authorize',jsonb_build_object('intent',eid,'lease',j->>'lease','payload',p||'{"to":["bounced@resend.dev"]}'::jsonb));raise exception 'unsafe recipient accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_WORKER_REQUEST' then raise;end if;end;
 begin perform public.pothead_guest_waitlist(current_setting('pothead.wait_c'),'withdraw','41000000-0000-4000-8000-000000000001',null,null);
 if public.pothead_waitlist_test_worker('authorize',jsonb_build_object('intent',eid,'lease',j->>'lease','payload',p)) is not null then raise exception 'withdrawn send authorized';end if;
 if not exists(select 1 from pothead_private.waitlist_test_outbox where entry_id=eid and state='suppressed' and first_submit_at is null) then raise exception 'withdrawn send not suppressed';end if;
 raise sqlstate 'Z0044';exception when sqlstate 'Z0044' then null;end;
 r:=public.pothead_waitlist_test_worker('authorize',jsonb_build_object('intent',eid,'lease',j->>'lease','payload',p));
 if r->'payload' is distinct from p then raise exception 'valid send denied';end if;
 if public.pothead_waitlist_test_worker('finish',jsonb_build_object('intent',eid,'lease',j->>'lease','state','accepted','code','accepted','providerId',pid))->>'state'<>'accepted' then raise exception 'acceptance missing';end if;
 if public.pothead_record_notification_provider_event('msg_waitlist_ci',pid,'email.delivered',now())<>'recorded' or public.pothead_record_notification_provider_event('msg_waitlist_ci',pid,'email.delivered',now())<>'duplicate' then raise exception 'event replay mismatch';end if;
 if public.pothead_waitlist_test_worker('schedule','{}')<>'0'::jsonb or public.pothead_waitlist_test_worker('claim','{}') is not null then raise exception 'accepted send repeated';end if;
end $$;
set local role authenticated;
do $$ declare r jsonb;begin r:=public.pothead_preview_waitlist('41000000-0000-4000-8000-000000000001');if r->>'simulator_delivered'<>'1' or r->>'simulator_accepted'<>'1' or r?'email' then raise exception 'delivery report mismatch';end if;end $$;
reset role;
do $$ begin
 if (select count(*) from pothead_private.orders)<>current_setting('pothead.wait_orders')::bigint or (select count(*) from pothead_private.payment_holds)<>current_setting('pothead.wait_holds')::bigint then raise exception 'waitlist mutated commerce';end if;
 update pothead_private.drops set status='closed' where id='41000000-0000-4000-8000-000000000001';
end $$;
set local role service_role;
do $$ begin
 if public.pothead_guest_waitlist(current_setting('pothead.wait_c'),'status',null,null,null)->'entries'->0->>'state'<>'expired' then raise exception 'closed waitlist still active';end if;
end $$;
reset role;
rollback;
