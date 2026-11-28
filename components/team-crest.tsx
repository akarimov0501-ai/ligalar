"use client";

import { useI18n } from "@/components/locale-provider";
type TeamCrestProps = {
  name: string;
  shortName: string;
  crestUrl?: string | null;
  small?: boolean;
};

export function TeamCrest({ name, shortName, crestUrl, small }: TeamCrestProps) {
  const { t } = useI18n();
  const className = small ? "team-crest team-crest--small" : "team-crest";
  if (crestUrl) {
    return (
      <span className={`${className} team-crest--image`}>
        {/* Tashqi Supabase Storage URL — next/image sozlanmagan, oddiy img ishlatiladi */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={crestUrl} alt={t("{0} logotipi", name)} loading="lazy" />
      </span>
    );
  }
  return <span className={className}>{shortName}</span>;
}
