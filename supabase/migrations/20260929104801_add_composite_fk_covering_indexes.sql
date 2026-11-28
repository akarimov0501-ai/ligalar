create index if not exists matches_home_team_fkey_idx
  on public.matches (organization_id, tournament_id, home_team_id);

create index if not exists matches_away_team_fkey_idx
  on public.matches (organization_id, tournament_id, away_team_id);

create index if not exists match_events_team_fkey_idx
  on public.match_events (organization_id, team_id);

create index if not exists tournaments_created_by_fkey_idx
  on public.tournaments (organization_id, created_by);
