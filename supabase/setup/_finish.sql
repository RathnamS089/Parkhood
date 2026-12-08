

-- ============================================================
-- Finish: give existing sign-in accounts a profile and the driver role
-- (the signup trigger only fires for new accounts), then reload the API.
-- ============================================================
insert into public.profiles (id, email, full_name, avatar_url)
select u.id, u.email,
       nullif(left(coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', ''), 120), ''),
       u.raw_user_meta_data ->> 'avatar_url'
  from auth.users u
on conflict (id) do nothing;
insert into public.user_roles (user_id, role)
select id, 'driver' from auth.users
on conflict do nothing;

notify pgrst, 'reload schema';
