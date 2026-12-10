-- PH-053D1: revisioned, presentation-only brand content. No commerce writes.
begin;
create table pothead_private.brand_content_revisions(
 kind text not null check(kind in ('profile','promotion')),
 key text not null check(key ~ '^[a-z0-9][a-z0-9_-]{0,79}$'),
 revision integer not null check(revision>0),
 request_id uuid not null unique,
 status text not null check(status in ('draft','published','archived')),
 payload jsonb not null check(jsonb_typeof(payload)='object' and octet_length(payload::text)<=6000),
 starts_at timestamptz,
 ends_at timestamptz,
 drop_id uuid references pothead_private.drops(id),
 display_order integer not null default 0 check(display_order between 0 and 1000),
 saved_by uuid not null,
 saved_at timestamptz not null default clock_timestamp(),
 primary key(kind,key,revision),
 check(starts_at is null or isfinite(starts_at)),
 check(ends_at is null or isfinite(ends_at)),
 check(starts_at is null or ends_at is null or ends_at>starts_at)
);
alter table pothead_private.brand_content_revisions enable row level security;
revoke all on pothead_private.brand_content_revisions from public,anon,authenticated,service_role;
create index brand_content_drop_idx on pothead_private.brand_content_revisions(drop_id) where drop_id is not null;
create function pothead_private.brand_content_read() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform pothead_private.preview_require_owner();
 return jsonb_build_object('previewOnly',true,'records',
 (select coalesce(jsonb_agg(to_jsonb(r)-'saved_by'-'request_id' order by r.kind,r.display_order,r.key),'[]'::jsonb)
 from (select distinct on(kind,key) * from pothead_private.brand_content_revisions order by kind,key,revision desc) r));
end $$;
create function pothead_private.brand_content_save(p_request uuid,p_kind text,p_key text,p_expected integer,p_status text,p_payload jsonb,p_starts timestamptz,p_ends timestamptz,p_drop uuid,p_order integer) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare old pothead_private.brand_content_revisions%rowtype; saved pothead_private.brand_content_revisions%rowtype; rev integer;
begin
 perform pothead_private.preview_require_owner();
 if p_request is null or p_kind is null or p_kind not in ('profile','promotion') or p_key is null or p_key !~ '^[a-z0-9][a-z0-9_-]{0,79}$' or p_expected is null or p_expected not between 0 and 2147483646 or p_status is null or p_status not in ('draft','published','archived') or p_order is null or p_order not between 0 and 1000 or jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text)>6000 or (p_starts is not null and not isfinite(p_starts)) or (p_ends is not null and not isfinite(p_ends)) or (p_starts is not null and p_ends is not null and p_ends<=p_starts) then raise exception 'PH_INVALID_BRAND_CONTENT';end if;
 if p_kind='profile' then
  if p_key not in ('bud','dr-mash','spudnik','buck-russet','betty-baker','sunny-sprout','grumpy-gus') or p_starts is not null or p_ends is not null or p_drop is not null or p_order<>0 or p_payload-array['name','phrase','personality','story']<>'{}'::jsonb
    or not pothead_private.menu_v2_text(p_payload->'name',1,80) or not pothead_private.menu_v2_text(p_payload->'phrase',1,160) or not pothead_private.menu_v2_text(p_payload->'personality',1,240) or not pothead_private.menu_v2_text(p_payload->'story',1,480) then raise exception 'PH_INVALID_BRAND_CONTENT';end if;
 else
  if p_payload-array['title','body','character','placement']<>'{}'::jsonb or not pothead_private.menu_v2_text(p_payload->'title',1,100) or not pothead_private.menu_v2_text(p_payload->'body',1,480)
   or coalesce(p_payload->>'character','') not in ('bud','dr-mash','spudnik','buck-russet','betty-baker','sunny-sprout','grumpy-gus')
   or coalesce(p_payload->>'placement','') not in ('homepage','secret_stash','appreciation','drop_announcement','dessert')
   or (p_drop is not null and not exists(select 1 from pothead_private.drops where id=p_drop)) then raise exception 'PH_INVALID_BRAND_CONTENT';end if;
  if (p_payload->>'placement'='secret_stash' and p_payload->>'character'<>'spudnik') or (p_payload->>'placement'='appreciation' and p_payload->>'character'<>'sunny-sprout') or (p_payload->>'placement'='drop_announcement' and p_payload->>'character' not in ('bud','buck-russet')) or (p_payload->>'placement'='dessert' and p_payload->>'character'<>'betty-baker') then raise exception 'PH_INVALID_BRAND_CONTENT';end if;
 end if;
 perform pg_advisory_xact_lock(505080);
 select * into old from pothead_private.brand_content_revisions where request_id=p_request;
 if found then
  if old.kind<>p_kind or old.key<>p_key or old.revision<>p_expected+1 or old.status<>p_status or old.payload is distinct from p_payload or old.starts_at is distinct from p_starts or old.ends_at is distinct from p_ends or old.drop_id is distinct from p_drop or old.display_order<>p_order then raise exception 'PH_IDEMPOTENCY_CONFLICT';end if;
  return to_jsonb(old)-'saved_by'-'request_id';
 end if;
 select coalesce(max(revision),0) into rev from pothead_private.brand_content_revisions where kind=p_kind and key=p_key;
 if rev<>p_expected then raise exception 'PH_BRAND_CONTENT_CONFLICT';end if;
 if rev=0 and p_kind='promotion' and (select count(distinct key) from pothead_private.brand_content_revisions where kind='promotion')>=100 then raise exception 'PH_BRAND_CONTENT_LIMIT';end if;
 insert into pothead_private.brand_content_revisions(kind,key,revision,request_id,status,payload,starts_at,ends_at,drop_id,display_order,saved_by)
 values(p_kind,p_key,rev+1,p_request,p_status,p_payload,p_starts,p_ends,p_drop,p_order,auth.uid()) returning * into saved;
 return to_jsonb(saved)-'saved_by'-'request_id';
end $$;
-- Latest explicit publication/archive wins. Draft revisions do not hide a published revision.
-- No draft drop identifiers, internal IDs, owner identities, or arbitrary external URLs are projected.
create function pothead_private.brand_content_public() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_PREVIEW_DISABLED';end if;
 return jsonb_build_object('previewOnly',true,'records',
 (select coalesce(jsonb_agg(jsonb_build_object('kind',r.kind,'key',r.key,'revision',r.revision,'payload',r.payload,'displayOrder',r.display_order) order by r.kind,r.display_order,r.key),'[]'::jsonb)
 from (select distinct on(kind,key) * from pothead_private.brand_content_revisions where status in ('published','archived') order by kind,key,revision desc) r
 where r.status='published' and (r.starts_at is null or r.starts_at<=now()) and (r.ends_at is null or r.ends_at>now())));
end $$;
create function public.pothead_preview_brand_content() returns jsonb language sql stable security invoker set search_path='' as $$select pothead_private.brand_content_read();$$;
create function public.pothead_preview_save_brand_content(p_request uuid,p_kind text,p_key text,p_expected integer,p_status text,p_payload jsonb,p_starts timestamptz,p_ends timestamptz,p_drop uuid,p_order integer) returns jsonb language sql volatile security invoker set search_path='' as $$select pothead_private.brand_content_save(p_request,p_kind,p_key,p_expected,p_status,p_payload,p_starts,p_ends,p_drop,p_order);$$;
create function public.pothead_preview_brand_content_public() returns jsonb language sql stable security invoker set search_path='' as $$select pothead_private.brand_content_public();$$;
revoke all on function pothead_private.brand_content_read(),pothead_private.brand_content_save(uuid,text,text,integer,text,jsonb,timestamptz,timestamptz,uuid,integer),pothead_private.brand_content_public(),public.pothead_preview_brand_content(),public.pothead_preview_save_brand_content(uuid,text,text,integer,text,jsonb,timestamptz,timestamptz,uuid,integer),public.pothead_preview_brand_content_public() from public,anon,authenticated,service_role;
grant execute on function pothead_private.brand_content_read(),pothead_private.brand_content_save(uuid,text,text,integer,text,jsonb,timestamptz,timestamptz,uuid,integer),public.pothead_preview_brand_content(),public.pothead_preview_save_brand_content(uuid,text,text,integer,text,jsonb,timestamptz,timestamptz,uuid,integer) to authenticated;
grant execute on function pothead_private.brand_content_public(),public.pothead_preview_brand_content_public() to service_role;
commit;
