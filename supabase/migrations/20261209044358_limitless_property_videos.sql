-- Explicitly public catalog videos can be served to customers by Maia.
-- No storage.objects write policy is granted; the application issues per-object
-- signed, non-overwriting uploads after checking catalog authorization.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('limitless-property-videos', 'limitless-property-videos', true, 16000000, array['video/mp4']::text[])
on conflict (id) do nothing;
