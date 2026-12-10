\set ON_ERROR_STOP on
begin;
\ir menu_v2_stock_fixture.sql
do $$
declare job jsonb;old_lease uuid;refund_facts jsonb;refund_request uuid:=gen_random_uuid();d uuid:='52000000-0000-4000-8000-000000000001';s uuid;cs uuid:=gen_random_uuid();h uuid:=gen_random_uuid();proof text:=repeat('a',64);req jsonb;q jsonb;k jsonb;dem jsonb;charge_snapshot jsonb;p jsonb;facts jsonb;sid text:='cs_test_workerfixture';r jsonb;role_name text;origin text:='https://the-pothead-git-ph-050-menu-v2-builder-v-and-l.vercel.app';
begin
 foreach role_name in array array['anon','authenticated'] loop
  if has_function_privilege(role_name,'public.pothead_menu_v2_customer_payment_worker(text,uuid,text,uuid,jsonb)','EXECUTE') or has_function_privilege(role_name,'public.pothead_menu_v2_customer_settlement_worker(text,uuid,jsonb)','EXECUTE') then raise exception 'browser payment worker grant leak';end if;
 end loop;
 if not has_function_privilege('service_role','public.pothead_menu_v2_customer_payment_worker(text,uuid,text,uuid,jsonb)','EXECUTE') or not has_function_privilege('service_role','public.pothead_menu_v2_customer_settlement_worker(text,uuid,jsonb)','EXECUTE') or has_function_privilege('service_role','pothead_private.menu_v2_customer_payment_read(uuid)','EXECUTE') then raise exception 'worker grant scope mismatch';end if;
 update pothead_private.preview_gate set enabled=true;
 update pothead_private.menu_v2_customer_control set enabled=true,payment_enabled=true;
 update pothead_private.drops set sales_open_at=clock_timestamp()-interval '1 hour' where id=d;
 perform pothead_private.menu_v2_customer_publish(d,1);
 select id into strict s from pothead_private.pickup_slots where drop_id=d order by starts_at limit 1;
 perform pothead_private.menu_v2_customer_session_issue(cs,proof,floor(extract(epoch from clock_timestamp()))::bigint);
 req:=jsonb_build_object('dropId',d,'version',d::text||':1','potatoes','[{"recipeKey":"build_your_own","notes":"fixture"}]'::jsonb,'extras','{}'::jsonb);
 q:='{"jumboPotatoes":1,"subtotalCents":1348,"containers":1,"dessertServings":0,"lines":[{"recipeKey":"build_your_own"}],"demand":{"butter":8,"mac_and_cheese":88},"beverages":{"bottled_water":1},"sideServings":{"side_mac_and_cheese":1,"side_chips":1}}';
 k:=jsonb_build_object('version',d::text||':1','previewOnly',true,'jumboPotatoes',1,'subtotalCents',1348,'separateContainers',1,'tickets','[{"recipeKey":"build_your_own","notes":"fixture"}]'::jsonb);
 dem:='{"potato":1,"recipe:build_your_own":1,"ingredient:butter":16,"ingredient:mac_and_cheese":176,"container":1,"side:side_chips":1,"drink:bottled_water":1}'::jsonb||jsonb_build_object('slot:'||s::text,1);
 charge_snapshot:=jsonb_build_object('currency','usd','version',d::text||':1','policy','{"id":"fixture_only","revision":1,"mode":"fictional_no_tax","rateBasisPoints":0,"rounding":"order_half_up"}'::jsonb,'lines','[{"id":"fixture","kind":"potato","key":"build_your_own","label":"Fixture charge","cents":1348,"taxable":false}]'::jsonb,'taxableCents',0,'subtotalCents',1348,'taxCents',0,'totalCents',1348);
 perform pothead_private.menu_v2_customer_reserve(cs,proof,h,d,1,s,req,q,k,dem);
 foreach role_name in array array['anon','service_role'] loop
  if has_function_privilege(role_name,'public.pothead_preview_menu_v2_customer_kitchen(uuid,uuid,integer)','EXECUTE') or has_function_privilege(role_name,'public.pothead_preview_menu_v2_customer_finance(uuid,integer)','EXECUTE') or has_function_privilege(role_name,'public.pothead_preview_menu_v2_customer_receipt(uuid,uuid)','EXECUTE') then raise exception 'customer report grant leak';end if;
 end loop;
 -- Pending orders cannot enter the kitchen or gross totals.
 set local role authenticated;
 perform set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000000012"}',true);
 begin perform public.pothead_preview_menu_v2_customer_kitchen(d,null,0);raise exception 'nonowner kitchen';exception when raise_exception then if sqlerrm<>'PH_OWNER_REQUIRED' then raise;end if;end;
 begin perform public.pothead_preview_menu_v2_customer_finance(d,0);raise exception 'nonowner finance';exception when raise_exception then if sqlerrm<>'PH_OWNER_REQUIRED' then raise;end if;end;
 begin perform public.pothead_preview_menu_v2_customer_receipt(d,h);raise exception 'nonowner receipt';exception when raise_exception then if sqlerrm<>'PH_OWNER_REQUIRED' then raise;end if;end;
 perform set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
 if public.pothead_preview_menu_v2_customer_kitchen(d,null,0)->>'queueTotal'<>'0' or public.pothead_preview_menu_v2_customer_finance(d,0)->>'totalCents'<>'0' then raise exception 'pending order counted';end if;
 begin perform public.pothead_preview_menu_v2_customer_receipt(d,h);raise exception 'pending receipt returned';exception when raise_exception then if sqlerrm<>'PH_V2_RECEIPT_UNAVAILABLE' then raise;end if;end;
 reset role;
 perform pothead_private.menu_v2_customer_pickup_worker('save',cs,proof,h,'{"name":"Test Customer","phone":"+12025550123","color":"White","make":"Ford","model":"F-150"}');
 p:=public.pothead_menu_v2_customer_payment_worker('stage',cs,proof,h,jsonb_build_object('amounts',charge_snapshot,'origin',origin));
 perform public.pothead_menu_v2_customer_payment_worker('begin',cs,proof,h,null);
 facts:=jsonb_build_object('id',sid,'livemode',false,'mode','payment','currency','usd','client_reference_id',h,'metadata',jsonb_build_object('reservation_id',h,'environment','pothead-v2-customer-test'),'amount_subtotal',1348,'amount_total',1348,'expires_at',p->'expires_epoch','total_details','{"amount_tax":0,"amount_discount":0,"amount_shipping":0}'::jsonb,'status','complete','payment_status','paid','payment_intent','pi_reportfixture');
 if pothead_private.menu_v2_customer_reconcile_payment(h,facts)->>'decision'<>'confirm_once' or pothead_private.menu_v2_customer_reconcile_payment(h,facts)->>'decision'<>'already_confirmed' then raise exception 'paid settlement replay mismatch';end if;
 update pothead_private.menu_v2_customer_control set enabled=false,payment_enabled=false;
 set local role authenticated;
 r:=public.pothead_preview_menu_v2_customer_kitchen(d,null,0);
 if r->>'scope'<>'customer_test' or r->>'queueTotal'<>'1' or r->>'potatoes'<>'1' or r->'queue'->0->>'id'<>h::text or r->'queue'->0->'pickup'->>'model'<>'F-150' or r->'queue'->0->'pickup'->>'name'<>'Test Customer' or r->'queue'->0->'pickup'?'phone' then raise exception 'paid kitchen projection mismatch';end if;
 if not exists(select 1 from jsonb_array_elements(r->'requirements') x where x->>'key'='ingredient:mac_and_cheese' and x->>'quantity'='176') then raise exception 'prepared ingredient totals missing';end if;
 if public.pothead_preview_menu_v2_customer_kitchen(d,s,20)->>'queueTotal'<>'1' or jsonb_array_length(public.pothead_preview_menu_v2_customer_kitchen(d,s,20)->'queue')<>0 then raise exception 'scope totals depend on page';end if;
 r:=public.pothead_preview_menu_v2_customer_finance(d,0);
 if r->>'scope'<>'customer_test' or r->>'paidOrders'<>'1' or r->>'subtotalCents'<>'1348' or r->>'taxCents'<>'0' or r->>'totalCents'<>'1348' or r->'categories'->0->>'cents'<>'1348' or r->'receipts'->0->>'id'<>h::text then raise exception 'financial totals mismatch';end if;
 r:=public.pothead_preview_menu_v2_customer_receipt(d,h);
 if r->>'scope'<>'customer_test' or r->'amounts' is distinct from charge_snapshot or r->'kitchen' is distinct from k or r?'pickup' then raise exception 'receipt snapshot mismatch';end if;
 if public.pothead_preview_menu_v2_kitchen(d,null,0)->>'queueTotal'<>'0' or public.pothead_preview_menu_v2_finance(d,0)->>'paidOrders'<>'0' then raise exception 'customer order leaked into rehearsal reports';end if;

 -- A paid receipt is historical; approval must not fabricate a provider outcome.
 if public.pothead_preview_menu_v2_customer_refund('read',d,h,null,null)->>'state'<>'none' then raise exception 'unexpected refund';end if;
 begin perform public.pothead_preview_menu_v2_customer_refund('approve',d,h,refund_request,'Fixture cancellation');raise exception 'disabled approval accepted';exception when raise_exception then if sqlerrm<>'PH_CUSTOMER_REFUND_DISABLED' then raise;end if;end;
 reset role;
 if has_function_privilege('anon','public.pothead_preview_menu_v2_customer_refund(text,uuid,uuid,uuid,text)','EXECUTE') or has_function_privilege('service_role','public.pothead_preview_menu_v2_customer_refund(text,uuid,uuid,uuid,text)','EXECUTE') or has_table_privilege('authenticated','pothead_private.menu_v2_customer_refunds','SELECT') then raise exception 'refund grant leak';end if;
 update pothead_private.menu_v2_customer_control set refund_enabled=true;
 set local role authenticated;
 perform set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000000012"}',true);
 begin perform public.pothead_preview_menu_v2_customer_refund('approve',d,h,refund_request,'Fixture cancellation');raise exception 'nonowner refund';exception when raise_exception then if sqlerrm<>'PH_OWNER_REQUIRED' then raise;end if;end;
 perform set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
 -- A preparing order is deliberately outside this initial policy; rollback the simulated prep.
 begin
  perform public.pothead_preview_menu_v2_customer_fulfill(d,h,gen_random_uuid(),'confirmed','preparing',false);
  begin perform public.pothead_preview_menu_v2_customer_refund('approve',d,h,refund_request,'Fixture cancellation');raise exception 'preparing refund accepted';exception when raise_exception then if sqlerrm<>'PH_CUSTOMER_REFUND_REVIEW_REQUIRED' then raise;end if;end;
  raise exception 'rollback_simulated_preparation';
 exception when raise_exception then if sqlerrm<>'rollback_simulated_preparation' then raise;end if;end;
 r:=public.pothead_preview_menu_v2_customer_refund('approve',d,h,refund_request,'Fixture cancellation');
 if r->>'state'<>'approved' or r->>'amountCents'<>'1348' or r->>'eligible'<>'false' then raise exception 'approval mismatch';end if;
 if public.pothead_preview_menu_v2_customer_refund('approve',d,h,refund_request,'Fixture cancellation') is distinct from r then raise exception 'approval replay mismatch';end if;
 begin perform public.pothead_preview_menu_v2_customer_refund('approve',d,h,refund_request,'Changed reason');raise exception 'changed approval accepted';exception when raise_exception then if sqlerrm<>'PH_IDEMPOTENCY_CONFLICT' then raise;end if;end;
 begin perform public.pothead_preview_menu_v2_customer_fulfill(d,h,gen_random_uuid(),'confirmed','preparing',false);raise exception 'approved cancellation prepared';exception when raise_exception then if sqlerrm<>'PH_CUSTOMER_REFUND_PENDING' then raise;end if;end;
 if public.pothead_preview_menu_v2_customer_kitchen(d,null,0)->>'queueTotal'<>'0' or public.pothead_preview_menu_v2_customer_finance(d,0)->>'totalCents'<>'1348' then raise exception 'cancellation kitchen or gross history mismatch';end if;
 reset role;
 set local role service_role;
 if public.pothead_menu_v2_customer_tracking_worker(cs,proof,h)->>'refundState'<>'approved' then raise exception 'customer cancellation status missing';end if;
 reset role;
 if not exists(select 1 from pothead_private.menu_v2_customer_allocations where id=h and state='consumed') or not exists(select 1 from pothead_private.menu_v2_customer_refunds where reservation_id=h and state='approved' and stripe_refund_id is null) then raise exception 'approval altered stock or fabricated refund';end if;

 if has_function_privilege('anon','public.pothead_menu_v2_customer_refund_worker(text,jsonb)','EXECUTE') or has_function_privilege('authenticated','public.pothead_menu_v2_customer_refund_worker(text,jsonb)','EXECUTE') or not has_function_privilege('service_role','public.pothead_menu_v2_customer_refund_worker(text,jsonb)','EXECUTE') then raise exception 'refund worker grant mismatch';end if;
 begin perform public.pothead_menu_v2_customer_refund_worker('claim','{"allowSubmit":true}');raise exception 'disabled worker accepted';exception when raise_exception then if sqlerrm<>'PH_V2_CUSTOMER_RECOVERY_DISABLED' then raise;end if;end;
 update pothead_private.menu_v2_customer_control set recovery_enabled=true;
 set local role service_role;
 if public.pothead_menu_v2_customer_refund_worker('claim','{"allowSubmit":false}') is not null then raise exception 'disabled submission claimed';end if;
 job:=public.pothead_menu_v2_customer_refund_worker('claim','{"allowSubmit":true}');
 if job->>'reservationId'<>h::text or job->>'state'<>'creating' or job->>'amountCents'<>'1348' or job->>'paymentIntent'<>'pi_reportfixture' then raise exception 'refund claim mismatch';end if;
 if public.pothead_menu_v2_customer_refund_worker('claim','{"allowSubmit":true}') is not null then raise exception 'duplicate active lease';end if;
 if public.pothead_menu_v2_customer_refund_worker('authorize',jsonb_build_object('id',h,'lease',job->>'lease'))<>'true'::jsonb then raise exception 'lease authorization mismatch';end if;
 old_lease:=(job->>'lease')::uuid;
 perform public.pothead_menu_v2_customer_refund_worker('fail',jsonb_build_object('id',h,'lease',old_lease));
 reset role;
 update pothead_private.menu_v2_customer_refunds set due_at=clock_timestamp()-interval '1 second' where reservation_id=h;
 set local role service_role;
 r:=public.pothead_menu_v2_customer_refund_worker('claim','{"allowSubmit":true}');
 if r->>'requestId'<>job->>'requestId' or r->'firstSubmitEpoch' is distinct from job->'firstSubmitEpoch' or r->>'lease'=old_lease::text then raise exception 'retry fence mismatch';end if;
 begin perform public.pothead_menu_v2_customer_refund_worker('fail',jsonb_build_object('id',h,'lease',old_lease));raise exception 'stale worker wrote';exception when raise_exception then if sqlerrm<>'PH_JOB_LEASE_LOST' then raise;end if;end;
 refund_facts:=jsonb_build_object('id','re_customerfixture','object','refund','amount',1348,'currency','usd','payment_intent','pi_reportfixture','metadata',jsonb_build_object('refund_request_id',refund_request,'reservation_id',h,'environment','pothead-v2-customer-test'),'status','pending');
 -- Mismatched evidence enters review; use a rolled-back subtransaction to test.
 begin
  if public.pothead_menu_v2_customer_refund_worker('finish',jsonb_build_object('id',h,'lease',r->>'lease','facts',refund_facts||'{"amount":1}'))->>'state'<>'review' then raise exception 'mismatch accepted';end if;
  raise exception 'rollback_mismatch';
 exception when raise_exception then if sqlerrm<>'rollback_mismatch' then raise;end if;end;
 if public.pothead_menu_v2_customer_refund_worker('finish',jsonb_build_object('id',h,'lease',r->>'lease','facts',refund_facts))->>'state'<>'attached' then raise exception 'pending refund not attached';end if;
 reset role;
 update pothead_private.menu_v2_customer_control set refund_enabled=false;
 update pothead_private.menu_v2_customer_refunds set due_at=clock_timestamp()-interval '1 second' where reservation_id=h;
 set local role authenticated;
 r:=public.pothead_preview_menu_v2_customer_finance(d,0);
 if r->>'refundedCents'<>'0' or r->>'netCollectedCents'<>'1348' then raise exception 'unverified refund netted';end if;
 reset role;
 set local role service_role;
 job:=public.pothead_menu_v2_customer_refund_worker('claim','{"allowSubmit":false}');
 if job->>'refundId'<>'re_customerfixture' or job->>'state'<>'attached' then raise exception 'disabled creation blocked recovery';end if;
 if public.pothead_menu_v2_customer_refund_worker('finish',jsonb_build_object('id',h,'lease',job->>'lease','facts',refund_facts||'{"status":"succeeded"}'))->>'state'<>'succeeded' then raise exception 'verified refund not settled';end if;
 if public.pothead_menu_v2_customer_refund_worker('claim','{"allowSubmit":true}') is not null then raise exception 'terminal refund reclaimed';end if;
 if public.pothead_menu_v2_customer_tracking_worker(cs,proof,h)->>'refundState'<>'succeeded' then raise exception 'customer refund status mismatch';end if;
 reset role;
 set local role authenticated;
 r:=public.pothead_preview_menu_v2_customer_finance(d,0);
 if r->>'totalCents'<>'1348' or r->>'refundedCents'<>'1348' or r->>'netCollectedCents'<>'0' or r->'receipts'->0->>'refunded_cents'<>'1348' then raise exception 'verified refund financial totals mismatch';end if;
 reset role;
 if not exists(select 1 from pothead_private.menu_v2_customer_allocations where id=h and state='consumed') then raise exception 'refund released stock';end if;
end $$;
rollback;
