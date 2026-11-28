import type { SupabaseClient } from "@supabase/supabase-js";
// Relative .ts imports keep this module runnable under `node --test`.
import { formatInviteCode } from "./invite-code.ts";
import type { Database, InviteKind } from "./supabase/types.ts";

// The personal code of the seat a code-only (anonymous) session holds.
export type SeatCode = { code: string; kind: InviteKind };

// A code-only session cannot be signed into again, so its seats are handed
// back first: a viewer seat stops counting against the plan, and a captain or
// staff seat waits for its personal code on the next device.
export async function signOutAndReleaseSeats(supabase: SupabaseClient<Database>, isAnonymous: boolean) {
  if (isAnonymous) {
    try {
      await supabase.rpc("release_my_invite_seats");
    } catch {
      // Signing out still matters more than freeing the seat.
    }
  }
  await supabase.auth.signOut();
}

// Confirmation before a code-only session signs out, as t() arguments.
export function getCodeSignOutWarning(seat: SeatCode | null | undefined): [string, ...string[]] {
  // Viewer seats are deleted on sign-out; viewers come back with the organizer's viewer code.
  if (seat && seat.kind !== "viewer") {
    return ["Qayta kirish uchun shaxsiy kodingiz kerak bo‘ladi: {0}. Chiqasizmi?", formatInviteCode(seat.code)];
  }
  return ["Chiqsangiz, o‘rningiz bo‘shatiladi. Qayta kirish uchun tashkilotchi bergan kod kerak bo‘ladi. Chiqasizmi?"];
}
