-- Replate Plus is removed: meal analysis is pay-per-meal, coach / meal plans / progress need only a sign-in.
-- Plus payments stay in x402_payments (resource_type = 'plus_subscription') as financial records.

DROP INDEX IF EXISTS meal_analyses_plus_idempotency;
ALTER TABLE meal_plans DROP COLUMN IF EXISTS subscription_id;
ALTER TABLE meal_analyses DROP COLUMN IF EXISTS subscription_id;
DROP TABLE IF EXISTS subscriptions;

-- Analyses made under Plus have no payment of their own; keep them in the user's history as single analyses.
ALTER TABLE meal_analyses DROP CONSTRAINT IF EXISTS meal_analyses_access_source;
ALTER TABLE meal_analyses DROP CONSTRAINT IF EXISTS meal_analyses_access_check;
UPDATE meal_analyses SET access = 'single' WHERE access = 'plus';
ALTER TABLE meal_analyses ADD CONSTRAINT meal_analyses_access_check CHECK (access = 'single');
