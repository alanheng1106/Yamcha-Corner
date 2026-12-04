-- 001_bi_core.sql — Person 4 (BI API) owned tables, views and RLS.
-- Idempotent: safe to re-run. Only creates objects I own; shared contract
-- tables (Person 1/3) are referenced but never modified.
-- All timestamps timestamptz UTC; bucketing in Asia/Kuala_Lumpur (MYT).

-- ============================================================
-- 1. TABLES I OWN
-- ============================================================

-- Auto supplier notifications (stockout-driven).
CREATE TABLE IF NOT EXISTS supplier_notifications (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    supplier_id   uuid NOT NULL REFERENCES suppliers(id),
    ingredient_id uuid NOT NULL REFERENCES ingredients(id),
    message       text NOT NULL,
    reason        text NOT NULL CHECK (reason IN ('stockout_threshold','manual')),
    status        text NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending','sent','failed')),
    created_at    timestamptz NOT NULL DEFAULT now(),
    sent_at       timestamptz
);

-- Candidate locations for the 2nd-branch advisor (Tier 3).
CREATE TABLE IF NOT EXISTS expansion_candidates (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name               text NOT NULL,
    lat                numeric(9,6) NOT NULL,
    lng                numeric(9,6) NOT NULL,
    population         integer,
    avg_income_level   text,
    est_monthly_rent   numeric(12,2),
    est_setup_cost     numeric(12,2),
    notes              text,
    data_source        text NOT NULL DEFAULT 'simulated'
                       CHECK (data_source IN ('real','simulated')),
    created_at         timestamptz NOT NULL DEFAULT now()
);

-- Competitors near a candidate location.
CREATE TABLE IF NOT EXISTS competitors (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    candidate_id        uuid NOT NULL REFERENCES expansion_candidates(id) ON DELETE CASCADE,
    name                text NOT NULL,
    category            text NOT NULL,
    lat                 numeric(9,6) NOT NULL,
    lng                 numeric(9,6) NOT NULL,
    est_monthly_revenue numeric(12,2),
    data_source         text NOT NULL DEFAULT 'simulated'
                        CHECK (data_source IN ('real','simulated')),
    created_at          timestamptz NOT NULL DEFAULT now()
);

-- Forecast/payload cache; invalidated by activity-check per request.
CREATE TABLE IF NOT EXISTS forecast_cache (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kind         text NOT NULL,
    entity_id    uuid,
    generated_at timestamptz NOT NULL DEFAULT now(),
    payload      jsonb NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_forecast_cache_kind_entity
    ON forecast_cache (kind, entity_id, generated_at DESC);
CREATE INDEX IF NOT EXISTS idx_supplier_notifications_supplier
    ON supplier_notifications (supplier_id, ingredient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_expansion_candidates_name
    ON expansion_candidates (name);
CREATE INDEX IF NOT EXISTS idx_competitors_candidate
    ON competitors (candidate_id);

-- ============================================================
-- 2. VIEWS (MYT bucketing; grouped by data_source so responses can
--    surface real/simulated counts without re-joining transactions)
-- ============================================================

CREATE OR REPLACE VIEW daily_sales_by_product AS
SELECT
    st.id                                   AS transaction_id,
    (st.transaction_time AT TIME ZONE 'Asia/Kuala_Lumpur')::date AS day,
    st.branch_id                            AS branch_id,
    si.product_id                           AS product_id,
    SUM(si.quantity)                        AS quantity,
    SUM(si.quantity * si.unit_price)        AS revenue,
    SUM(si.quantity * si.unit_cost)         AS cogs,
    st.data_source                          AS data_source
FROM sales_transactions st
JOIN sales_items si ON si.transaction_id = st.id
GROUP BY st.id, day, st.branch_id, si.product_id, st.data_source;

CREATE OR REPLACE VIEW hourly_sales_by_product AS
SELECT
    st.id                                    AS transaction_id,
    (st.transaction_time AT TIME ZONE 'Asia/Kuala_Lumpur')::date AS day,
    EXTRACT(hour FROM st.transaction_time AT TIME ZONE 'Asia/Kuala_Lumpur')::int AS hour,
    st.branch_id                             AS branch_id,
    si.product_id                            AS product_id,
    SUM(si.quantity)                         AS quantity,
    SUM(si.quantity * si.unit_price)         AS revenue,
    st.data_source                           AS data_source
FROM sales_transactions st
JOIN sales_items si ON si.transaction_id = st.id
GROUP BY st.id, day, hour, st.branch_id, si.product_id, st.data_source;

-- ============================================================
-- 3. RLS — TODO(Person 1): adjust role targets before production.
--    Currently permissive so the demo works behind the tunnel.
-- ============================================================

ALTER TABLE supplier_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE expansion_candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE competitors ENABLE ROW LEVEL SECURITY;
ALTER TABLE forecast_cache ENABLE ROW LEVEL SECURITY;

-- TODO(Person 1): replace 'authenticated'-style target with the actual
-- Supabase role/policy scheme used across the project.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies
                   WHERE tablename = 'supplier_notifications'
                     AND policyname = 'bi_supplier_notifications_authenticated') THEN
        EXECUTE 'CREATE POLICY bi_supplier_notifications_authenticated
                 ON supplier_notifications FOR ALL
                 TO authenticated USING (true) WITH CHECK (true)';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies
                   WHERE tablename = 'expansion_candidates'
                     AND policyname = 'bi_expansion_candidates_authenticated') THEN
        EXECUTE 'CREATE POLICY bi_expansion_candidates_authenticated
                 ON expansion_candidates FOR ALL
                 TO authenticated USING (true) WITH CHECK (true)';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies
                   WHERE tablename = 'competitors'
                     AND policyname = 'bi_competitors_authenticated') THEN
        EXECUTE 'CREATE POLICY bi_competitors_authenticated
                 ON competitors FOR ALL
                 TO authenticated USING (true) WITH CHECK (true)';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies
                   WHERE tablename = 'forecast_cache'
                     AND policyname = 'bi_forecast_cache_authenticated') THEN
        EXECUTE 'CREATE POLICY bi_forecast_cache_authenticated
                 ON forecast_cache FOR ALL
                 TO authenticated USING (true) WITH CHECK (true)';
    END IF;
END $$;
