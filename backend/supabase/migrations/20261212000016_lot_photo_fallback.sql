-- Lot photos, round two: room for sharper pictures and a second source.
-- scripts/seed-public-lots.mjs now copies Mapillary photos at 2048 px, can
-- enlarge small ones with Real-ESRGAN (--upscale), and fills lots Mapillary
-- has no photo of with freely licensed Wikimedia Commons photos (source,
-- page_url, licence and licence_url in each photos entry, credited in the app).
-- Re-runnable.

-- 2048 px street photos can pass 2 MB; allow up to 5 MB, JPEG only as before.
update storage.buckets set file_size_limit = 5242880
where id = 'public-lot-photos' and coalesce(file_size_limit, 0) < 5242880;

-- Lots the first runs found no Mapillary photo for get looked at again, so the
-- next run can try Commons for them.
update public.public_lots set photo_checked_at = null
where photos = '[]'::jsonb and photo_checked_at is not null;
