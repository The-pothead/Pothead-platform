-- PH-041E: preview-only capacity waitlist, separate consent; no sends or holds.
begin;
alter table pothead_private.commerce_control add column waitlist_enabled boolean not null default false;
create table pothead_private.drop_waitlist(
 id uuid primary key default gen_random_uuid(),
 drop_id uuid not null references pothead_private.drops(id) on delete restrict,
 guest_key uuid not null references pothead_private.guest_passes(order_key) on delete restrict,
 email text not null check(length(email)<=254 and email=lower(email) and (email='delivered@resend.dev' or email ~ '^[a-z0-9][a-z0-9._+-]{0,63}@example\.invalid$')),
 consent_version integer not null check(consent_version=1),
 joined_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null,
 withdrawn_at timestamptz,
 unique(drop_id,guest_key),unique(drop_id,email),
 check(expires_at>joined_at),check(withdrawn_at is null or withdrawn_at>=joined_at)
);
alter table pothead_private.drop_waitlist enable row level security;
revoke all on pothead_private.drop_waitlist from public,anon,authenticated,service_role;
create index drop_waitlist_guest on pothead_private.drop_waitlist(guest_key);
create function pothead_private.waitlist_capacity_full(p_drop uuid,p_at timestamptz) returns boolean
language sql stable security invoker set search_path='' as $$
 select exists(select 1 from pothead_private.drops d join pothead_private.locations l on l.id=d.location_id and l.active
 where d.id=p_drop and d.status='published' and d.sales_open_at<=p_at and d.sales_close_at>p_at+interval '35 minutes'
 and (d.capacity_potatoes <= (select coalesce(sum(o.quantity_potatoes),0) from pothead_private.orders o where o.drop_id=d.id and o.status<>'cancelled')+pothead_private.held_capacity(d.id,null,null)
 or not exists(select 1 from pothead_private.pickup_slots s where s.drop_id=d.id and s.starts_at>p_at+interval '35 minutes' and s.capacity_potatoes>(select coalesce(sum(o.quantity_potatoes),0) from pothead_private.orders o where o.pickup_slot_id=s.id and o.status<>'cancelled')+pothead_private.held_capacity(d.id,s.id,null))
 or not exists(select 1 from pothead_private.drop_items di join pothead_private.menu_items m on m.id=di.menu_item_id and m.active join pothead_private.recipe_versions r on r.id=di.recipe_version_id and r.status='published' where di.drop_id=d.id and di.capacity_potatoes>(select coalesce(sum(ol.quantity_potatoes),0) from pothead_private.order_lines ol join pothead_private.orders o on o.id=ol.order_id where ol.drop_id=d.id and ol.menu_item_id=di.menu_item_id and o.status<>'cancelled')+pothead_private.held_capacity(d.id,null,di.menu_item_id))));
$$;
create function pothead_private.guest_waitlist(p_code text,p_action text,p_drop uuid,p_email text,p_consent boolean) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare g pothead_private.guest_passes%rowtype;d pothead_private.drops%rowtype;w pothead_private.drop_waitlist%rowtype; t timestamptz; rows jsonb;
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) or not exists(select 1 from pothead_private.commerce_control where singleton and waitlist_enabled) then raise exception 'PH_WAITLIST_DISABLED';end if;
 if p_code is null or p_code !~ '^[a-f0-9]{64}$' or p_action is null or p_action not in ('status','join','withdraw') then raise exception 'PH_INVALID_PASS';end if;
 select * into g from pothead_private.guest_passes where digest=encode(sha256(convert_to(p_code,'UTF8')),'hex') for update;
 if not found or g.order_id is not null or clock_timestamp()>g.expires_at+interval '7 days' then raise exception 'PH_INVALID_PASS';end if;
 if p_action='status' then
  if p_drop is not null or p_email is not null or p_consent is not null then raise exception 'PH_INVALID_WAITLIST';end if;
  select coalesce(jsonb_agg(jsonb_build_object('drop',w2.drop_id,'label',d2.label,'state',case when w2.withdrawn_at is not null then 'withdrawn' when w2.expires_at<=clock_timestamp() or d2.status<>'published' or d2.sales_close_at<=clock_timestamp()+interval '35 minutes' then 'expired' else 'waiting' end) order by w2.joined_at),'[]'::jsonb) into rows from pothead_private.drop_waitlist w2 join pothead_private.drops d2 on d2.id=w2.drop_id where w2.guest_key=g.order_key;
  return jsonb_build_object('entries',rows);
 end if;
 if p_drop is null then raise exception 'PH_INVALID_WAITLIST';end if;
 if p_action='withdraw' then
  if p_email is not null or p_consent is not null then raise exception 'PH_INVALID_WAITLIST';end if;
  update pothead_private.drop_waitlist set withdrawn_at=clock_timestamp() where guest_key=g.order_key and drop_id=p_drop and withdrawn_at is null;
  return jsonb_build_object('state','withdrawn');
 end if;
 if p_consent is distinct from true or p_email is null or length(p_email)>254 or p_email<>lower(p_email) or not(p_email='delivered@resend.dev' or p_email ~ '^[a-z0-9][a-z0-9._+-]{0,63}@example\.invalid$') then raise exception 'PH_INVALID_WAITLIST';end if;
 if g.expires_at<=clock_timestamp() or exists(select 1 from pothead_private.payment_holds where id=g.order_key) then raise exception 'PH_INVALID_PASS';end if;
 select * into d from pothead_private.drops where id=p_drop for update;
 if not found then raise exception 'PH_WAITLIST_UNAVAILABLE';end if;
 select * into w from pothead_private.drop_waitlist where guest_key=g.order_key and drop_id=p_drop;
 if found then
  if w.email<>p_email then raise exception 'PH_INVALID_WAITLIST';end if;
  return jsonb_build_object('state',case when w.withdrawn_at is not null then 'withdrawn' when w.expires_at<=clock_timestamp() or d.status<>'published' or d.sales_close_at<=clock_timestamp()+interval '35 minutes' then 'expired' else 'waiting' end);
 end if;
 t:=clock_timestamp();
 if not pothead_private.waitlist_capacity_full(p_drop,t) then raise exception 'PH_WAITLIST_UNAVAILABLE';end if;
 if (select count(*) from pothead_private.drop_waitlist where guest_key=g.order_key)>=5 or (select count(*) from pothead_private.drop_waitlist where drop_id=p_drop)>=500 then raise exception 'PH_WAITLIST_LIMIT';end if;
 insert into pothead_private.drop_waitlist(drop_id,guest_key,email,consent_version,expires_at) values(p_drop,g.order_key,p_email,1,d.sales_close_at-interval '35 minutes') on conflict do nothing;
 -- Same generic response for another pass using an existing address; never disclose membership.
 return jsonb_build_object('state','submitted');
end $$;
create function pothead_private.preview_waitlist(p_drop uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare d pothead_private.drops%rowtype;
begin
 perform pothead_private.preview_require_owner();
 select * into d from pothead_private.drops where id=p_drop;
 if not found then raise exception 'PH_INVALID_DROP';end if;
 return (select jsonb_build_object('total',count(*),'waiting',count(*) filter(where withdrawn_at is null and expires_at>clock_timestamp() and d.status='published' and d.sales_close_at>clock_timestamp()+interval '35 minutes'),'withdrawn',count(*) filter(where withdrawn_at is not null),'expired',count(*) filter(where withdrawn_at is null and (expires_at<=clock_timestamp() or d.status<>'published' or d.sales_close_at<=clock_timestamp()+interval '35 minutes'))) from pothead_private.drop_waitlist where drop_id=p_drop);
end $$;
create function public.pothead_guest_waitlist(p_code text,p_action text,p_drop uuid,p_email text,p_consent boolean) returns jsonb
language sql volatile security invoker set search_path='' as $$ select pothead_private.guest_waitlist(p_code,p_action,p_drop,p_email,p_consent); $$;
create function public.pothead_preview_waitlist(p_drop uuid) returns jsonb
language sql stable security invoker set search_path='' as $$ select pothead_private.preview_waitlist(p_drop); $$;
revoke all on function pothead_private.waitlist_capacity_full(uuid,timestamptz),pothead_private.guest_waitlist(text,text,uuid,text,boolean),public.pothead_guest_waitlist(text,text,uuid,text,boolean),pothead_private.preview_waitlist(uuid),public.pothead_preview_waitlist(uuid) from public,anon,authenticated,service_role;
grant execute on function pothead_private.guest_waitlist(text,text,uuid,text,boolean),public.pothead_guest_waitlist(text,text,uuid,text,boolean) to service_role;
grant execute on function pothead_private.preview_waitlist(uuid),public.pothead_preview_waitlist(uuid) to authenticated;
commit;
