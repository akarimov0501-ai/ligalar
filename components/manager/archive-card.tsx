"use client";

import Link from "next/link";
import { Archive, ArchiveRestore } from "lucide-react";
import { useI18n } from "@/components/locale-provider";
import type { Tournament } from "@/lib/supabase/types";
import { ARCHIVE_RETENTION_DAYS, formatArchiveRemaining } from "@/lib/tournament-archive";

export function ArchiveCard({ tournaments, canManage, isSaving, onRestore }: { tournaments: Tournament[]; canManage: boolean; isSaving: boolean; onRestore: (tournament: Tournament) => void }) {
  const { t, localize } = useI18n();
  return (
    <section className="data-card management-card archive-card" aria-labelledby="archive-title">
      <div className="data-card-header">
        <div className="data-card-title">
          <span className="data-card-icon"><Archive size={20} aria-hidden="true" /></span>
          <div>
            <h2 id="archive-title">{t("Arxiv")}</h2>
            <p>{t("Arxivlangan turnirlar")} · {t("Har biri arxivda {0} kun turadi va shu muddatda tiklash mumkin, keyin butunlay o‘chiriladi.", ARCHIVE_RETENTION_DAYS)}</p>
          </div>
        </div>
      </div>
      <ul className="archive-list">
        {tournaments.map((item) => (
          <li key={item.id}>
            <div>
              <strong>{item.name}</strong>
              <small suppressHydrationWarning>{item.season} • {localize(formatArchiveRemaining(item.archived_at!))}</small>
            </div>
            <div className="table-actions">
              <Link className="button button--secondary button--small" href={`/manage?tournament=${item.id}`}>{t("Ochish")}</Link>
              {canManage && <button className="button button--ghost button--small" type="button" onClick={() => onRestore(item)} disabled={isSaving}><ArchiveRestore size={15} aria-hidden="true" />{t(" Tiklash")}</button>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
