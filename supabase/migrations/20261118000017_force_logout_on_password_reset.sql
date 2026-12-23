-- Migration 17:
-- Force-logout a user from all devices when an Admin resets their password.
-- 1. Tracks session_revoked_at on public.profiles so open browser tabs sign out immediately.
-- 2. Deletes all rows in auth.sessions for that user so refresh tokens cannot renew.

alter table public.profiles
  add column if not exists session_revoked_at timestamptz;

create or replace function public.revoke_user_sessions(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user_id is null then
    return;
  end if;

  update public.profiles
     set session_revoked_at = now()
   where id = p_user_id;

  -- Revoke all active Supabase Auth sessions & refresh tokens for this user
  delete from auth.sessions where user_id = p_user_id;
end $$;

revoke all on function public.revoke_user_sessions(uuid) from public, anon, authenticated;
grant execute on function public.revoke_user_sessions(uuid) to service_role;

notify pgrst, 'reload schema';
