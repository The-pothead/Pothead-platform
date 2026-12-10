\set ON_ERROR_STOP on
begin;
update pothead_private.preview_gate set enabled=true;
do $$ begin
 if has_table_privilege('authenticated','pothead_private.brand_content_revisions','SELECT') or has_table_privilege('service_role','pothead_private.brand_content_revisions','UPDATE') or has_function_privilege('anon','public.pothead_preview_brand_content()','EXECUTE') or has_function_privilege('authenticated','public.pothead_preview_brand_content_public()','EXECUTE') or not has_function_privilege('service_role','public.pothead_preview_brand_content_public()','EXECUTE') or has_function_privilege('service_role','public.pothead_preview_save_brand_content(uuid,text,text,integer,text,jsonb,timestamptz,timestamptz,uuid,integer)','EXECUTE') then raise exception 'brand grant mismatch';end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000000012"}',true);
do $$ begin
 begin perform public.pothead_preview_brand_content();raise exception 'nonowner read';exception when raise_exception then if sqlerrm<>'PH_OWNER_REQUIRED' then raise;end if;end;
 begin perform public.pothead_preview_save_brand_content(gen_random_uuid(),'profile','bud',0,'draft','{}',null,null,null,0);raise exception 'nonowner write';exception when raise_exception then if sqlerrm<>'PH_OWNER_REQUIRED' then raise;end if;end;
end $$;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$ declare p jsonb:='{"title":"Fictional teaser","body":"Approved test copy","character":"spudnik","placement":"secret_stash"}'; req uuid:=gen_random_uuid(); saved jsonb;begin
 saved:=public.pothead_preview_save_brand_content(req,'promotion','teaser',0,'published',p,null,null,null,10);
 if saved->>'revision'<>'1' or saved<>public.pothead_preview_save_brand_content(req,'promotion','teaser',0,'published',p,null,null,null,10) then raise exception 'replay mismatch';end if;
 begin perform public.pothead_preview_save_brand_content(req,'promotion','teaser',0,'draft',p,null,null,null,10);raise exception 'changed replay';exception when raise_exception then if sqlerrm<>'PH_IDEMPOTENCY_CONFLICT' then raise;end if;end;
 begin perform public.pothead_preview_save_brand_content(gen_random_uuid(),'promotion','teaser',0,'draft',p,null,null,null,10);raise exception 'stale revision';exception when raise_exception then if sqlerrm<>'PH_BRAND_CONTENT_CONFLICT' then raise;end if;end;
 perform public.pothead_preview_save_brand_content(gen_random_uuid(),'promotion','teaser',1,'draft',jsonb_set(p,'{body}','"Unpublished change"'),null,null,null,10);
 perform public.pothead_preview_save_brand_content(gen_random_uuid(),'promotion','future',0,'published',p,now()+interval '1 day',null,null,0);
 perform public.pothead_preview_save_brand_content(gen_random_uuid(),'promotion','expired',0,'published',p,now()-interval '2 days',now()-interval '1 day',null,0);
 perform public.pothead_preview_save_brand_content(gen_random_uuid(),'promotion','retired',0,'published',p,null,null,null,0);
 perform public.pothead_preview_save_brand_content(gen_random_uuid(),'promotion','retired',1,'archived',p,null,null,null,0);
 perform public.pothead_preview_save_brand_content(gen_random_uuid(),'profile','bud',0,'published','{"name":"Bud the Spud","phrase":"Loaded","personality":"Cool","story":"Crew leader"}',null,null,null,0);
 begin perform public.pothead_preview_save_brand_content(gen_random_uuid(),'promotion','bad',0,'published',p||'{"priceCents":1}',null,null,null,0);raise exception 'commerce field accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_BRAND_CONTENT' then raise;end if;end;
 begin perform public.pothead_preview_save_brand_content(gen_random_uuid(),'promotion','bad',0,'published',jsonb_set(p,'{character}','"bud"'),null,null,null,0);raise exception 'wrong teaser identity';exception when raise_exception then if sqlerrm<>'PH_INVALID_BRAND_CONTENT' then raise;end if;end;
 if (select count(*) from jsonb_array_elements(public.pothead_preview_brand_content()->'records'))<>5 then raise exception 'owner revision projection mismatch';end if;
end $$;
reset role;
set local role service_role;
do $$ declare r jsonb;begin
 r:=public.pothead_preview_brand_content_public();
 if (select count(*) from jsonb_array_elements(r->'records'))<>2 or r::text not like '%Approved test copy%' or r::text like '%Unpublished change%' or r::text like '%saved_by%' or r::text like '%drop_id%' or r::text like '%request_id%' or r::text like '%expired%' or r::text like '%future%' or r::text like '%retired%' then raise exception 'brand public visibility mismatch';end if;
end $$;
reset role;
do $$ begin
 if exists(select 1 from pothead_private.menu_v2_customer_control where enabled or payment_enabled or recovery_enabled or refund_enabled) then raise exception 'commerce gates changed';end if;
 if (select payload->>'priceCents' from pothead_private.menu_v2_revisions where kind='recipe' and key='classic' and revision=1)<>'999' then raise exception 'menu changed';end if;
end $$;
update pothead_private.preview_gate set enabled=false;
set local role service_role;
do $$ begin
 begin perform public.pothead_preview_brand_content_public();raise exception 'disabled preview read';exception when raise_exception then if sqlerrm<>'PH_PREVIEW_DISABLED' then raise;end if;end;
end $$;
reset role;
rollback;
