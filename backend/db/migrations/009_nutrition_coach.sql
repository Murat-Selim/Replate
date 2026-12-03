-- Replate 2.0: AI nutrition coach, Replate Plus membership and private meal history.
-- Payments stay in x402_payments (base-transfer:* identifiers). Everything here is private, offchain app data.

CREATE TABLE IF NOT EXISTS nutrition_profiles (
  user_wallet TEXT PRIMARY KEY,
  goal TEXT NOT NULL DEFAULT 'balanced',
  dietary_preferences TEXT[] NOT NULL DEFAULT '{}',
  allergies TEXT[] NOT NULL DEFAULT '{}',
  notes TEXT NOT NULL DEFAULT '',
  store_coach_history BOOLEAN NOT NULL DEFAULT FALSE, -- conversations are stored only after opt-in
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT nutrition_profiles_wallet_format CHECK (user_wallet ~ '^0x[0-9a-f]{40}$')
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_wallet TEXT NOT NULL,
  plan TEXT NOT NULL DEFAULT 'plus' CHECK (plan IN ('plus')),
  payment_identifier TEXT NOT NULL UNIQUE,
  transaction_hash TEXT NOT NULL UNIQUE,
  amount NUMERIC(78,0) NOT NULL CHECK (amount > 0),
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  analysis_limit INTEGER NOT NULL CHECK (analysis_limit > 0),
  analyses_used INTEGER NOT NULL DEFAULT 0 CHECK (analyses_used >= 0),
  meal_plan_limit INTEGER NOT NULL CHECK (meal_plan_limit > 0),
  meal_plans_used INTEGER NOT NULL DEFAULT 0 CHECK (meal_plans_used >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT subscriptions_wallet_format CHECK (user_wallet ~ '^0x[0-9a-f]{40}$'),
  CONSTRAINT subscriptions_period CHECK (ends_at > starts_at),
  CONSTRAINT subscriptions_usage_within_limit CHECK (analyses_used <= analysis_limit AND meal_plans_used <= meal_plan_limit)
);

CREATE INDEX IF NOT EXISTS subscriptions_wallet_period ON subscriptions (user_wallet, ends_at DESC);

-- One row per analysis request. Holds the job state, so a retry never charges or counts twice.
CREATE TABLE IF NOT EXISTS meal_analyses (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_wallet TEXT NOT NULL,
  image_hash TEXT NOT NULL,
  access TEXT NOT NULL CHECK (access IN ('single', 'plus')),
  payment_identifier TEXT UNIQUE,
  subscription_id BIGINT REFERENCES subscriptions(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'deleted')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  claim TEXT,
  started_at TIMESTAMPTZ,
  user_note TEXT NOT NULL DEFAULT '',
  result JSONB,
  corrected BOOLEAN NOT NULL DEFAULT FALSE,
  saved_to_journey BOOLEAN NOT NULL DEFAULT FALSE,
  model_version TEXT NOT NULL DEFAULT 'meal-v1',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  CONSTRAINT meal_analyses_wallet_format CHECK (user_wallet ~ '^0x[0-9a-f]{40}$'),
  CONSTRAINT meal_analyses_image_hash_format CHECK (image_hash ~ '^0x[0-9a-f]{64}$'),
  CONSTRAINT meal_analyses_access_source CHECK (
    (access = 'single' AND payment_identifier IS NOT NULL) OR (access = 'plus' AND payment_identifier IS NULL)
  )
);

-- A Plus member analyzing the same photo twice in one membership period reuses the same job.
CREATE UNIQUE INDEX IF NOT EXISTS meal_analyses_plus_idempotency
  ON meal_analyses (subscription_id, image_hash) WHERE access = 'plus';
CREATE INDEX IF NOT EXISTS meal_analyses_wallet_created ON meal_analyses (user_wallet, created_at DESC);

CREATE TABLE IF NOT EXISTS coach_messages (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_wallet TEXT NOT NULL,
  meal_analysis_id BIGINT REFERENCES meal_analyses(id) ON DELETE SET NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT coach_messages_wallet_format CHECK (user_wallet ~ '^0x[0-9a-f]{40}$')
);

CREATE INDEX IF NOT EXISTS coach_messages_wallet_created ON coach_messages (user_wallet, created_at DESC);

-- Counts coach requests even when the conversation itself is not stored.
CREATE TABLE IF NOT EXISTS coach_usage (
  user_wallet TEXT NOT NULL,
  usage_date DATE NOT NULL,
  messages INTEGER NOT NULL DEFAULT 0 CHECK (messages >= 0),
  PRIMARY KEY (user_wallet, usage_date)
);

CREATE TABLE IF NOT EXISTS meal_plans (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_wallet TEXT NOT NULL,
  subscription_id BIGINT REFERENCES subscriptions(id) ON DELETE SET NULL,
  plan JSONB NOT NULL,
  model_version TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT meal_plans_wallet_format CHECK (user_wallet ~ '^0x[0-9a-f]{40}$')
);

CREATE INDEX IF NOT EXISTS meal_plans_wallet_created ON meal_plans (user_wallet, created_at DESC);
