-- Raise the per-file cap on our two buckets so 1080p short-form
-- clips (which run 30-90 MB at CRF 22) and larger user uploads
-- can actually land. The project-wide global cap in the Storage
-- dashboard may still clamp these lower; set it to at least 500 MB
-- there too.

update storage.buckets
set file_size_limit = 524288000       -- 500 MB
where id = 'clips';

update storage.buckets
set file_size_limit = 5368709120      -- 5 GB (matches upload form cap)
where id = 'uploads';
