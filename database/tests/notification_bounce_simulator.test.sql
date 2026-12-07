\set ON_ERROR_STOP on
begin;
update pothead_private.commerce_control set checkout_enabled=true,worker_enabled=true;
insert into pothead_private.stock_movements(id,inventory_item_id,kind,quantity_base,purchase_cost_cents,note,actor_user_id) values(gen_random_uuid(),'20000000-0000-4000-8000-000000000002','purchase',2,100,'CI paid guest','00000000-0000-4000-8000-000000000001');
select set_config('pothead.checkout_slot',(select id::text from pothead_private.pickup_slots where drop_id='41000000-0000-4000-8000-000000000001' order by starts_at limit 1),true);
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$ begin perform set_config('pothead.paid_pass',public.pothead_preview_issue_guest_pass()->>'code',true);perform set_config('pothead.other_pass',public.pothead_preview_issue_guest_pass()->>'code',true);end $$;
reset role;
set local role service_role;
do $$ declare c text:=current_setting('pothead.paid_pass');other text:=current_setting('pothead.other_pass');d uuid:='41000000-0000-4000-8000-000000000001';s uuid:=current_setting('pothead.checkout_slot')::uuid;lines jsonb:='[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000}]';q jsonb;k uuid;contact jsonb:='{"firstName":"Test","lastName":"","email":"bounced@resend.dev","phone":"+19035550123","vehicleMake":"Ford","vehicleModel":"F-150","vehicleColor":"White","emailMarketingOptIn":false}';begin
 if has_function_privilege('anon','public.pothead_paid_guest_worker(text,text,uuid,uuid,jsonb)','EXECUTE') or has_function_privilege('authenticated','public.pothead_paid_guest_worker(text,text,uuid,uuid,jsonb)','EXECUTE') then raise exception 'paid guest grant leak';end if;
 begin perform public.pothead_paid_guest_worker(repeat('a',64),'catalog',null,null,null);raise exception 'invalid pass accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_PASS' then raise;end if;end;
 if jsonb_array_length(public.pothead_paid_guest_worker(c,'catalog',null,null,null)->'drops')=0 then raise exception 'empty guest catalog';end if;
 if has_function_privilege('anon','public.pothead_paid_guest_contact_reserve(text,uuid,uuid,jsonb,jsonb)','EXECUTE') or has_function_privilege('authenticated','public.pothead_paid_guest_contact_reserve(text,uuid,uuid,jsonb,jsonb)','EXECUTE') or has_table_privilege('service_role','pothead_private.checkout_contacts','SELECT') then raise exception 'contact grant leak';end if;
 begin perform public.pothead_paid_guest_worker(c,'reserve',d,s,lines);raise exception 'legacy reserve bypass accepted';exception when raise_exception then if sqlerrm<>'PH_CONTACT_REQUIRED' then raise;end if;end;
 begin perform public.pothead_paid_guest_contact_reserve(c,d,s,lines,contact-'vehicleColor');raise exception 'missing vehicle accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_CONTACT' then raise;end if;end;
 if public.pothead_paid_guest_worker(c,'status',null,null,null)->>'reservationId' is not null then raise exception 'invalid contact reserved stock';end if;
 q:=public.pothead_paid_guest_contact_reserve(c,d,s,lines,contact);k:=(q->>'reservationId')::uuid;
 begin perform public.pothead_paid_guest_contact_reserve(c,d,s,lines,contact||'{"vehicleColor":"Blue"}'::jsonb);raise exception 'changed contact accepted';exception when raise_exception then if sqlerrm<>'PH_CONTACT_CONFLICT' then raise;end if;end;
 if q ? 'email' or q ? 'phone' or q ? 'contact' then raise exception 'contact leaked in quote';end if;
 if q<>public.pothead_paid_guest_contact_reserve(c,d,s,lines,contact) or q<>public.pothead_paid_guest_worker(c,'resume',null,null,null) then raise exception 'guest retry mismatch';end if;
 if (public.pothead_paid_guest_worker(other,'status',null,null,null)->>'reservationId') is not null then raise exception 'other pass sees reservation';end if;
 begin perform public.pothead_paid_guest_contact_reserve(c,d,s,'[{"menu_id":"classic","quantity":2,"quoted_price_cents":1000}]',contact);raise exception 'second paid cart accepted';exception when raise_exception then if sqlerrm<>'PH_IDEMPOTENCY_CONFLICT' then raise;end if;end;
 if public.pothead_paid_guest_worker(c,'status',null,null,null)->>'reservationId'<>k::text then raise exception 'own pass cannot recover hold';end if;
end $$;
reset role;
do $$ declare k uuid;begin
 select order_key into k from pothead_private.guest_passes where digest=encode(sha256(convert_to(current_setting('pothead.paid_pass'),'UTF8')),'hex');
 if not exists(select 1 from pothead_private.checkout_contacts where hold_id=k and first_name='Test' and last_name='' and email='bounced@resend.dev' and phone='+19035550123' and vehicle_make='Ford' and vehicle_model='F-150' and vehicle_color='White' and not email_marketing_opt_in) then raise exception 'contact binding missing';end if;
end $$;
set local role anon;
do $$ begin
 begin perform public.pothead_guest_place(current_setting('pothead.paid_pass'),'41000000-0000-4000-8000-000000000001',current_setting('pothead.checkout_slot')::uuid,'[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000}]');raise exception 'paid pass used for demo order';exception when raise_exception then if sqlerrm<>'PH_INVALID_PASS' then raise;end if;end;
end $$;
reset role;
update pothead_private.guest_passes set expires_at=now()-interval '1 second' where digest=encode(sha256(convert_to(current_setting('pothead.paid_pass'),'UTF8')),'hex');
set local role service_role;
do $$ begin
 if public.pothead_paid_guest_worker(current_setting('pothead.paid_pass'),'status',null,null,null)->>'reservationId' is null then raise exception 'receipt recovery window lost';end if;
 begin perform public.pothead_paid_guest_worker(current_setting('pothead.paid_pass'),'reserve','41000000-0000-4000-8000-000000000001',current_setting('pothead.checkout_slot')::uuid,'[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000}]');raise exception 'expired pass accepted new checkout';exception when raise_exception then if sqlerrm<>'PH_INVALID_PASS' then raise;end if;end;
 raise notice 'PH-040B PASS: required vehicle and contact, private grants, old reserve denied, exact retry, conflict and cross-pass denial';
end $$;
reset role;
do $$ declare h uuid;q jsonb;facts jsonb;r jsonb;o uuid;report jsonb;begin
 select order_key into h from pothead_private.guest_passes where digest=encode(sha256(convert_to(current_setting('pothead.paid_pass'),'UTF8')),'hex');
 q:=pothead_private.hold_quote(h);
 perform pothead_private.payment_begin_create(h);
 perform pothead_private.payment_attach_session(h,'cs_test_'||replace(h::text,'-',''));
 facts:=jsonb_build_object('id','cs_test_'||replace(h::text,'-',''),'livemode',false,'mode','payment','status','complete','payment_status','paid','currency','usd','amount_subtotal',1000,'amount_total',1000,'client_reference_id',h::text,'metadata',jsonb_build_object('reservation_id',h::text,'environment','pothead-test'),'expires_at',(q->>'expiresAt')::bigint,'payment_intent','pi_'||replace(h::text,'-',''),'total_details',jsonb_build_object('amount_tax',0,'amount_discount',0,'amount_shipping',0));
 update pothead_private.commerce_control set notification_capture_enabled=true,notification_test_send_enabled=true where singleton;
 r:=pothead_private.apply_test_payment_observation(h,'evt_'||replace(h::text,'-',''),facts->>'id',facts);
 if r->>'decision'<>'confirm_once' then raise exception 'contact paid fixture failed';end if;
 select converted_order_id into o from pothead_private.payment_holds where id=h;
 report:=pothead_private.preview_kitchen('41000000-0000-4000-8000-000000000001',null,'all',0);
 if not exists(select 1 from jsonb_array_elements(report->'queue') x where x->>'id'=o::text and x->'pickup_contact'->>'vehicle_model'='F-150' and x->'pickup_contact'->>'first_name'='Test' and not(x->'pickup_contact'?'email') and not(x->'pickup_contact'?'email_marketing_opt_in')) then raise exception 'owner pickup data missing or leaked';end if;
end $$;
do $$
declare j jsonb;r jsonb;m jsonb;id uuid;first_time timestamptz;oldlease uuid;provider uuid:=gen_random_uuid();
begin
 if has_function_privilege('anon','public.pothead_notification_test_worker(text,jsonb)','EXECUTE') or has_function_privilege('authenticated','public.pothead_notification_test_worker(text,jsonb)','EXECUTE') or has_table_privilege('service_role','pothead_private.notification_test_outbox','SELECT') then raise exception 'test outbox permission leak';end if;
 if public.pothead_notification_test_worker('schedule','{}')<>'1'::jsonb or public.pothead_notification_test_worker('schedule','{}')<>'0'::jsonb then raise exception 'schedule duplicate';end if;
 j:=public.pothead_notification_test_worker('claim','{}');id:=(j->>'intentId')::uuid;oldlease:=(j->>'lease')::uuid;
 if id is null or j->'quote'->>'testRecipient'<>'bounced@resend.dev' or j->'quote'->>'kind'<>'order_confirmed' then raise exception 'claim invalid';end if;
 m:=jsonb_build_object('from','The Pothead <onboarding@resend.dev>','to',jsonb_build_array('bounced@resend.dev'),'subject','[SANDBOX] fixture','text','SANDBOX TEST — no real order or payment. Fixture only.');
 begin perform public.pothead_notification_test_worker('authorize',jsonb_build_object('intent',id,'lease',oldlease,'payload',m||'{"to":["delivered@resend.dev"]}'::jsonb));raise exception 'arbitrary recipient allowed';exception when raise_exception then if sqlerrm<>'PH_INVALID_WORKER_REQUEST' then raise;end if;end;
 r:=public.pothead_notification_test_worker('authorize',jsonb_build_object('intent',id,'lease',oldlease,'payload',m));first_time:=(r->>'firstSubmitAt')::timestamptz;
 if first_time is null or r->'payload' is distinct from m then raise exception 'payload not frozen';end if;
 r:=public.pothead_notification_test_worker('finish',jsonb_build_object('intent',id,'lease',oldlease,'state','retry','code','uncertain_response','providerId',null));
 if r->>'state'<>'queued' then raise exception 'retry missing';end if;
 update pothead_private.notification_test_outbox set due_at=clock_timestamp()-interval '1 second' where intent_id=id;
 j:=public.pothead_notification_test_worker('claim','{}');
 begin perform public.pothead_notification_test_worker('authorize',jsonb_build_object('intent',id,'lease',oldlease,'payload',m));raise exception 'stale lease accepted';exception when raise_exception then if sqlerrm<>'PH_JOB_LEASE_LOST' then raise;end if;end;
 r:=public.pothead_notification_test_worker('authorize',jsonb_build_object('intent',id,'lease',j->>'lease','payload',m));
 if r->'payload' is distinct from m or (r->>'firstSubmitAt')::timestamptz is distinct from first_time then raise exception 'retry payload changed';end if;
 r:=public.pothead_notification_test_worker('finish',jsonb_build_object('intent',id,'lease',j->>'lease','state','accepted','code','accepted','providerId',provider));
 if r->>'state'<>'accepted' or public.pothead_notification_test_worker('claim','{}') is not null then raise exception 'accepted job repeated';end if;
 if not exists(select 1 from pothead_private.notification_test_outbox where intent_id=id and provider_id=provider and state='accepted') then raise exception 'acceptance evidence missing';end if;
 raise notice 'PH-040E PASS: simulator only, frozen payload, exact retries, stale lease, provider acceptance not delivery';
end $$;
do $$
declare p uuid;i uuid;d uuid;r jsonb;stamp timestamptz:=clock_timestamp();evt text:='msg_fixture_'||replace(gen_random_uuid()::text,'-','');
begin
 select b.provider_id,b.intent_id,o.drop_id into p,i,d from pothead_private.notification_test_outbox b join pothead_private.notification_intents n on n.id=b.intent_id join pothead_private.orders o on o.id=n.order_id where b.state='accepted';
 if p is null then raise exception 'fixture acceptance absent';end if;
 if has_function_privilege('anon','public.pothead_record_notification_provider_event(text,uuid,text,timestamptz)','EXECUTE') or has_function_privilege('authenticated','public.pothead_record_notification_provider_event(text,uuid,text,timestamptz)','EXECUTE') or has_table_privilege('service_role','pothead_private.notification_provider_events','SELECT') or has_function_privilege('anon','public.pothead_preview_notifications(uuid,integer)','EXECUTE') then raise exception 'provider grant leak';end if;
 begin perform public.pothead_record_notification_provider_event(evt,p,'email.delivered',stamp);raise exception 'disabled webhook accepted';exception when raise_exception then if sqlerrm<>'PH_NOTIFICATION_WEBHOOK_DISABLED' then raise;end if;end;
 r:=public.pothead_preview_notifications(d,0);
 if not exists(select 1 from jsonb_array_elements(r->'rows') x where x->>'id'=i::text and x->>'delivery'='accepted') then raise exception 'acceptance treated as delivered';end if;
 update pothead_private.commerce_control set notification_webhook_enabled=true where singleton;
 if public.pothead_record_notification_provider_event(evt,p,'email.delivered',stamp)<>'recorded' or public.pothead_record_notification_provider_event(evt,p,'email.delivered',stamp)<>'duplicate' then raise exception 'event replay not idempotent';end if;
 begin perform public.pothead_record_notification_provider_event(evt,p,'email.bounced',stamp);raise exception 'conflicting replay accepted';exception when raise_exception then if sqlerrm<>'PH_PROVIDER_EVENT_CONFLICT' then raise;end if;end;
 perform public.pothead_record_notification_provider_event(evt||'_sent',p,'email.sent',stamp-interval '1 minute');
 r:=public.pothead_preview_notifications(d,0);
 if not exists(select 1 from jsonb_array_elements(r->'rows') x where x->>'id'=i::text and x->>'delivery'='delivered' and not(x?'payload') and not(x?'email')) then raise exception 'delivery projection regressed or leaked data';end if;
 perform public.pothead_record_notification_provider_event(evt||'_bounce',p,'email.bounced',stamp);
 r:=public.pothead_preview_notifications(d,0);
 if not exists(select 1 from jsonb_array_elements(r->'rows') x where x->>'id'=i::text and x->>'delivery'='review') then raise exception 'contradictory terminal events not flagged';end if;
 if (select count(*) from pothead_private.notification_provider_events where provider_id=p)<>3 or (select count(*) from pothead_private.notification_test_outbox where state='accepted')<>1 then raise exception 'provider event mutated send state';end if;
 raise notice 'PH-040F1 PASS: default-off provider event capture, exact replay, delivery evidence, out-of-order and contradictory event review';
end $$;
do $$ declare o uuid;n uuid;begin
 select i.order_id into o from pothead_private.notification_intents i join pothead_private.notification_test_outbox b on b.intent_id=i.id where b.state='accepted';
 perform pothead_private.transition_demo_order(o,'preparing');perform pothead_private.transition_demo_order(o,'ready');
 select id into n from pothead_private.notification_intents where order_id=o and kind='pickup_ready';
 if n is null or pothead_private.notification_test_quote(n) is not null then raise exception 'bounce address allowed for subsequent notification';end if;
 if public.pothead_notification_test_worker('schedule','{}')<>'0'::jsonb then raise exception 'bounce address scheduled follow-up';end if;
 raise notice 'PH-040F2 PASS: bound bounce recipient and no follow-up sends';
end $$;
rollback;
