create index if not exists bracket_nodes_home_team_lookup_idx
  on public.bracket_nodes (organization_id, tournament_id, home_team_id)
  where home_team_id is not null;

create index if not exists bracket_nodes_away_team_lookup_idx
  on public.bracket_nodes (organization_id, tournament_id, away_team_id)
  where away_team_id is not null;

create index if not exists matches_bracket_node_lookup_idx
  on public.matches (organization_id, tournament_id, bracket_node_id)
  where bracket_node_id is not null;

create index if not exists matches_winner_team_lookup_idx
  on public.matches (organization_id, tournament_id, winner_team_id)
  where winner_team_id is not null;
