import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";

export const TEAM_CREST_BUCKET = "team-crests";
export const TEAM_CREST_MAX_BYTES = 2 * 1024 * 1024;

const EXTENSION_BY_MIME: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp"
};

export function validateTeamCrestFile(file: File): string | null {
  if (!EXTENSION_BY_MIME[file.type]) {
    return "Faqat PNG, JPG yoki WebP rasm yuklash mumkin.";
  }
  if (file.size > TEAM_CREST_MAX_BYTES) {
    return "Rasm hajmi 2 MB dan oshmasligi kerak.";
  }
  return null;
}

export async function uploadTeamCrest(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  teamId: string,
  file: File
): Promise<string> {
  const validationError = validateTeamCrestFile(file);
  if (validationError) throw new Error(validationError);
  const extension = EXTENSION_BY_MIME[file.type];
  const path = `${organizationId}/${teamId}.${extension}`;
  const { error: uploadError } = await supabase.storage
    .from(TEAM_CREST_BUCKET)
    .upload(path, file, { upsert: true, contentType: file.type });
  if (uploadError) throw new Error("Logotipni yuklab bo‘lmadi. Ruxsatlarni tekshiring.");
  const { data } = supabase.storage.from(TEAM_CREST_BUCKET).getPublicUrl(path);
  // upsert bir xil yo'lga yozgani uchun CDN keshini yangilash maqsadida versiya qo'shiladi
  return `${data.publicUrl}?v=${Date.now()}`;
}

export async function removeTeamCrest(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  crestUrl: string | null
): Promise<void> {
  if (!crestUrl) return;
  const marker = `/${TEAM_CREST_BUCKET}/`;
  const start = crestUrl.indexOf(marker);
  if (start === -1) return;
  const path = crestUrl.slice(start + marker.length).split("?")[0];
  if (!path.startsWith(`${organizationId}/`)) return;
  const { error } = await supabase.storage.from(TEAM_CREST_BUCKET).remove([path]);
  if (error) throw new Error("Logotipni o‘chirib bo‘lmadi. Qayta urinib ko‘ring.");
}
