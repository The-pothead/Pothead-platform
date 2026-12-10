\set ON_ERROR_STOP on
begin;
\i database/tests/menu_v2_stock_fixture.sql
do $$
declare d uuid:='52000000-0000-4000-8000-000000000001';s uuid;h uuid:=gen_random_uuid();req jsonb;q jsonb;k jsonb;dem jsonb;a jsonb;p jsonb;b jsonb;
begin
 if has_function_privilege('anon','pothead_private.menu_v2_stage_payment(uuid,uuid,jsonb,text)','EXECUTE') or has_function_privilege('authenticated','pothead_private.menu_v2_begin_payment(uuid,uuid)','EXECUTE') or has_function_privilege('service_role','pothead_private.menu_v2_attach_payment(uuid,uuid,text)','EXECUTE') or has_table_privilege('service_role','pothead_private.menu_v2_payment_quotes','SELECT') then raise exception 'payment quote grant leak';end if;
 select id into strict s from pothead_private.pickup_slots where drop_id=d order by starts_at limit 1;
 req:=jsonb_build_object('dropId',d,'version',d::text||':1','potatoes','[{"recipeKey":"build_your_own","notes":"fixture"}]'::jsonb,'extras','{}'::jsonb);
 q:='{"jumboPotatoes":1,"subtotalCents":1348,"containers":1,"dessertServings":0,"lines":[{"recipeKey":"build_your_own"}],"demand":{"butter":8,"mac_and_cheese":88},"beverages":{"bottled_water":1},"sideServings":{"side_mac_and_cheese":1,"side_chips":1}}';
 k:=jsonb_build_object('version',d::text||':1','previewOnly',true,'jumboPotatoes',1,'subtotalCents',1348,'separateContainers',1,'tickets','[{"recipeKey":"build_your_own","notes":"fixture"}]'::jsonb);
 dem:='{"potato":1,"recipe:build_your_own":1,"ingredient:butter":16,"ingredient:mac_and_cheese":176,"container":1,"side:side_chips":1,"drink:bottled_water":1}'::jsonb||jsonb_build_object('slot:'||s::text,1);
 perform pothead_private.menu_v2_reserve_rehearsal(h,d,1,s,req,q,k,dem);
 a:=jsonb_build_object('currency','usd','version',d::text||':1','policy','{"id":"fixture_only","revision":1,"mode":"fictional_no_tax","rateBasisPoints":0,"rounding":"order_half_up"}'::jsonb,'lines','[{"id":"fixture","kind":"potato","key":"build_your_own","label":"Fixture charge","cents":1348,"taxable":false}]'::jsonb,'taxableCents',0,'subtotalCents',1348,'taxCents',0,'totalCents',1348);
 begin perform pothead_private.menu_v2_stage_payment(h,d,a||'{"totalCents":1}','https://fixture.vercel.app');raise exception 'bad amount accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_V2_PAYMENT_QUOTE' then raise;end if;end;
 begin perform pothead_private.menu_v2_stage_payment(h,d,a,'https://the-pothead.vercel.app');raise exception 'production origin accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_V2_PAYMENT_QUOTE' then raise;end if;end;
 p:=pothead_private.menu_v2_stage_payment(h,d,a,'https://fixture.vercel.app');
 if p->>'phase'<>'unstarted' or (p->>'expires_epoch')::bigint-(p->>'created_epoch')::bigint<>2100 or p is distinct from pothead_private.menu_v2_stage_payment(h,d,a,'https://fixture.vercel.app') then raise exception 'immutable quote replay failed';end if;
 begin perform pothead_private.menu_v2_stage_payment(h,d,a,'https://other.vercel.app');raise exception 'changed origin accepted';exception when raise_exception then if sqlerrm<>'PH_IDEMPOTENCY_CONFLICT' then raise;end if;end;
 begin perform pothead_private.menu_v2_attach_payment(h,d,'cs_test_fixture');raise exception 'attach without begin';exception when raise_exception then if sqlerrm<>'PH_INVALID_V2_PAYMENT_QUOTE' then raise;end if;end;
 b:=pothead_private.menu_v2_begin_payment(h,d);
 if b->>'phase'<>'creating' or b is distinct from pothead_private.menu_v2_begin_payment(h,d) then raise exception 'begin replay failed';end if;
 begin perform pothead_private.menu_v2_release_stock(h,d);raise exception 'creating hold released';exception when raise_exception then if sqlerrm<>'PH_PAYMENT_REVIEW' then raise;end if;end;
 p:=pothead_private.menu_v2_attach_payment(h,d,'cs_test_fixture');
 if p->>'phase'<>'attached' or p is distinct from pothead_private.menu_v2_attach_payment(h,d,'cs_test_fixture') then raise exception 'attach replay failed';end if;
 begin perform pothead_private.menu_v2_attach_payment(h,d,'cs_test_other');raise exception 'second session accepted';exception when raise_exception then if sqlerrm<>'PH_IDEMPOTENCY_CONFLICT' then raise;end if;end;
 begin perform pothead_private.menu_v2_release_stock(h,d);raise exception 'attached hold released';exception when raise_exception then if sqlerrm<>'PH_PAYMENT_REVIEW' then raise;end if;end;
end $$;
rollback;
