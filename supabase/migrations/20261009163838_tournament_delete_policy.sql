-- Tournaments are deleted only through public.delete_tournament (the organizer;
-- draft or active tournaments) and the archive purge job, both SECURITY DEFINER.
-- The old admin DELETE policy let any admin delete a tournament with all its
-- teams, matches and codes directly, including a staff admin on an invite seat
-- (whom delete_tournament refuses), and let the organizer delete a completed
-- tournament without the archive grace period.
drop policy if exists tournaments_delete_admin on public.tournaments;
revoke delete on table public.tournaments from anon, authenticated;
