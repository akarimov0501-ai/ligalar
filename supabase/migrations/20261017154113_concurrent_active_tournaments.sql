-- A plan sells "N tournaments at once" (amateur_30d: 2), but this index allowed only one
-- active tournament per organization, so the second could only wait as a draft. The open
-- tournaments are already capped per plan by private.tournament_charges (amateur plans
-- count draft and active ones; stadium packages count every tournament created), so the
-- index goes and every open tournament of a plan can be active at the same time.
drop index if exists public.tournaments_one_active_per_organization_key;
