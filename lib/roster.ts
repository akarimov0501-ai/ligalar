import type { PlayerPosition } from "@/lib/supabase/types";

export const playerPositionLabels: Record<PlayerPosition, string> = {
  goalkeeper: "Darvozabon",
  defender: "Himoyachi",
  midfielder: "Yarim himoyachi",
  forward: "Hujumchi"
};

export const playerPositions = Object.keys(playerPositionLabels) as PlayerPosition[];

export type PlayerDraft = {
  fullName: string;
  shirtNumber: string;
  position: PlayerPosition | "";
};

export type ValidPlayer = {
  full_name: string;
  shirt_number: number | null;
  position: PlayerPosition | null;
};

export function validatePlayerDraft(draft: PlayerDraft): { ok: true; value: ValidPlayer } | { ok: false; error: string } {
  const fullName = draft.fullName.trim().replace(/\s+/g, " ");
  if (!fullName) return { ok: false, error: "Futbolchi ismini kiriting." };
  if (fullName.length > 160) return { ok: false, error: "Ism 160 belgidan oshmasligi kerak." };

  let shirtNumber: number | null = null;
  if (draft.shirtNumber.trim() !== "") {
    shirtNumber = Number(draft.shirtNumber);
    if (!Number.isInteger(shirtNumber) || shirtNumber < 1 || shirtNumber > 99) {
      return { ok: false, error: "Futbolka raqami 1 dan 99 gacha bo‘lishi kerak." };
    }
  }

  return { ok: true, value: { full_name: fullName, shirt_number: shirtNumber, position: draft.position || null } };
}

export function describeRosterError(error: { message?: string; code?: string } | null | undefined) {
  const message = error?.message ?? "";
  if (message.includes("roster_limit_reached")) return "Jamoa tarkibi limitga yetdi.";
  if (message.includes("roster_locked_tournament_completed")) return "Turnir yakunlangan, tarkibni o‘zgartirib bo‘lmaydi.";
  if (message.includes("roster_limit_below_existing_squad")) return "Limit mavjud tarkib sonidan past bo‘lishi mumkin emas.";
  if (error?.code === "23505" || message.includes("players_team_shirt_number_key")) return "Bu futbolka raqami jamoada band.";
  if (message.includes("captain_invite_not_found")) return "Taklif kodi topilmadi yoki eskirgan.";
  if (message.includes("captain_invite_already_claimed")) return "Bu taklif boshqa sardor tomonidan olingan.";
  if (message.includes("organization_member_cannot_be_captain")) return "Tashkilot a’zosi jamoa sardori bo‘la olmaydi. Boshqa hisob bilan kiring.";
  if (message.includes("captain_invite_reset_not_allowed")) return "Taklifni yangilash uchun admin huquqi kerak.";
  return "Amalni bajarib bo‘lmadi. Keyinroq qayta urinib ko‘ring.";
}
