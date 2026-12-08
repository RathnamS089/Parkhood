-- Grant the admin role to an existing user. Run in the Supabase SQL editor
-- (which runs as the postgres role). Admin can never be self-assigned from the app.
insert into public.user_roles (user_id, role)
select id, 'admin' from auth.users where email = 'REPLACE_WITH_ADMIN_EMAIL'
on conflict do nothing;

insert into public.audit_logs (action, entity_type, entity_id, details)
select 'role.grant_admin', 'user', id::text, jsonb_build_object('via', 'sql_editor')
from auth.users where email = 'REPLACE_WITH_ADMIN_EMAIL';
