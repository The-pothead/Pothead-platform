\set ON_ERROR_STOP on
begin;
do $$ begin
 if pothead_private.edge_authorize('notification_test_send',repeat('a',64)) or pothead_private.edge_authorize('notification_rehearsal',repeat('a',64)) then raise exception 'default notification gate open';end if;
 update pothead_private.commerce_control set worker_enabled=true,edge_scheduler_enabled=true,edge_scheduler_digest=repeat('a',64),notification_capture_enabled=true,notification_rehearsal_enabled=true,notification_reminder_rehearsal_enabled=true,notification_test_send_enabled=false where singleton;
 if not pothead_private.edge_authorize('notification_rehearsal',repeat('a',64)) or not pothead_private.edge_authorize('notification_reminders',repeat('a',64)) or pothead_private.edge_authorize('notification_test_send',repeat('a',64)) or pothead_private.edge_authorize('notification_rehearsal',repeat('b',64)) then raise exception 'incorrect rehearsal capability';end if;
 update pothead_private.commerce_control set notification_test_send_enabled=true where singleton;
 if not pothead_private.edge_authorize('notification_test_send',repeat('a',64)) then raise exception 'test send capability missing';end if;
 update pothead_private.commerce_control set edge_scheduler_enabled=false where singleton;
 if pothead_private.edge_authorize('notification_test_send',repeat('a',64)) then raise exception 'scheduler off bypassed';end if;
 raise notice 'PH-040E PASS: distinct default-off scheduler capabilities and authentication';
end $$;
rollback;
