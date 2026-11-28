-- Team limits per plan: the cheapest plan keeps 8 teams, the rest scale from 12 to 32.
-- Staff seats stay at 7 extra invites on every plan.

update public.pricing_plans as plan
set team_limit = limits.team_limit
from (values
  ('amateur_7d', 8),
  ('amateur_15d', 12),
  ('amateur_20d', 16),
  ('amateur_30d', 20),
  ('stadium_10', 24),
  ('stadium_20', 32)
) as limits (code, team_limit)
where plan.code = limits.code;

-- Subscriptions copy the limits at activation; bring running ones up to their plan.
update public.subscriptions as subscription
set team_limit = plan.team_limit
from public.pricing_plans as plan
where plan.code = subscription.plan_code
  and subscription.expires_at > now()
  and subscription.team_limit < plan.team_limit;
