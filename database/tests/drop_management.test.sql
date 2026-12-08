\set ON_ERROR_STOP on
begin;
insert into pothead_private.preview_gate(enabled) values(true);
do $$ begin
 if has_function_privilege('anon','public.pothead_preview_drop_status(uuid,text)','EXECUTE') then raise exception 'anon drop mutation grant'; end if;
 if pothead_private.chicago_time('2026-12-05T12:00')<>'2026-12-05 18:00Z'::timestamptz then raise exception 'timezone wrong'; end if;
 begin perform pothead_private.chicago_time('2026-03-08T02:30'); raise exception 'nonexistent time accepted'; exception when raise_exception then if sqlerrm<>'PH_INVALID_SCHEDULE' then raise; end if; end;
 begin perform pothead_private.chicago_time('2026-11-01T01:30'); raise exception 'ambiguous time accepted'; exception when raise_exception then if sqlerrm<>'PH_INVALID_SCHEDULE' then raise; end if; end;
 raise notice 'PH-021 PASS: anonymous mutation blocked and Central time DST validation';
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000000012"}',true);
do $$ begin
 begin perform public.pothead_preview_drop_status('40000000-0000-4000-8000-000000000004','closed'); raise exception 'nonowner changed drop'; exception when raise_exception then if sqlerrm<>'PH_OWNER_REQUIRED' then raise; end if; end;
end $$;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$
declare k uuid:=gen_random_uuid(); source uuid:='40000000-0000-4000-8000-000000000004'; a text:=to_char(now() at time zone 'America/Chicago'-interval '1 day','YYYY-MM-DD"T"HH24:MI'); b text:=to_char(now() at time zone 'America/Chicago'+interval '2 days','YYYY-MM-DD"T"HH24:MI'); c text:=to_char(now() at time zone 'America/Chicago'+interval '3 days','YYYY-MM-DD"T"HH24:MI'); e text:=to_char(now() at time zone 'America/Chicago'+interval '3 days 100 minutes','YYYY-MM-DD"T"HH24:MI'); r jsonb; q jsonb;
begin
 begin perform public.pothead_preview_create_drop(gen_random_uuid(),source,'CI',25,20,4,a,b,c,e); raise exception 'insufficient slots accepted'; exception when raise_exception then if sqlerrm<>'PH_SLOT_CAPACITY' then raise; end if; end;
 r:=public.pothead_preview_create_drop(k,source,'CI',25,20,5,a,b,c,e);
 if r->>'status'<>'draft' or r<>public.pothead_preview_create_drop(k,source,'CI',25,20,5,a,b,c,e) then raise exception 'draft or retry wrong'; end if;
 begin perform public.pothead_preview_create_drop(k,source,'Changed',25,20,5,a,b,c,e); raise exception 'changed retry accepted'; exception when raise_exception then if sqlerrm<>'PH_IDEMPOTENCY_CONFLICT' then raise; end if; end;
 select value into q from jsonb_array_elements(public.pothead_preview_catalog()) where value->>'id'=k::text;
 if (q->>'capacity')::int<>25 or jsonb_array_length(q->'slots')<>5 or jsonb_array_length(q->'items')<>2 then raise exception 'draft snapshot wrong'; end if;
 perform public.pothead_preview_drop_status(k,'published');
 perform public.pothead_preview_drop_status(k,'closed');
 begin perform public.pothead_preview_drop_status(k,'published'); raise exception 'closed reopened'; exception when raise_exception then if sqlerrm<>'PH_INVALID_DROP_TRANSITION' then raise; end if; end;
 raise notice 'PH-021 PASS: owner draft creation, slot generation, replay, publish and close';
end $$;
reset role;
rollback;
