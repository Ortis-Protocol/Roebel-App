-- AI plans for the chat (Plus 5 €, Pro 15 €, Ultra 25 € per month), paid by Stripe subscription.
-- chat_entitlements stays the one place the quota reads; chat_subscriptions is the Stripe mirror.

ALTER TABLE public.chat_entitlements DROP CONSTRAINT IF EXISTS chat_entitlements_tier_check;
ALTER TABLE public.chat_entitlements
  ADD CONSTRAINT chat_entitlements_tier_check CHECK (tier IN ('free', 'plus', 'pro', 'ultra'));

CREATE TABLE IF NOT EXISTS public.chat_subscriptions (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet                      text NOT NULL CHECK (wallet ~ '^0x[a-f0-9]{40}$'),
  plan                        text NOT NULL CHECK (plan IN ('plus', 'pro', 'ultra')),
  amount_cents                int  NOT NULL CHECK (amount_cents > 0),
  status                      text NOT NULL DEFAULT 'pending'
                              CHECK (status IN ('pending', 'active', 'past_due', 'canceled', 'expired')),
  stripe_account_id           text,
  stripe_checkout_session_id  text,
  stripe_subscription_id      text,
  stripe_customer_id          text,
  current_period_end          timestamptz,
  cancel_at_period_end        boolean NOT NULL DEFAULT false,
  livemode                    boolean NOT NULL DEFAULT false,
  created_at                  timestamptz NOT NULL DEFAULT now(),
  updated_at                  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS chat_subscriptions_wallet_idx ON public.chat_subscriptions (wallet, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS chat_subscriptions_stripe_sub_idx
  ON public.chat_subscriptions (stripe_subscription_id) WHERE stripe_subscription_id IS NOT NULL;

ALTER TABLE public.chat_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.chat_subscriptions FROM anon, authenticated;
