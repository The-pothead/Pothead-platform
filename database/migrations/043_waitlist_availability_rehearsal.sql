-- PH-041E2: atomic availability rehearsal, no recipient or delivery operation.
begin;
alter table pothead_private.commerce_control add column waitlist_rehearsal_enabled boolean not null default false,add column waitlist_send_enabled boolean not null default false check(not waitlist_send_enabled);
create table pothead_private.waitlist_rehearsals(
 entry_id uuid primary key references pothead_private.drop_waitlist(id) on delete restrict,
 rendered_at timestamptz not null default clock_timestamp(),
 template_version integer not null check(template_version=1),
 message_digest text not null check(message_digest ~ '^[a-f0-9]{64}$')
);
alter table pothead_private.waitlist_rehearsals enable row level security;
revoke all on pothead_private.waitlist_rehearsals from public,anon,authenticated,service_role;
-- A false "full" result alone is insufficient: require an open drop, future slot,
-- active published recipe, and enough unreserved ingredients AND packaging for one item.
create function pothead_private.waitlist_can_order(p_drop uuid,p_at timestamptz) returns boolean
language sql stable security invoker set search_path='' as $$
 select exists(select 1 from pothead_private.drops d join pothead_private.locations l on l.id=d.location_id and l.active
 where d.id=p_drop and d.status='published' and d.sales_open_at<=p_at and d.sales_close_at>p_at+interval '35 minutes'
 and d.capacity_potatoes>(select coalesce(sum(o.quantity_potatoes),0) from pothead_private.orders o where o.drop_id=d.id and o.status<>'cancelled')+pothead_private.held_capacity(d.id,null,null)
 and exists(select 1 from pothead_private.pickup_slots s where s.drop_id=d.id and s.starts_at>p_at+interval '35 minutes' and s.capacity_potatoes>(select coalesce(sum(o.quantity_potatoes),0) from pothead_private.orders o where o.pickup_slot_id=s.id and o.status<>'cancelled')+pothead_private.held_capacity(d.id,s.id,null))
 and exists(select 1 from pothead_private.drop_items di join pothead_private.menu_items m on m.id=di.menu_item_id and m.active join pothead_private.recipe_versions r on r.id=di.recipe_version_id and r.status='published'
 where di.drop_id=d.id and di.capacity_potatoes>(select coalesce(sum(ol.quantity_potatoes),0) from pothead_private.order_lines ol join pothead_private.orders o on o.id=ol.order_id where ol.drop_id=d.id and ol.menu_item_id=di.menu_item_id and o.status<>'cancelled')+pothead_private.held_capacity(d.id,null,di.menu_item_id)
 and exists(select 1 from pothead_private.recipe_components rc where rc.recipe_version_id=di.recipe_version_id)
 and not exists(select 1 from pothead_private.recipe_components rc join pothead_private.inventory_items i on i.id=rc.inventory_item_id cross join lateral pothead_private.stock_balance(i.id) b where rc.recipe_version_id=di.recipe_version_id and (not i.active or b.on_hand-b.reserved<rc.quantity_base))));
$$;
create function pothead_private.waitlist_rehearsal_tick() returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare w record;t timestamptz;n integer:=0;
begin
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'PH_ISOLATION_REQUIRED';end if;
 if not exists(select 1 from pothead_private.preview_gate where enabled) or not exists(select 1 from pothead_private.commerce_control where singleton and waitlist_enabled and waitlist_rehearsal_enabled and not waitlist_send_enabled and checkout_enabled and worker_enabled) then raise exception 'PH_WAITLIST_REHEARSAL_DISABLED';end if;
 -- Atomic digest-only operation; no external side effect or lease required.
 for w in select e.id,e.drop_id,e.guest_key from pothead_private.drop_waitlist e join pothead_private.guest_passes g on g.order_key=e.guest_key
 where e.withdrawn_at is null and e.consent_version=1 and e.expires_at>clock_timestamp() and g.expires_at>clock_timestamp() and g.order_id is null
 and not exists(select 1 from pothead_private.payment_holds h where h.id=e.guest_key)
 and not exists(select 1 from pothead_private.waitlist_rehearsals x where x.entry_id=e.id)
 and pothead_private.waitlist_can_order(e.drop_id,clock_timestamp())
 order by e.joined_at,e.id limit 20 for update of e skip locked loop
  t:=clock_timestamp();
  if exists(select 1 from pothead_private.drop_waitlist e join pothead_private.guest_passes g on g.order_key=e.guest_key where e.id=w.id and e.withdrawn_at is null and e.expires_at>t and g.expires_at>t and g.order_id is null and not exists(select 1 from pothead_private.payment_holds h where h.id=e.guest_key)) and pothead_private.waitlist_can_order(w.drop_id,t) then
   insert into pothead_private.waitlist_rehearsals(entry_id,template_version,message_digest) values(w.id,1,encode(sha256(convert_to('The Pothead: Availability may have returned for your selected drop. Check current availability before ordering. No reservation or priority is guaranteed.','UTF8')),'hex')) on conflict do nothing;
   if found then n:=n+1;end if;
  end if;
 end loop;
 return jsonb_build_object('rendered',n,'state',case when n=0 then 'idle' else 'rendered' end);
end $$;
create function public.pothead_waitlist_rehearsal_tick() returns jsonb language sql volatile security invoker set search_path='' as $$ select pothead_private.waitlist_rehearsal_tick(); $$;
revoke all on function pothead_private.waitlist_can_order(uuid,timestamptz),pothead_private.waitlist_rehearsal_tick(),public.pothead_waitlist_rehearsal_tick() from public,anon,authenticated,service_role;
grant execute on function pothead_private.waitlist_rehearsal_tick(),public.pothead_waitlist_rehearsal_tick() to service_role;
create or replace function pothead_private.edge_authorize(p_action text,p_digest text) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare c pothead_private.commerce_control%rowtype;
begin
 select * into c from pothead_private.commerce_control where singleton;
 if not found or not c.worker_enabled or not exists(select 1 from pothead_private.preview_gate where enabled) then return false;end if;
 if p_action='webhook' then return p_digest is null and c.edge_webhook_enabled;end if;
 if p_digest is null or p_digest !~ '^[a-f0-9]{64}$' or c.edge_scheduler_digest is distinct from p_digest then return false;end if;
 if p_action='probe' then return true;end if;
 if not c.edge_scheduler_enabled then return false;end if;
 if p_action='tick' then return true;end if;
 if p_action='refund' then return c.refund_worker_enabled;end if;
 if p_action='audit' then return c.external_audit_enabled;end if;
 if p_action='notification_rehearsal' then return c.notification_capture_enabled and c.notification_rehearsal_enabled;end if;
 if p_action='notification_reminders' then return c.notification_capture_enabled and c.notification_rehearsal_enabled and c.notification_reminder_rehearsal_enabled;end if;
 if p_action='notification_test_send' then return c.notification_capture_enabled and c.notification_test_send_enabled;end if;
 if p_action='sms_rehearsal' then return c.notification_capture_enabled and c.sms_rehearsal_enabled and not c.sms_test_send_enabled;end if;
 if p_action='waitlist_rehearsal' then return c.waitlist_enabled and c.waitlist_rehearsal_enabled and not c.waitlist_send_enabled;end if;
 if p_action='work' then
 return exists(select 1 from pothead_private.payment_jobs j where j.state='queued' and j.due_at<=clock_timestamp() or j.state='running' and j.lease_until<=clock_timestamp())
 or exists(select 1 from pothead_private.payment_holds h where h.state='held' and (h.phase='attached' or h.expires_epoch<=extract(epoch from clock_timestamp())) and not exists(select 1 from pothead_private.payment_jobs j where j.hold_id=h.id and j.state in ('queued','running','review')))
 or (c.refund_worker_enabled and (exists(select 1 from pothead_private.refund_jobs j where j.state='queued' and j.due_at<=clock_timestamp() or j.state='running' and j.lease_until<=clock_timestamp()) or exists(select 1 from pothead_private.refund_requests r where r.state in ('requested','submitting','pending','requires_action') and not exists(select 1 from pothead_private.refund_jobs j where j.request_id=r.id))));
 end if;
 return false;
end $$;


commit;
