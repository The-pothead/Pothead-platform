-- PH-040A: capture transactional notification intents, not deliverable emails.
-- No recipient, message body, provider credentials, historical backfill or network calls.
begin;
alter table pothead_private.commerce_control add column notification_capture_enabled boolean not null default false;
create table pothead_private.notification_intents(
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null references pothead_private.orders(id) on delete restrict,
 kind text not null check(kind in ('order_confirmed','pickup_ready','order_cancelled','refund_succeeded')),
 refund_request_id uuid references pothead_private.refund_requests(id) on delete restrict,
 created_at timestamptz not null default clock_timestamp(),
 check((kind='refund_succeeded')=(refund_request_id is not null))
);
create unique index notification_order_kind_once on pothead_private.notification_intents(order_id,kind) where refund_request_id is null;
create unique index notification_refund_once on pothead_private.notification_intents(refund_request_id) where refund_request_id is not null;
alter table pothead_private.notification_intents enable row level security;
revoke all on pothead_private.notification_intents from public,anon,authenticated,service_role;
create function pothead_private.capture_order_notification() returns trigger
language plpgsql security invoker set search_path='' as $$
declare k text;
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) or not exists(select 1 from pothead_private.commerce_control where singleton and notification_capture_enabled) then return new;end if;
 if not exists(select 1 from pothead_private.orders where id=new.order_id and mode='stripe_test') then return new;end if;
 k:=case new.new_status when 'confirmed' then 'order_confirmed' when 'ready' then 'pickup_ready' when 'cancelled' then 'order_cancelled' else null end;
 if k is not null then
  insert into pothead_private.notification_intents(order_id,kind) values(new.order_id,k) on conflict do nothing;
 end if;
 return new;
end $$;
create function pothead_private.capture_refund_notification() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if new.state='succeeded' and old.state is distinct from new.state
 and exists(select 1 from pothead_private.preview_gate where enabled)
 and exists(select 1 from pothead_private.commerce_control where singleton and notification_capture_enabled)
 and exists(select 1 from pothead_private.orders where id=new.order_id and mode='stripe_test') then
  insert into pothead_private.notification_intents(order_id,kind,refund_request_id) values(new.order_id,'refund_succeeded',new.id) on conflict do nothing;
 end if;
 return new;
end $$;
revoke all on function pothead_private.capture_order_notification(),pothead_private.capture_refund_notification() from public,anon,authenticated,service_role;
create trigger capture_order_notification after insert on pothead_private.order_status_events for each row execute function pothead_private.capture_order_notification();
create trigger capture_refund_notification after update of state on pothead_private.refund_requests for each row execute function pothead_private.capture_refund_notification();
commit;
