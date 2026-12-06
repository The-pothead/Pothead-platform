\set ON_ERROR_STOP on
begin;
do $$ begin
 if has_function_privilege('anon','public.pothead_edge_authorize(text,text)','EXECUTE') or has_function_privilege('authenticated','public.pothead_edge_authorize(text,text)','EXECUTE') then raise exception 'edge grant leak';end if;
 if public.pothead_edge_authorize('webhook',null) or public.pothead_edge_authorize('tick',repeat('a',64)) then raise exception 'edge enabled by default';end if;
end $$;
update pothead_private.commerce_control set worker_enabled=true,edge_scheduler_digest=repeat('a',64);
set local role service_role;
do $$ begin
 if not public.pothead_edge_authorize('probe',repeat('a',64)) or public.pothead_edge_authorize('probe',repeat('b',64)) or public.pothead_edge_authorize('tick',repeat('a',64)) or public.pothead_edge_authorize('webhook',null) then raise exception 'edge preflight gate mismatch';end if;
end $$;
reset role;
update pothead_private.commerce_control set edge_webhook_enabled=true,edge_scheduler_enabled=true;
set local role service_role;
do $$ begin
 if not public.pothead_edge_authorize('webhook',null) or public.pothead_edge_authorize('webhook',repeat('a',64)) or not public.pothead_edge_authorize('tick',repeat('a',64)) or public.pothead_edge_authorize('tick',repeat('b',64)) or public.pothead_edge_authorize('unknown',repeat('a',64)) then raise exception 'edge authorization mismatch';end if;
 raise notice 'PH-033F1 PASS: independent disabled gates, scheduler digest and service-only access';
end $$;
reset role;
rollback;
