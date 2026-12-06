-- PH-015 / PH-021 initial drop management. Preview gate only.
begin;
alter table pothead_private.drops add column creation_fingerprint text check(creation_fingerprint ~ '^[a-f0-9]{64}$');
create function pothead_private.chicago_time(p_text text) returns timestamptz
language plpgsql stable security invoker set search_path='' as $$
declare l timestamp; t timestamptz;
begin
 if p_text is null or p_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$' then raise exception 'PH_INVALID_SCHEDULE'; end if;
 begin l:=p_text::timestamp; exception when others then raise exception 'PH_INVALID_SCHEDULE'; end;
 t:=l at time zone 'America/Chicago';
 if t at time zone 'America/Chicago' <> l or (t-interval '1 hour') at time zone 'America/Chicago'=l or (t+interval '1 hour') at time zone 'America/Chicago'=l then raise exception 'PH_INVALID_SCHEDULE'; end if;
 return t;
end $$;
create function pothead_private.preview_create_drop(p_key uuid,p_template uuid,p_label text,p_capacity integer,p_interval integer,p_slot_capacity integer,p_open text,p_close text,p_start text,p_end text)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare d pothead_private.drops%rowtype; source pothead_private.drops%rowtype; f text; a timestamptz; b timestamptz; c timestamptz; e timestamptz; step interval; n integer;
begin
 perform pothead_private.preview_require_owner();
 if p_key is null or p_template is null or p_label is null or length(trim(p_label)) not between 1 and 100 or p_capacity is null or p_capacity not between 1 and 500 or p_interval is null or p_interval not between 5 and 120 or p_slot_capacity is null or p_slot_capacity not between 1 and p_capacity then raise exception 'PH_INVALID_DROP'; end if;
 f:=encode(sha256(convert_to(jsonb_build_array(p_template,trim(p_label),p_capacity,p_interval,p_slot_capacity,p_open,p_close,p_start,p_end)::text,'UTF8')),'hex');
 perform pg_advisory_xact_lock(hashtextextended('pothead-drop:'||p_key::text,0));
 select * into d from pothead_private.drops where id=p_key;
 if found then
  if d.creation_fingerprint is distinct from f then raise exception 'PH_IDEMPOTENCY_CONFLICT'; end if;
  return jsonb_build_object('id',d.id,'status',d.status);
 end if;
 a:=pothead_private.chicago_time(p_open); b:=pothead_private.chicago_time(p_close);
 c:=pothead_private.chicago_time(p_start); e:=pothead_private.chicago_time(p_end);
 step:=make_interval(mins=>p_interval);
 if not (a<b and b<=c and c<e and b>clock_timestamp() and e-c<=interval '24 hours' and c<clock_timestamp()+interval '365 days') or mod(extract(epoch from e-c),p_interval*60)<>0 then raise exception 'PH_INVALID_SCHEDULE'; end if;
 n:=extract(epoch from e-c)/(p_interval*60);
 if n<1 or n>96 or n*p_slot_capacity<p_capacity then raise exception 'PH_SLOT_CAPACITY'; end if;
 select * into source from pothead_private.drops where id=p_template for update;
 if not found or not exists(select 1 from pothead_private.locations where id=source.location_id and active) or not exists(select 1 from pothead_private.drop_items where drop_id=p_template) then raise exception 'PH_INVALID_TEMPLATE'; end if;
 perform pothead_private.preview_require_owner();
 insert into pothead_private.drops(id,location_id,label,capacity_potatoes,pickup_interval_minutes,sales_open_at,sales_close_at,pickup_start_at,pickup_end_at,creation_fingerprint)
 values(p_key,source.location_id,'DEMO — '||trim(p_label),p_capacity,p_interval,a,b,c,e,f);
 insert into pothead_private.pickup_slots(drop_id,starts_at,ends_at,capacity_potatoes)
 select p_key,g,g+step,p_slot_capacity from generate_series(c,e-step,step) g;
 insert into pothead_private.drop_items(drop_id,menu_item_id,recipe_version_id,price_cents,capacity_potatoes)
 select p_key,menu_item_id,recipe_version_id,price_cents,least(p_capacity,case when capacity_potatoes=source.capacity_potatoes then p_capacity else capacity_potatoes end) from pothead_private.drop_items where drop_id=p_template;
 return jsonb_build_object('id',p_key,'status','draft');
end $$;
create function pothead_private.preview_drop_status(p_drop uuid,p_target text) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare d pothead_private.drops%rowtype;
begin
 perform pothead_private.preview_require_owner();
 select * into d from pothead_private.drops where id=p_drop for update;
 if not found then raise exception 'PH_INVALID_DROP'; end if;
 perform pothead_private.preview_require_owner();
 if p_target is null or p_target not in ('published','closed') then raise exception 'PH_INVALID_DROP_TRANSITION'; end if;
 if d.status=p_target then return jsonb_build_object('id',d.id,'status',d.status); end if;
 if d.status='draft' and p_target='published' then
  if d.sales_close_at<=clock_timestamp() or not exists(select 1 from pothead_private.locations where id=d.location_id and active) or not exists(select 1 from pothead_private.drop_items where drop_id=d.id)
  or exists(select 1 from pothead_private.drop_items di join pothead_private.menu_items m on m.id=di.menu_item_id join pothead_private.recipe_versions r on r.id=di.recipe_version_id where di.drop_id=d.id and (not m.active or r.status<>'published' or not exists(select 1 from pothead_private.recipe_components where recipe_version_id=r.id) or exists(select 1 from pothead_private.recipe_components rc join pothead_private.inventory_items i on i.id=rc.inventory_item_id where rc.recipe_version_id=r.id and not i.active))) then raise exception 'PH_INVALID_TEMPLATE'; end if;
 elsif d.status='published' and p_target='closed' then null;
 else raise exception 'PH_INVALID_DROP_TRANSITION';
 end if;
 update pothead_private.drops set status=p_target where id=d.id;
 return jsonb_build_object('id',d.id,'status',p_target);
end $$;
create function public.pothead_preview_create_drop(p_key uuid,p_template uuid,p_label text,p_capacity integer,p_interval integer,p_slot_capacity integer,p_open text,p_close text,p_start text,p_end text)
returns jsonb language sql volatile security invoker set search_path='' as $$ select pothead_private.preview_create_drop(p_key,p_template,p_label,p_capacity,p_interval,p_slot_capacity,p_open,p_close,p_start,p_end); $$;
create function public.pothead_preview_drop_status(p_drop uuid,p_target text) returns jsonb language sql volatile security invoker set search_path='' as $$ select pothead_private.preview_drop_status(p_drop,p_target); $$;
revoke all on function pothead_private.chicago_time(text),pothead_private.preview_create_drop(uuid,uuid,text,integer,integer,integer,text,text,text,text),pothead_private.preview_drop_status(uuid,text),public.pothead_preview_create_drop(uuid,uuid,text,integer,integer,integer,text,text,text,text),public.pothead_preview_drop_status(uuid,text) from public,anon,authenticated,service_role;
grant execute on function pothead_private.preview_create_drop(uuid,uuid,text,integer,integer,integer,text,text,text,text),pothead_private.preview_drop_status(uuid,text),public.pothead_preview_create_drop(uuid,uuid,text,integer,integer,integer,text,text,text,text),public.pothead_preview_drop_status(uuid,text) to authenticated;
commit;
