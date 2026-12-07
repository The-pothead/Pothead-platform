\set ON_ERROR_STOP on
begin;
do $$ begin
 if (select notification_capture_enabled from pothead_private.commerce_control where singleton) then raise exception 'notification capture must default off';end if;
 if has_table_privilege('anon','pothead_private.notification_intents','SELECT') or has_table_privilege('authenticated','pothead_private.notification_intents','SELECT') or has_table_privilege('service_role','pothead_private.notification_intents','INSERT') or has_function_privilege('authenticated','pothead_private.capture_order_notification()','EXECUTE') then raise exception 'notification grants leaked';end if;
end $$;
update pothead_private.commerce_control set notification_capture_enabled=true where singleton;
do $$
declare d uuid:='41000000-0000-4000-8000-000000000001';s uuid;k uuid:=gen_random_uuid();k2 uuid:=gen_random_uuid();p uuid:='20000000-0000-4000-8000-000000000002';q jsonb;facts jsonb;cart jsonb:='[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000}]';r jsonb;
begin
 if has_function_privilege('anon','pothead_private.apply_test_refund(uuid,text,jsonb)','EXECUTE') or has_function_privilege('authenticated','pothead_private.approve_test_refund(uuid,uuid,bigint,boolean,text)','EXECUTE') or has_function_privilege('service_role','pothead_private.begin_test_refund(uuid)','EXECUTE') then raise exception 'refund primitive exposed';end if;
 select id into s from pothead_private.pickup_slots where drop_id=d order by starts_at limit 1;
 insert into pothead_private.stock_movements(id,inventory_item_id,kind,quantity_base,purchase_cost_cents,note,actor_user_id) values(gen_random_uuid(),p,'purchase',2,100,'CI refunds','00000000-0000-4000-8000-000000000001');
 foreach k in array array[k,k2] loop
  q:=pothead_private.reserve_test_payment(d,s,k,cart);
  perform pothead_private.payment_begin_create(k);
  perform pothead_private.payment_attach_session(k,'cs_test_'||replace(k::text,'-',''));
  facts:=jsonb_build_object('id','cs_test_'||replace(k::text,'-',''),'livemode',false,'mode','payment','status','complete','payment_status','paid','currency','usd','amount_subtotal',1000,'amount_total',1000,'client_reference_id',k::text,'metadata',jsonb_build_object('reservation_id',k::text,'environment','pothead-test'),'expires_at',(q->>'expiresAt')::bigint,'payment_intent','pi_'||replace(k::text,'-',''),'total_details',jsonb_build_object('amount_tax',0,'amount_discount',0,'amount_shipping',0));
  r:=pothead_private.apply_test_payment_observation(k,'evt_'||replace(k::text,'-',''),facts->>'id',facts);
  if r->>'decision'<>'confirm_once' then raise exception 'fixture payment failed';end if;
 end loop;
end $$;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$
declare o uuid;o2 uuid;ids uuid[];starts timestamptz;baseline integer;
begin
 select array_agg(id order by id) into ids from pothead_private.orders where mode='stripe_test';o:=ids[1];o2:=ids[2];
 select s.starts_at into starts from pothead_private.orders x join pothead_private.pickup_slots s on s.id=x.pickup_slot_id where x.id=o;
 if has_function_privilege('anon','public.pothead_notification_reminder_tick()','EXECUTE') or has_function_privilege('authenticated','public.pothead_notification_reminder_tick()','EXECUTE') or has_function_privilege('service_role','pothead_private.schedule_notification_reminders(timestamptz)','EXECUTE') then raise exception 'reminder grants leaked';end if;
 begin perform public.pothead_notification_reminder_tick();raise exception 'disabled reminder accepted';exception when raise_exception then if sqlerrm<>'PH_NOTIFICATION_REMINDERS_DISABLED' then raise;end if;end;
 update pothead_private.commerce_control set notification_rehearsal_enabled=true,notification_reminder_rehearsal_enabled=true where singleton;
 if pothead_private.schedule_notification_reminders(starts-interval '61 minutes')<>0 then raise exception 'reminder too early';end if;
 perform pothead_private.transition_demo_order(o2,'preparing');perform pothead_private.transition_demo_order(o2,'ready');
 if pothead_private.schedule_notification_reminders(starts)<>0 then raise exception 'reminder after pickup begins';end if;
 if pothead_private.schedule_notification_reminders(starts-interval '30 minutes')<>1 then raise exception 'eligible reminder missing or ready order reminded';end if;
 if pothead_private.schedule_notification_reminders(starts-interval '29 minutes')<>0 then raise exception 'duplicate reminder';end if;
 if not exists(select 1 from pothead_private.notification_intents where order_id=o and kind='pickup_reminder') or exists(select 1 from pothead_private.notification_intents where order_id=o2 and kind='pickup_reminder') then raise exception 'wrong reminder recipient';end if;
 raise notice 'PH-040D PASS: bounded configurable window, no late or ready reminder, one semantic intent';
end $$;
rollback;
