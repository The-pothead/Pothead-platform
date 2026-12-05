-- PH-013 candidate. Apply after 001 in an isolated database only.
begin;
-- The only elevated function returns a boolean for the caller's own verified
-- JWT identity and active session. It accepts no caller-supplied identifiers.
create function pothead_private.owner_session()
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (auth.jwt()->>'role' = 'authenticated')
    and (auth.jwt()->>'is_anonymous' = 'false')
    and exists (
      select 1 from pothead_private.owner_account o
      join auth.sessions s on s.user_id = o.user_id
      where o.user_id = auth.uid()
        and s.id::text = auth.jwt()->>'session_id'
        and (s.not_after is null or s.not_after > now())
    ), false
  );
$$;
revoke all on function pothead_private.owner_session() from public, anon, authenticated, service_role;
grant usage on schema pothead_private to authenticated;
grant execute on function pothead_private.owner_session() to authenticated;
-- The exposed RPC is SECURITY INVOKER; never return owner identifiers or data.
create function public.pothead_owner_session()
returns boolean language sql stable security invoker set search_path = ''
as $$ select pothead_private.owner_session(); $$;
revoke all on function public.pothead_owner_session() from public, anon, authenticated, service_role;
grant execute on function public.pothead_owner_session() to authenticated;
commit;
