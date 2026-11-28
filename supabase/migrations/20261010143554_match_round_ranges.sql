-- Playoff matches carry their stage's reserved round number (90 round of 16,
-- 91 quarterfinal, 92 semifinal, 93 final) and group-stage rounds stay below
-- that range. The app labels and filters rounds by these numbers, so a playoff
-- match edited to another round (or a group match given round 92) showed up as
-- the wrong stage. The playoff round now always follows the bracket node.

create or replace function public.normalize_match_round()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  node_stage text;
begin
  if new.bracket_node_id is null then
    if new.round_number >= 90 then
      raise exception using
        errcode = '23514',
        constraint = 'matches_group_round_check',
        message = 'group_round_out_of_range';
    end if;
    return new;
  end if;

  select stage
    into node_stage
  from public.bracket_nodes
  where id = new.bracket_node_id;

  -- A missing node is reported by matches_integrity_guard.
  if found then
    new.round_number := case node_stage
      when 'round_of_16' then 90
      when 'quarterfinal' then 91
      when 'semifinal' then 92
      else 93
    end;
  end if;

  return new;
end;
$$;

revoke all privileges on function public.normalize_match_round() from public, anon, authenticated, service_role;

drop trigger if exists matches_normalize_round on public.matches;
create trigger matches_normalize_round
  before insert or update of round_number, bracket_node_id
  on public.matches
  for each row
  execute function public.normalize_match_round();
