import { describeAccessError } from "@/lib/subscription";

// Database triggers reject invalid competition changes with stable message codes.
const competitionErrorMessages: Array<[string, string]> = [
  ["completed_tournament_cannot_be_reopened", "Yakunlangan turnirni qayta ochib bo‘lmaydi."],
  ["active_tournament_cannot_return_to_draft", "Boshlangan turnirni “Tayyorlov” holatiga qaytarib bo‘lmaydi."],
  ["draft_tournament_cannot_be_completed", "“Tayyorlov” holatidagi turnirni to‘g‘ridan-to‘g‘ri yakunlab bo‘lmaydi. Avval uni boshlang."],
  ["tournament_has_unfinished_matches", "Turnirda hali yakunlanmagan o‘yinlar bor."],
  ["tournament_playoff_final_not_completed", "Pley-off finali yakunlanmaguncha turnirni yakunlab bo‘lmaydi."],
  ["tournament_dates_exclude_existing_matches", "Yangi sanalar mavjud o‘yinlarni qamrab olmaydi."],
  ["completed_tournament_is_locked", "Yakunlangan turnirni o‘zgartirib bo‘lmaydi."],
  ["teams_can_only_be_added_while_tournament_is_draft", "Turnir boshlanganidan keyin yangi jamoa qo‘shib bo‘lmaydi."],
  ["team_group_locked_after_scheduling", "O‘yinlari bor jamoaning guruhini o‘zgartirib bo‘lmaydi."],
  ["team_has_unfinished_matches", "Yakunlanmagan o‘yinlari bor jamoani arxivlab bo‘lmaydi."],
  ["match_outside_tournament_dates", "O‘yin vaqti turnir sanalari oralig‘ida bo‘lishi kerak."],
  ["match_requires_active_teams", "O‘yin uchun ikkala jamoa ham faol bo‘lishi kerak."],
  ["group_stage_match_requires_same_group", "Guruh o‘yinida jamoalar bitta guruhdan bo‘lishi kerak."],
  ["team_already_scheduled_in_round", "Jamoa bu turda allaqachon o‘ynaydi."],
  ["team_has_simultaneous_match", "Jamoaning shu vaqtda boshqa o‘yini bor."],
  ["bracket_match_requires_winner", "Pley-off o‘yini durang bilan yakunlanmaydi. G‘olib aniqlanishi kerak."],
  ["group_stage_not_finished", "Avval guruh bosqichidagi barcha o‘yinlarni yakunlang."],
  ["bracket_requires_2_4_8_or_16_entrants", "Pley-offga 2, 4, 8 yoki 16 ta jamoa chiqishi kerak."],
  ["bracket_too_many_byes", "Pley-offdagi o‘rinlarning yarmidan ko‘pida jamoa bo‘lishi kerak: kichikroq pley-offni tanlang."],
  ["bracket_pair_without_teams", "Har bir juftlikda kamida bitta jamoa bo‘lishi kerak."],
  ["group_stage_locked_by_playoff", "Pley-off tuzilgan: guruh natijalari qulflangan. Natijani tuzatish uchun avval pley-offni “Qayta tuzish” orqali bekor qiling."],
  ["bracket_entrants_must_be_distinct", "Har bir jamoa pley-offda faqat bir marta qatnasha oladi."],
  ["bracket_entrants_must_be_active_tournament_teams", "Pley-offga faqat shu turnirning faol jamoalari chiqa oladi."],
  ["downstream_bracket_match_already_started", "Keyingi bosqich o‘yini boshlangan, natijani o‘zgartirib bo‘lmaydi."],
  ["match_is_not_open_for_events", "Yakunlangan yoki bekor qilingan o‘yinga hodisa qo‘shib bo‘lmaydi."],
  ["match_event_not_found", "Hodisa topilmadi yoki allaqachon o‘chirilgan."],
  ["match_event_write_not_allowed", "Bu o‘yin protokolini o‘zgartirish huquqingiz yo‘q."],
  ["only_completed_tournament_can_be_archived", "Faqat yakunlangan turnirni arxivlash mumkin."],
  ["tournament_archive_expired", "Arxiv muddati tugagan, turnirni tiklab bo‘lmaydi."],
  ["tournament_archive_not_allowed", "Bu amalni faqat liga admini bajarishi mumkin."],
  ["tournament_delete_not_allowed", "Turnirni faqat liga tashkilotchisi o‘chira oladi."],
  ["completed_tournament_cannot_be_deleted", "Yakunlangan turnirni o‘chirib bo‘lmaydi. Uni arxivlang — 2 kundan keyin butunlay o‘chiriladi."],
  ["bracket_already_in_play", "Pley-off o‘yini boshlangan yoki yakunlangan, juftliklarni qayta tuzib bo‘lmaydi."],
  ["tournament_start_stage_locked", "O‘yin jadvali yoki pley-off tuzilgan turnirning boshlanish bosqichini o‘zgartirib bo‘lmaydi."],
  ["teams_crest_url_storage_check", "Logotip manzili noto‘g‘ri: logotipni qaytadan yuklang."],
  ["teams_active_name_ci_key", "Bu nomdagi jamoa turnirda allaqachon bor (katta-kichik harf farq qilmaydi)."],
  ["teams_organization_tournament_name_key", "Bu nomdagi jamoa turnirda allaqachon bor."],
  ["teams_active_short_name_ci_key", "Bu qisqartma turnirda band."],
  ["teams_organization_tournament_short_name_key", "Bu qisqartma turnirda band."],
  ["playoff_start_has_no_group_matches", "Turnir pley-offdan boshlanadi: guruh o‘yinlarini qo‘shib bo‘lmaydi."]
];

export function describeDatabaseError(error: { message?: string } | null | undefined, fallback: string) {
  const message = error?.message ?? "";
  return competitionErrorMessages.find(([code]) => message.includes(code))?.[1] ?? describeAccessError(message) ?? fallback;
}
