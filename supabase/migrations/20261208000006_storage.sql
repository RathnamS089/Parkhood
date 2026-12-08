-- Storage buckets. Paths are '<user_id>/<...>' so policies can check ownership.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('listing-photos', 'listing-photos', true, 8388608, array['image/jpeg', 'image/png', 'image/webp']),
  ('verification', 'verification', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  ('arrival-photos', 'arrival-photos', false, 8388608, array['image/jpeg', 'image/png', 'image/webp']),
  ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "own folder upload" on storage.objects for insert to authenticated
  with check (bucket_id in ('listing-photos', 'verification', 'arrival-photos', 'avatars')
              and (storage.foldername(name))[1] = auth.uid()::text);
create policy "own folder update" on storage.objects for update to authenticated
  using ((storage.foldername(name))[1] = auth.uid()::text);
create policy "own folder delete" on storage.objects for delete to authenticated
  using ((storage.foldername(name))[1] = auth.uid()::text);
create policy "public buckets read" on storage.objects for select
  using (bucket_id in ('listing-photos', 'avatars'));
create policy "private own read" on storage.objects for select to authenticated
  using (bucket_id in ('verification', 'arrival-photos')
         and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
