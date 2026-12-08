\set ON_ERROR_STOP on
begin;
\i database/tests/menu_v2_stock_fixture.sql
do $$
declare d uuid:='52000000-0000-4000-8000-000000000001';s uuid;h uuid;paid uuid;req jsonb;q jsonb;k jsonb;dem jsonb;a jsonb;p jsonb;facts jsonb;sid text;i integer;
begin
 if has_function_privilege('anon','pothead_private.menu_v2_reconcile_payment(uuid,uuid,jsonb)','EXECUTE') or has_function_privilege('authenticated','pothead_private.menu_v2_reconcile_payment(uuid,uuid,jsonb)','EXECUTE') or has_function_privilege('service_role','pothead_private.menu_v2_reconcile_payment(uuid,uuid,jsonb)','EXECUTE') or has_table_privilege('service_role','pothead_private.menu_v2_paid_rehearsals','SELECT') then raise exception 'payment outcome grant leak';end if;
 select id into strict s from pothead_private.pickup_slots where drop_id=d order by starts_at limit 1;
 req:=jsonb_build_object('dropId',d,'version',d::text||':1','potatoes','[{"recipeKey":"build_your_own","notes":"fixture"}]'::jsonb,'extras','{}'::jsonb);
 q:='{"jumboPotatoes":1,"subtotalCents":1348,"containers":1,"dessertServings":0,"lines":[{"recipeKey":"build_your_own"}],"demand":{"butter":8,"mac_and_cheese":88},"beverages":{"bottled_water":1},"sideServings":{"side_mac_and_cheese":1,"side_chips":1}}';
 k:=jsonb_build_object('version',d::text||':1','previewOnly',true,'jumboPotatoes',1,'subtotalCents',1348,'separateContainers',1,'tickets','[{"recipeKey":"build_your_own","notes":"fixture"}]'::jsonb);
 dem:='{"potato":1,"recipe:build_your_own":1,"ingredient:butter":16,"ingredient:mac_and_cheese":176,"container":1,"side:side_chips":1,"drink:bottled_water":1}'::jsonb||jsonb_build_object('slot:'||s::text,1);
 a:=jsonb_build_object('currency','usd','version',d::text||':1','policy','{"id":"fixture_only","revision":1,"mode":"fictional_no_tax","rateBasisPoints":0,"rounding":"order_half_up"}'::jsonb,'lines','[{"id":"fixture","kind":"potato","key":"build_your_own","label":"Fixture charge","cents":1348,"taxable":false}]'::jsonb,'taxableCents',0,'subtotalCents',1348,'taxCents',0,'totalCents',1348);
 for i in 1..2 loop
  h:=gen_random_uuid();sid:='cs_test_fixture'||i;
  perform pothead_private.menu_v2_reserve_rehearsal(h,d,1,s,req,q,k,dem);
  p:=pothead_private.menu_v2_stage_payment(h,d,a,'https://fixture.vercel.app');
  perform pothead_private.menu_v2_begin_payment(h,d);
  facts:=jsonb_build_object('id',sid,'livemode',false,'mode','payment','currency','usd','client_reference_id',h,'metadata',jsonb_build_object('reservation_id',h,'environment','pothead-v2-test'),'amount_subtotal',1348,'amount_total',1348,'expires_at',p->'expires_epoch','total_details','{"amount_tax":0,"amount_discount":0,"amount_shipping":0}'::jsonb,'status','open','payment_status','unpaid','payment_intent',null);
  if pothead_private.menu_v2_reconcile_payment(h,d,facts||'{"amount_total":1}')->>'decision'<>'manual_review' or exists(select 1 from pothead_private.menu_v2_payment_outcomes where reservation_id=h) then raise exception 'bad amount changed payment outcome';end if;
  if i=1 then
   if pothead_private.menu_v2_reconcile_payment(h,d,facts)->>'decision'<>'wait' then raise exception 'open session not waiting';end if;
   if pothead_private.menu_v2_reconcile_payment(h,d,facts||'{"status":"expired","payment_intent":"pi_uncertain"}')->>'decision'<>'manual_review' then raise exception 'unverified expiry released';end if;
   facts:=facts||'{"status":"expired"}';
   if pothead_private.menu_v2_reconcile_payment(h,d,facts)->>'decision'<>'release_once' or pothead_private.menu_v2_reconcile_payment(h,d,facts)->>'decision'<>'already_released' then raise exception 'expired payment replay failed';end if;
   if not exists(select 1 from pothead_private.menu_v2_stock_holds where id=h and state='released') or exists(select 1 from pothead_private.menu_v2_paid_rehearsals where reservation_id=h) then raise exception 'expiry not atomic';end if;
   if pothead_private.menu_v2_reconcile_payment(h,d,facts||'{"status":"complete","payment_status":"paid","payment_intent":"pi_late"}')->>'decision'<>'manual_review' then raise exception 'late paid contradiction accepted';end if;
  else
   paid:=h;facts:=facts||'{"status":"complete","payment_status":"paid","payment_intent":"pi_fixture"}';
   if pothead_private.menu_v2_reconcile_payment(h,d,facts)->>'decision'<>'confirm_once' or pothead_private.menu_v2_reconcile_payment(h,d,facts)->>'decision'<>'already_confirmed' then raise exception 'paid replay failed';end if;
   if not exists(select 1 from pothead_private.menu_v2_paid_rehearsals where reservation_id=h and amounts=a and kitchen=k) or not exists(select 1 from pothead_private.menu_v2_stock_holds where id=h and state='held') then raise exception 'paid kitchen or stock snapshot missing';end if;
   begin perform pothead_private.menu_v2_release_stock(h,d);raise exception 'paid stock released';exception when raise_exception then if sqlerrm<>'PH_PAYMENT_REVIEW' then raise;end if;end;
   if pothead_private.menu_v2_reconcile_payment(h,d,facts||'{"status":"expired","payment_status":"unpaid","payment_intent":null}')->>'decision'<>'manual_review' then raise exception 'contradictory expiry accepted';end if;
  end if;
 end loop;
 if (select count(*) from pothead_private.menu_v2_paid_rehearsals where reservation_id=paid)<>1 then raise exception 'duplicate paid rehearsal';end if;
 begin perform pothead_private.menu_v2_reserve_rehearsal(gen_random_uuid(),d,1,s,req,q,k,dem);raise exception 'paid stock incorrectly freed';exception when raise_exception then if sqlerrm<>'PH_STOCK_SHORTAGE' then raise;end if;end;
 if has_function_privilege('anon','public.pothead_preview_menu_v2_kitchen(uuid,uuid,integer)','EXECUTE') or has_function_privilege('service_role','public.pothead_preview_menu_v2_kitchen(uuid,uuid,integer)','EXECUTE') then raise exception 'kitchen grant leak';end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$
declare d uuid:='52000000-0000-4000-8000-000000000001';r jsonb;s uuid;
begin
 r:=public.pothead_preview_menu_v2_kitchen(d,null,0);
 if r->'previewOnly' is distinct from 'true'::jsonb or r->>'queueTotal'<>'1' or r->>'potatoes'<>'1' or jsonb_array_length(r->'queue')<>1 then raise exception 'paid only kitchen scope incorrect';end if;
 if not exists(select 1 from jsonb_array_elements(r->'requirements') x where x->>'key'='ingredient:mac_and_cheese' and x->>'quantity'='176' and x->>'unit'='sixteenths_oz') or not exists(select 1 from jsonb_array_elements(r->'requirements') x where x->>'key'='drink:bottled_water' and x->>'quantity'='1' and x->>'unit'='count') then raise exception 'prepared demand mismatch';end if;
 if r->'queue'->0->'kitchen'->'tickets'->0->>'notes'<>'fixture' then raise exception 'frozen kitchen notes missing';end if;
 s:=(r->'queue'->0->>'slot_id')::uuid;
 if public.pothead_preview_menu_v2_kitchen(d,s,0)->>'queueTotal'<>'1' then raise exception 'slot scope mismatch';end if;
 if jsonb_array_length(public.pothead_preview_menu_v2_kitchen(d,null,20)->'queue')<>0 or public.pothead_preview_menu_v2_kitchen(d,null,20)->'requirements' is distinct from r->'requirements' then raise exception 'pagination changed prep totals';end if;
 begin perform public.pothead_preview_menu_v2_kitchen(d,gen_random_uuid(),0);raise exception 'foreign slot accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_V2_KITCHEN' then raise;end if;end;
end $$;
reset role;

set local role authenticated;
do $$
declare d uuid:='52000000-0000-4000-8000-000000000001';r jsonb;receipt jsonb;id uuid;
begin
 r:=public.pothead_preview_menu_v2_finance(d,0);
 if r->>'paidOrders'<>'1' or r->>'potatoes'<>'1' or r->>'subtotalCents'<>'1348' or r->>'taxCents'<>'0' or r->>'totalCents'<>'1348' then raise exception 'paid-only finance totals incorrect';end if;
 if r->'categories'->0->>'kind'<>'potato' or r->'categories'->0->>'cents'<>'1348' then raise exception 'charge breakdown incorrect';end if;
 id:=(r->'receipts'->0->>'id')::uuid;
 receipt:=public.pothead_preview_menu_v2_receipt(d,id);
 if receipt->>'paymentState'<>'test_paid' or receipt->'amounts'->>'totalCents'<>'1348' or receipt->'kitchen'->'tickets'->0->>'notes'<>'fixture' then raise exception 'frozen receipt mismatch';end if;
 if jsonb_array_length(public.pothead_preview_menu_v2_finance(d,20)->'receipts')<>0 or public.pothead_preview_menu_v2_finance(d,20)->'categories' is distinct from r->'categories' then raise exception 'finance pagination altered totals';end if;
 begin perform public.pothead_preview_menu_v2_receipt(d,gen_random_uuid());raise exception 'unknown receipt returned';exception when raise_exception then if sqlerrm<>'PH_V2_RECEIPT_UNAVAILABLE' then raise;end if;end;
end $$;
reset role;
do $$ begin
 if has_function_privilege('anon','public.pothead_preview_menu_v2_receipt(uuid,uuid)','EXECUTE') or has_function_privilege('service_role','public.pothead_preview_menu_v2_finance(uuid,integer)','EXECUTE') then raise exception 'finance grant leak';end if;
end $$;
rollback;
