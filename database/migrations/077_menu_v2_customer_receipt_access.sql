-- PH-051M3: read-only receipt capability, independent of checkout authorization.
begin;
create table pothead_private.menu_v2_customer_receipt_access(
 reservation_id uuid primary key references pothead_private.menu_v2_customer_test_paid(reservation_id),
 digest text not null unique check(digest ~ '^[a-f0-9]{64}$'),
 issued_epoch bigint not null,
 expires_epoch bigint not null check(expires_epoch=issued_epoch+2592000),
 revoked_at timestamptz
);
alter table pothead_private.menu_v2_customer_receipt_access enable row level security;
revoke all on pothead_private.menu_v2_customer_receipt_access from public,anon,authenticated,service_role;
create function pothead_private.menu_v2_customer_receipt_projection(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare a pothead_private.menu_v2_customer_allocations%rowtype;r jsonb;
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_PREVIEW_DISABLED';end if;
 select * into a from pothead_private.menu_v2_customer_allocations where id=p_id;
 if not found then return null;end if;
 select jsonb_build_object('id',a.id,'dropId',a.drop_id,'state',coalesce(f.state,'confirmed'),'refundState',coalesce(rf.state,'none'),'pickupAt',ps.starts_at,'pickupEndsAt',ps.ends_at,'confirmedAt',pr.confirmed_at,'updatedAt',greatest(coalesce(f.updated_at,pr.confirmed_at),coalesce(rf.updated_at,pr.confirmed_at)),'subtotalCents',pr.amounts->'subtotalCents','taxCents',pr.amounts->'taxCents','totalCents',pr.amounts->'totalCents','lines',pr.amounts->'lines','previewOnly',true)
 into r from pothead_private.menu_v2_customer_test_paid pr
 join pothead_private.menu_v2_customer_payment_outcomes po on po.reservation_id=pr.reservation_id and po.outcome='paid'
 join pothead_private.pickup_slots ps on ps.id=a.slot_id and ps.drop_id=a.drop_id
 left join pothead_private.menu_v2_customer_fulfillment f on f.reservation_id=a.id
 left join pothead_private.menu_v2_customer_refunds rf on rf.reservation_id=a.id
 where pr.reservation_id=a.id and a.state='consumed';
 return r;
end $$;
create or replace function pothead_private.menu_v2_customer_tracking_worker(p_session uuid,p_digest text,p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_PREVIEW_DISABLED';end if;
 perform pothead_private.menu_v2_customer_payment_owner(p_session,p_digest,p_id);
 return pothead_private.menu_v2_customer_receipt_projection(p_id);
end $$;
create function pothead_private.menu_v2_customer_receipt_access_worker(p_action text,p_id uuid,p_digest text,p_session uuid,p_checkout_digest text) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare a pothead_private.menu_v2_customer_receipt_access%rowtype;n bigint:=floor(extract(epoch from clock_timestamp()));r jsonb;
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_PREVIEW_DISABLED';end if;
 if p_id is null or p_digest is null or p_digest !~ '^[a-f0-9]{64}$' then raise exception 'PH_RECEIPT_ACCESS_REQUIRED';end if;
 if p_action='issue' then
  perform pothead_private.menu_v2_customer_payment_owner(p_session,p_checkout_digest,p_id);
  if pothead_private.menu_v2_customer_receipt_projection(p_id) is null then raise exception 'PH_RECEIPT_ACCESS_REQUIRED';end if;
  insert into pothead_private.menu_v2_customer_receipt_access(reservation_id,digest,issued_epoch,expires_epoch) values(p_id,p_digest,n,n+2592000) on conflict(reservation_id) do nothing;
 elsif p_action='read' then
  if p_session is not null or p_checkout_digest is not null then raise exception 'PH_RECEIPT_ACCESS_REQUIRED';end if;
 else raise exception 'PH_RECEIPT_ACCESS_REQUIRED';end if;
 select * into a from pothead_private.menu_v2_customer_receipt_access where reservation_id=p_id and digest=p_digest and revoked_at is null and issued_epoch<=n and expires_epoch>n;
 if not found then raise exception 'PH_RECEIPT_ACCESS_REQUIRED';end if;
 r:=pothead_private.menu_v2_customer_receipt_projection(p_id);
 if r is null then raise exception 'PH_RECEIPT_ACCESS_REQUIRED';end if;
 return jsonb_build_object('receipt',r,'expiresAt',a.expires_epoch);
end $$;
create function public.pothead_menu_v2_customer_receipt_access_worker(p_action text,p_id uuid,p_digest text,p_session uuid,p_checkout_digest text) returns jsonb
language sql volatile security invoker set search_path='' as $$select pothead_private.menu_v2_customer_receipt_access_worker(p_action,p_id,p_digest,p_session,p_checkout_digest);$$;
revoke all on function pothead_private.menu_v2_customer_receipt_projection(uuid),pothead_private.menu_v2_customer_receipt_access_worker(text,uuid,text,uuid,text),public.pothead_menu_v2_customer_receipt_access_worker(text,uuid,text,uuid,text) from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_customer_receipt_access_worker(text,uuid,text,uuid,text),public.pothead_menu_v2_customer_receipt_access_worker(text,uuid,text,uuid,text) to service_role;
commit;
