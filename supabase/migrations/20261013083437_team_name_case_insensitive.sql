-- "Chilonzor FC" and "chilonzor fc" could both be active in one tournament: the unique
-- keys on teams compare names exactly. Active teams of a tournament now need names and
-- short names that differ regardless of case and surrounding spaces. Archived teams keep
-- only the exact keys, so archiving a mistyped duplicate frees its name.

create unique index teams_active_name_ci_key
  on public.teams (organization_id, tournament_id, lower(btrim(name)))
  where is_active;

create unique index teams_active_short_name_ci_key
  on public.teams (organization_id, tournament_id, upper(btrim(short_name)))
  where is_active;
