-- Standalone read-only installation guard; caller must stop on error.
do $$ begin
 if current_user<>'postgres' then raise exception 'PH_SCHEDULER_OPERATOR_REQUIRED';end if;
 if to_regnamespace('pothead_scheduler_private') is null then raise exception 'PH_SCHEDULER_SCHEMA_REQUIRED';end if;
 if to_regclass('pothead_scheduler_private.menu_v2_health') is not null or to_regprocedure('pothead_scheduler_private.menu_v2_tick(boolean)') is not null or exists(select 1 from cron.job where jobname='pothead-preview-menu-v2-reconciliation') then raise exception 'PH_SCHEDULER_ALREADY_INSTALLED';end if;
 if not exists(select 1 from pothead_private.menu_v2_customer_control where singleton and not recovery_enabled and not refund_enabled) then raise exception 'PH_SCHEDULER_INSTALL_GATES';end if;
end $$;
