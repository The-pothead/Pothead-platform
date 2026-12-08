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
do $$ declare c text:=current_setting('pothead.paid_pass');other text:=current_setting('pothead.other_pass');d uuid:='41000000-0000-4000-8000-000000000001';s uuid:=current_setting('pothead.checkout_slot')::uuid;lines jsonb:='[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000}]';q jsonb;k uuid;contact jsonb:='{"firstName":"Test","lastName":"","email":"delivered@resend.dev","phone":"+19035550123","vehicleMake":"Ford","vehicleModel":"F-150","vehicleColor":"White","emailMarketingOptIn":false,"smsOrderOptIn":true}';begin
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
 if not exists(select 1 from pothead_private.checkout_contacts where hold_id=k and first_name='Test' and last_name='' and email='delivered@resend.dev' and phone='+19035550123' and vehicle_make='Ford' and vehicle_model='F-150' and vehicle_color='White' and not email_marketing_opt_in) then raise exception 'contact binding missing';end if;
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
update pothead_private.commerce_control set sms_rehearsal_enabled=true where singleton;
do $$ declare j jsonb;r jsonb;id uuid;lease uuid;h uuid;begin
 if has_function_privilege('anon','public.pothead_sms_rehearsal_worker(text,jsonb)','EXECUTE') or has_function_privilege('authenticated','public.pothead_sms_rehearsal_worker(text,jsonb)','EXECUTE') or has_table_privilege('service_role','pothead_private.sms_rehearsal_jobs','SELECT') then raise exception 'SMS queue grant leak';end if;
 if public.pothead_sms_rehearsal_worker('schedule','{}')<>'1'::jsonb or public.pothead_sms_rehearsal_worker('schedule','{}')<>'0'::jsonb then raise exception 'SMS schedule duplicate';end if;
 j:=public.pothead_sms_rehearsal_worker('claim','{}');id:=(j->>'intentId')::uuid;lease:=(j->>'lease')::uuid;
 if id is null or j->'quote'->>'kind'<>'order_confirmed' or j->'quote'?'phone' or j->'quote'?'email' then raise exception 'invalid SMS quote';end if;
 perform public.pothead_guest_sms_preferences(current_setting('pothead.paid_pass'),'withdraw');
 r:=public.pothead_sms_rehearsal_worker('finish',jsonb_build_object('intent',id,'lease',lease,'decision','rendered','version',1,'digest',repeat('a',64)));
 if r->>'state'<>'suppressed' then raise exception 'withdrawn leased SMS not suppressed';end if;
 if not exists(select 1 from pothead_private.sms_rehearsal_jobs where intent_id=id and state='suppressed' and message_digest is null and quote is null) then raise exception 'suppressed SMS persisted digest';end if;
 if public.pothead_sms_rehearsal_worker('schedule','{}')<>'0'::jsonb or public.pothead_sms_rehearsal_worker('claim','{}') is not null then raise exception 'withdrawn SMS requeued';end if;
 begin perform public.pothead_sms_rehearsal_worker('finish',jsonb_build_object('intent',id,'lease',lease,'decision','rendered','version',1,'digest',repeat('a',64)));raise exception 'stale finish accepted';exception when raise_exception then if sqlerrm<>'PH_JOB_LEASE_LOST' then raise;end if;end;
 raise notice 'PH-041C PASS: deduplicated consent-only rehearsal; withdrawn leased job suppressed; no recipient data';
end $$;
rollback;
