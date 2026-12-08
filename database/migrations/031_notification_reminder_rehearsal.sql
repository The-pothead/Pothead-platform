-- PH-040D: reminder intent rehearsal only; no delivery or contact data.
begin;
alter table pothead_private.notification_intents drop constraint notification_intents_kind_check;
alter table pothead_private.notification_intents add constraint notification_intents_kind_check check(kind in ('order_confirmed','pickup_ready','order_cancelled','refund_succeeded','pickup_reminder'));
alter table pothead_private.commerce_control add column notification_reminder_rehearsal_enabled boolean not null default false;
alter table pothead_private.commerce_control add column notification_reminder_lead_minutes integer not null default 60 check(notification_reminder_lead_minutes between 15 and 180);
create function pothead_private.schedule_notification_reminders(p_now timestamptz) returns integer
language plpgsql volatile security invoker set search_path='' as $$
declare lead integer;n integer;
begin
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'PH_ISOLATION_REQUIRED';end if;
 if p_now is null or not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_NOTIFICATION_REMINDERS_DISABLED';end if;
 select notification_reminder_lead_minutes into lead from pothead_private.commerce_control where singleton and notification_capture_enabled and notification_rehearsal_enabled and notification_reminder_rehearsal_enabled;
 if not found then raise exception 'PH_NOTIFICATION_REMINDERS_DISABLED';end if;
 insert into pothead_private.notification_intents(order_id,kind)
 select o.id,'pickup_reminder' from pothead_private.orders o
 join pothead_private.pickup_slots s on s.id=o.pickup_slot_id and s.drop_id=o.drop_id
 join pothead_private.notification_intents c on c.order_id=o.id and c.kind='order_confirmed'
 where o.mode='stripe_test' and o.status in ('confirmed','preparing') and c.created_at<=p_now
 and s.starts_at>p_now and s.starts_at<=p_now+make_interval(mins=>lead)
 and not exists(select 1 from pothead_private.notification_intents i where i.order_id=o.id and i.kind='pickup_reminder')
 and not exists(select 1 from pothead_private.refund_requests r where r.order_id=o.id and r.cancel_order and r.state not in ('failed','canceled','succeeded'))
 and not exists(select 1 from pothead_private.external_audit_jobs a join pothead_private.payment_holds h on h.id=a.hold_id where h.converted_order_id=o.id and a.review_latched)
 order by s.starts_at,o.id limit 100 on conflict do nothing;
 get diagnostics n=row_count;return n;
end $$;
create function pothead_private.notification_reminder_tick() returns integer
language sql volatile security definer set search_path='' as $$ select pothead_private.schedule_notification_reminders(clock_timestamp()); $$;
create function public.pothead_notification_reminder_tick() returns integer
language sql volatile security invoker set search_path='' as $$ select pothead_private.notification_reminder_tick(); $$;
revoke all on function pothead_private.schedule_notification_reminders(timestamptz),pothead_private.notification_reminder_tick(),public.pothead_notification_reminder_tick() from public,anon,authenticated,service_role;
grant execute on function pothead_private.notification_reminder_tick(),public.pothead_notification_reminder_tick() to service_role;
commit;
