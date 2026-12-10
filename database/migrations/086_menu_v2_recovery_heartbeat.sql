-- PH-053F: bounded singleton evidence of completed preview worker ticks.
begin;
create table pothead_private.menu_v2_customer_recovery_heartbeat(
 singleton boolean primary key default true check(singleton),
 started_seq bigint not null default 0 check(started_seq>=0),
 completed_seq bigint not null default 0 check(completed_seq>=0 and completed_seq<=started_seq),
 last_started_at timestamptz,
 last_completed_at timestamptz,
 last_success_at timestamptz,
 last_outcome text check(last_outcome in ('ok','failed')),
 check((started_seq=0)=(last_started_at is null)),
 check((completed_seq=0)=(last_completed_at is null)),
 check((completed_seq=0)=(last_outcome is null))
);
insert into pothead_private.menu_v2_customer_recovery_heartbeat(singleton) values(true);
alter table pothead_private.menu_v2_customer_recovery_heartbeat enable row level security;
revoke all on pothead_private.menu_v2_customer_recovery_heartbeat from public,anon,authenticated,service_role;
create function pothead_private.menu_v2_customer_heartbeat_start() returns text
language plpgsql volatile security definer set search_path='' as $$
declare ticket bigint;
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) or not exists(select 1 from pothead_private.menu_v2_customer_control where recovery_enabled) then raise exception 'PH_V2_CUSTOMER_RECOVERY_DISABLED';end if;
 update pothead_private.menu_v2_customer_recovery_heartbeat set started_seq=started_seq+1,last_started_at=clock_timestamp() where singleton returning started_seq into strict ticket;
 return ticket::text;
end $$;
create function pothead_private.menu_v2_customer_heartbeat_finish(p_ticket text,p_ok boolean) returns boolean
language plpgsql volatile security definer set search_path='' as $$
declare n bigint;changed integer;t timestamptz:=clock_timestamp();
begin
 if p_ticket is null or p_ticket !~ '^[1-9][0-9]{0,17}$' or p_ok is null then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 n:=p_ticket::bigint;
 update pothead_private.menu_v2_customer_recovery_heartbeat
 set completed_seq=n,last_completed_at=t,last_outcome=case when p_ok then 'ok' else 'failed' end,last_success_at=case when p_ok then t else last_success_at end
 where singleton and n<=started_seq and n>completed_seq;
 get diagnostics changed=row_count;
 return changed=1;
end $$;
create function pothead_private.menu_v2_customer_heartbeat_read() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r jsonb;
begin
 perform pothead_private.preview_require_owner();
 select jsonb_build_object('previewOnly',true,'checkedAt',statement_timestamp(),'lastStartedAt',last_started_at,'lastCompletedAt',last_completed_at,'lastSuccessAt',last_success_at,'lastOutcome',last_outcome,'unfinished',started_seq>completed_seq) into strict r from pothead_private.menu_v2_customer_recovery_heartbeat where singleton;
 return r;
end $$;
create function public.pothead_menu_v2_customer_heartbeat_start() returns text language sql volatile security invoker set search_path='' as $$select pothead_private.menu_v2_customer_heartbeat_start();$$;
create function public.pothead_menu_v2_customer_heartbeat_finish(p_ticket text,p_ok boolean) returns boolean language sql volatile security invoker set search_path='' as $$select pothead_private.menu_v2_customer_heartbeat_finish(p_ticket,p_ok);$$;
create function public.pothead_preview_menu_v2_customer_heartbeat_read() returns jsonb language sql stable security invoker set search_path='' as $$select pothead_private.menu_v2_customer_heartbeat_read();$$;
revoke all on function pothead_private.menu_v2_customer_heartbeat_start(),public.pothead_menu_v2_customer_heartbeat_start(),pothead_private.menu_v2_customer_heartbeat_finish(text,boolean),public.pothead_menu_v2_customer_heartbeat_finish(text,boolean),pothead_private.menu_v2_customer_heartbeat_read(),public.pothead_preview_menu_v2_customer_heartbeat_read() from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_customer_heartbeat_start(),public.pothead_menu_v2_customer_heartbeat_start(),pothead_private.menu_v2_customer_heartbeat_finish(text,boolean),public.pothead_menu_v2_customer_heartbeat_finish(text,boolean) to service_role;
grant execute on function pothead_private.menu_v2_customer_heartbeat_read(),public.pothead_preview_menu_v2_customer_heartbeat_read() to authenticated;
commit;
