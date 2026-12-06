\set ON_ERROR_STOP on
begin;
insert into pothead_private.preview_gate(enabled) values(true);
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000000012"}',true);
do $$ begin
 begin perform public.pothead_preview_issue_guest_pass(); raise exception 'nonowner issued pass'; exception when raise_exception then if sqlerrm<>'PH_OWNER_REQUIRED' then raise; end if; end;
end $$;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
-- Do not print even a disposable pass in CI output.
do $$ begin perform set_config('pothead.ci_pass',public.pothead_preview_issue_guest_pass()->>'code',true); end $$;
reset role;
do $$ begin
 if has_table_privilege('anon','pothead_private.guest_passes','SELECT') or has_table_privilege('anon','pothead_private.orders','SELECT') or has_function_privilege('anon','pothead_private.place_demo_order(uuid,uuid,uuid,jsonb)','EXECUTE') or has_function_privilege('anon','public.pothead_preview_queue()','EXECUTE') or has_function_privilege('anon','public.pothead_preview_issue_guest_pass()','EXECUTE') then raise exception 'unexpected guest grant'; end if;
 raise notice 'PH-015 PASS: guest has no direct data, owner operations or raw engine access';
end $$;
set local role anon;
select set_config('request.jwt.claims','{"role":"anon"}',true);
do $$
declare c text:=current_setting('pothead.ci_pass'); r jsonb; d uuid:='40000000-0000-4000-8000-000000000004'; s uuid:='50000000-0000-4000-8000-000000000004'; lines jsonb:='[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000}]';
begin
 begin perform public.pothead_guest_catalog(repeat('a',64)); raise exception 'invalid pass accepted'; exception when raise_exception then if sqlerrm<>'PH_INVALID_PASS' then raise; end if; end;
 if jsonb_array_length(public.pothead_guest_catalog(c)->'drops')<>4 then raise exception 'guest catalog includes closed or missing drops'; end if;
 r:=public.pothead_guest_place(c,d,s,lines);
 if r<>public.pothead_guest_place(c,d,s,lines) or (public.pothead_guest_catalog(c)->'receipt'->>'order_id') is distinct from (r->>'order_id') then raise exception 'guest replay or receipt recovery failed'; end if;
 begin perform public.pothead_guest_place(c,d,s,'[{"menu_id":"classic","quantity":2,"quoted_price_cents":1000}]'); raise exception 'second order accepted'; exception when raise_exception then if sqlerrm<>'PH_IDEMPOTENCY_CONFLICT' then raise; end if; end;
 raise notice 'PH-015 PASS: invalid pass denied, guest order and receipt recovery, retry same order only';
end $$;
reset role;
update pothead_private.guest_passes set expires_at=now()-interval '1 second';
set local role anon;
do $$ begin
 begin perform public.pothead_guest_catalog(current_setting('pothead.ci_pass')); raise exception 'expired pass accepted'; exception when raise_exception then if sqlerrm<>'PH_INVALID_PASS' then raise; end if; end;
 raise notice 'PH-015 PASS: expired guest pass denied';
end $$;
reset role;
rollback;
