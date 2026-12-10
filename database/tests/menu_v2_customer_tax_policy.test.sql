\set ON_ERROR_STOP on
begin;
\ir menu_v2_stock_fixture.sql
do $$ begin
 if has_function_privilege('anon','public.pothead_preview_menu_v2_customer_tax(text,uuid,integer,jsonb)','EXECUTE') or has_function_privilege('service_role','public.pothead_preview_menu_v2_customer_tax(text,uuid,integer,jsonb)','EXECUTE') or has_table_privilege('authenticated','pothead_private.menu_v2_customer_tax_policies','SELECT') then raise exception 'tax policy grant leak';end if;
end $$;
update pothead_private.menu_v2_customer_control set enabled=true;
update pothead_private.drops set sales_open_at=clock_timestamp()-interval '1 hour' where id='52000000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000000012"}',true);
do $$ begin
 begin perform public.pothead_preview_menu_v2_customer_tax('read','52000000-0000-4000-8000-000000000001',1,null);raise exception 'nonowner tax read';exception when raise_exception then if sqlerrm<>'PH_OWNER_REQUIRED' then raise;end if;end;
end $$;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$
declare d uuid:='52000000-0000-4000-8000-000000000001';p jsonb;r jsonb;lines jsonb:='[{"id":"a","kind":"potato","cents":6},{"id":"b","kind":"potato","cents":6},{"id":"c","kind":"drink","cents":100}]';
begin
 if public.pothead_preview_menu_v2_customer_tax('read',d,1,null)->'policy' is distinct from 'null'::jsonb then raise exception 'implicit tax policy';end if;
 begin perform public.pothead_preview_menu_v2_customer_publication('publish',d,1);raise exception 'missing policy published';exception when raise_exception then if sqlerrm<>'PH_V2_TAX_POLICY_REQUIRED' then raise;end if;end;
 p:='{"mode":"configured","rateBasisPoints":825,"rounding":"order_half_up","taxable":{"potato":true,"topping":true,"container":true,"combo":true,"side":true,"drink":false},"jurisdictionNote":"Fictional calculation only"}';
 if public.pothead_preview_menu_v2_customer_tax('save',d,1,p)->>'publishReady'<>'false' then raise exception 'candidate treated as approved';end if;
 r:=public.pothead_preview_menu_v2_customer_tax('preview',d,1,lines);
 if r->>'subtotalCents'<>'112' or r->>'taxableCents'<>'12' or r->>'taxCents'<>'1' or r->>'totalCents'<>'113' then raise exception 'order rounding mismatch';end if;
 perform public.pothead_preview_menu_v2_customer_tax('save',d,1,p||'{"rounding":"line_half_up"}');
 if public.pothead_preview_menu_v2_customer_tax('preview',d,1,lines)->>'taxCents'<>'0' then raise exception 'line rounding mismatch';end if;
 begin perform public.pothead_preview_menu_v2_customer_publication('publish',d,1);raise exception 'candidate published';exception when raise_exception then if sqlerrm<>'PH_V2_TAX_POLICY_REQUIRED' then raise;end if;end;
 begin perform public.pothead_preview_menu_v2_customer_tax('save',d,1,p||'{"mode":"fictional_no_tax"}');raise exception 'nonzero fictional tax accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_TAX_POLICY' then raise;end if;end;
 p:='{"mode":"fictional_no_tax","rateBasisPoints":0,"rounding":"order_half_up","taxable":{"potato":false,"topping":false,"container":false,"combo":false,"side":false,"drink":false},"jurisdictionNote":"Fictional sandbox only"}';
 if public.pothead_preview_menu_v2_customer_tax('save',d,1,p)->>'publishReady'<>'true' then raise exception 'explicit zero policy not ready';end if;
 if public.pothead_preview_menu_v2_customer_publication('publish',d,1)->>'taxReady'<>'true' then raise exception 'zero tax publication blocked';end if;
 begin perform public.pothead_preview_menu_v2_customer_tax('save',d,1,p);raise exception 'published policy edited';exception when raise_exception then if sqlerrm<>'PH_TAX_POLICY_LOCKED' then raise;end if;end;
 if public.pothead_preview_menu_v2_customer_tax('preview',d,1,lines)->>'totalCents'<>'112' then raise exception 'locked policy preview mismatch';end if;
end $$;
reset role;
rollback;
