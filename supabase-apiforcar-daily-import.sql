-- Run this once in Supabase SQL Editor before deploying the code patch.
-- APIforCar free plan: reserve at most 100 requests per UTC day.
CREATE OR REPLACE FUNCTION public.reserve_apiforcar_request(p_usage_date date)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_count integer;
BEGIN
  INSERT INTO public.apiforcar_daily_usage (usage_date, request_count, updated_at)
  VALUES (p_usage_date, 1, now())
  ON CONFLICT (usage_date) DO UPDATE
    SET request_count = public.apiforcar_daily_usage.request_count + 1,
        updated_at = now()
    WHERE public.apiforcar_daily_usage.request_count < 100
  RETURNING request_count INTO v_count;

  RETURN COALESCE(v_count, 0);
END;
$$;

-- One daily import run per UTC date. The primary key prevents double-clicks
-- and repeated requests from starting a second import on the same day.
CREATE TABLE IF NOT EXISTS public.apiforcar_daily_runs (
  usage_date date PRIMARY KEY,
  status text NOT NULL DEFAULT 'running',
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  imported_count integer NOT NULL DEFAULT 0,
  skipped_count integer NOT NULL DEFAULT 0,
  api_requests_used integer NOT NULL DEFAULT 0,
  error_summary text
);

ALTER TABLE public.apiforcar_daily_runs ENABLE ROW LEVEL SECURITY;
