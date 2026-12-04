-- 000019 — قسم «السوشيال» في اوس: نظام الجدولة الرسمي (dec-20261203-05 + dec-20261205-01).
-- Consolidated: the Dec-3 social schema + the Dec-5 sheet-shape alignment + the member
-- access model, so a fresh project reaches the live shape in one migration.
-- Brands: safina | 3a-company (4 videos/day each, FB+IG). Rules: dec-20261203-01/-02/-03.

-- (1) Member access model: owner + member_auth_uids read (writes stay on the approved
--     dynamic-layer design: atomic RPCs with an in-body gate).
INSERT INTO pgos_settings (key, value, updated_at) VALUES ('member_auth_uids', '[]', now())
ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION pgos_can_read() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() = public.pgos_owner_uid()
      OR auth.uid()::text = ANY (
           SELECT jsonb_array_elements_text(
             COALESCE((SELECT value::jsonb FROM public.pgos_settings WHERE key = 'member_auth_uids'), '[]'::jsonb)
           )
         );
$$;

-- (2) Approved-videos stock registry (dedupe walls: same link or same normalized title per brand)
CREATE TABLE IF NOT EXISTS pgos_social_videos (
  id uuid PRIMARY KEY,
  brand text NOT NULL CHECK (brand IN ('safina', '3a-company')),
  series text NOT NULL,
  episode_no integer NOT NULL CHECK (episode_no > 0),
  title text NOT NULL,
  url text,
  cover_url text,
  cover_status text NOT NULL DEFAULT 'pending' CHECK (cover_status IN ('pending', 'ok', 'rejected')),
  status text NOT NULL DEFAULT 'approved' CHECK (status IN ('approved', 'scheduled', 'published')),
  source text,
  received_at timestamptz NOT NULL DEFAULT now(),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS pgos_social_videos_brand_url_key ON pgos_social_videos (brand, url) WHERE url IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS pgos_social_videos_brand_title_key ON pgos_social_videos (brand, lower(btrim(title)));
CREATE INDEX IF NOT EXISTS pgos_social_videos_queue_idx ON pgos_social_videos (brand, series, episode_no);
ALTER TABLE pgos_social_videos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS owner_read_pgos_social_videos ON pgos_social_videos;
DROP POLICY IF EXISTS member_read_pgos_social_videos ON pgos_social_videos;
CREATE POLICY member_read_pgos_social_videos ON pgos_social_videos FOR SELECT USING (public.pgos_can_read());
GRANT SELECT ON pgos_social_videos TO authenticated;

-- (3) Publishing schedule — shaped for Sanad's «جدول النشر» sheet import
--     (date/time/brand/series/episode/platform/caption/status; video link optional).
CREATE TABLE IF NOT EXISTS pgos_social_schedule (
  id uuid PRIMARY KEY,
  video_id uuid REFERENCES pgos_social_videos (id),
  brand text NOT NULL CHECK (brand IN ('safina', '3a-company')),
  platform text NOT NULL CHECK (platform IN ('facebook', 'instagram')),
  scheduled_date date NOT NULL,
  slot_no integer CHECK (slot_no BETWEEN 1 AND 8),
  slot_time time NOT NULL,
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'published', 'cancelled')),
  caption text,
  series text,
  episode_no integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (video_id, platform)
);
ALTER TABLE pgos_social_schedule ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS owner_read_pgos_social_schedule ON pgos_social_schedule;
DROP POLICY IF EXISTS member_read_pgos_social_schedule ON pgos_social_schedule;
CREATE POLICY member_read_pgos_social_schedule ON pgos_social_schedule FOR SELECT USING (public.pgos_can_read());
GRANT SELECT ON pgos_social_schedule TO authenticated;

-- (4) Actual publications log — UNIQUE(video, platform) makes republishing on the same
--     page impossible at the DB level (video link optional for sheet-imported rows).
CREATE TABLE IF NOT EXISTS pgos_social_publications (
  id uuid PRIMARY KEY,
  video_id uuid REFERENCES pgos_social_videos (id),
  brand text NOT NULL CHECK (brand IN ('safina', '3a-company')),
  platform text NOT NULL CHECK (platform IN ('facebook', 'instagram')),
  post_url text,
  series text,
  episode_no integer,
  caption text,
  published_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (video_id, platform)
);
ALTER TABLE pgos_social_publications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS owner_read_pgos_social_publications ON pgos_social_publications;
DROP POLICY IF EXISTS member_read_pgos_social_publications ON pgos_social_publications;
CREATE POLICY member_read_pgos_social_publications ON pgos_social_publications FOR SELECT USING (public.pgos_can_read());
GRANT SELECT ON pgos_social_publications TO authenticated;

-- (5) Stock counters + next-up queue views
CREATE OR REPLACE VIEW pgos_social_stock AS
SELECT brand,
       count(*) FILTER (WHERE status = 'approved') AS approved_n,
       count(*) FILTER (WHERE status = 'scheduled') AS scheduled_n,
       count(*) FILTER (WHERE status = 'published') AS published_n,
       count(*) FILTER (WHERE status IN ('approved', 'scheduled')) AS stock_n,
       round(count(*) FILTER (WHERE status IN ('approved', 'scheduled')) / 4.0, 1) AS days_cover,
       (count(*) FILTER (WHERE status IN ('approved', 'scheduled')) < 12) AS low_stock
FROM pgos_social_videos
GROUP BY brand;
GRANT SELECT ON pgos_social_stock TO authenticated;

CREATE OR REPLACE VIEW pgos_social_queue AS
SELECT id, brand, series, episode_no, title, url, cover_status, received_at
FROM pgos_social_videos
WHERE status = 'approved'
ORDER BY brand, series, episode_no, received_at;
GRANT SELECT ON pgos_social_queue TO authenticated;
