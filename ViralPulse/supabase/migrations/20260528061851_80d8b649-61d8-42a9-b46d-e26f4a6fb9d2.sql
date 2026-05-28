ALTER TABLE public.videos
  ADD COLUMN IF NOT EXISTS comments_apify_run_id text,
  ADD COLUMN IF NOT EXISTS comments_analysis_status text,
  ADD COLUMN IF NOT EXISTS comments_analysis_error text;