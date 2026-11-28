// Must match the interval in private.purge_expired_archived_tournaments().
export const ARCHIVE_RETENTION_DAYS = 2;
export const ARCHIVE_RETENTION_MS = ARCHIVE_RETENTION_DAYS * 24 * 60 * 60 * 1000;

type Archivable = { archived_at: string | null };

export function getArchiveDeletionTime(archivedAt: string) {
  return Date.parse(archivedAt) + ARCHIVE_RETENTION_MS;
}

// Expired archives are hidden immediately even if the hourly purge job has
// not deleted them yet.
export function isArchiveExpired(tournament: Archivable, now = Date.now()) {
  return tournament.archived_at !== null && getArchiveDeletionTime(tournament.archived_at) <= now;
}

export function isVisibleTournament(tournament: Archivable, now = Date.now()) {
  return !isArchiveExpired(tournament, now);
}

export function formatArchiveRemaining(archivedAt: string, now = Date.now()) {
  const remainingMs = getArchiveDeletionTime(archivedAt) - now;
  if (remainingMs <= 0) return "o‘chirilmoqda";
  if (remainingMs < 3_600_000) return "1 soatdan kam qoldi";
  // Round up so a freshly archived tournament reads "2 kun", not "1 kun 23 soat".
  const totalHours = Math.ceil(remainingMs / 3_600_000);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days > 0) return hours > 0 ? `${days} kun ${hours} soat qoldi` : `${days} kun qoldi`;
  return `${totalHours} soat qoldi`;
}
