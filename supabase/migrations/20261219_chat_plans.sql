-- Paid chat plans (5 / 15 / 25 EUR a month, Stripe subscription on the app's connected account).
-- chat_entitlements stays what every quota check reads; chat_subscriptions is what Stripe told us.

ALTER TABLE public.chat_entitlements DROP CONSTRAINT IF EXISTS chat_entitlements_tier_check;
ALTER TABLE public.chat_entitlements ADD CONSTRAINT chat_entitlements_tier_check
  CHECK (tier IN ('free', 'start', 'plus', 'ultra'));
-- Start of the paid month: the plan's monthly cost budget counts from here.
ALTER TABLE public.chat_entitlements ADD COLUMN IF NOT EXISTS period_start timestamptz;

CREATE TABLE IF NOT EXISTS public.chat_subscriptions (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet                      text NOT NULL,
  tier                        text NOT NULL CHECK (tier IN ('start', 'plus', 'ultra')),
  amount_cents                int NOT NULL CHECK (amount_cents > 0),
  status                      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'ended', 'expired')),
  stripe_account_id           text,
  stripe_checkout_session_id  text UNIQUE,
  stripe_subscription_id      text UNIQUE,
  livemode                    boolean,
  current_period_end          timestamptz,
  cancel_at_period_end        boolean NOT NULL DEFAULT false,
  synced_at                   timestamptz,
  created_at                  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_subscriptions_wallet_idx ON public.chat_subscriptions (wallet, created_at DESC);
-- One running plan per person.
CREATE UNIQUE INDEX IF NOT EXISTS chat_subscriptions_one_active ON public.chat_subscriptions (wallet) WHERE status = 'active';

ALTER TABLE public.chat_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.chat_subscriptions FROM anon, authenticated;

-- What a person's answers, images and media cost the platform since a date (personal-wiki runs excluded,
-- as in the daily token count).
CREATE OR REPLACE FUNCTION public.chat_cost_since(p_wallet text, p_since timestamptz)
RETURNS bigint LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT COALESCE(SUM(cost_micros), 0)::bigint FROM chat_runs
  WHERE owner_wallet = p_wallet AND created_at >= p_since AND billed_to = 'platform' AND route NOT LIKE 'persona:%';
$$;
REVOKE ALL ON FUNCTION public.chat_cost_since(text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chat_cost_since(text, timestamptz) TO service_role;
