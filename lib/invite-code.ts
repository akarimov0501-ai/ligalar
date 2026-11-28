// Invite codes: 10 characters from an alphabet without 0/O and 1/I/L,
// shown to people as XXXXX-XXXXX. Mirrors private.new_invite_code().
const invitePattern = /^[A-HJKMNP-Z2-9]{10}$/;

export function normalizeInviteCode(value: string) {
  return value.toUpperCase().replace(/[^0-9A-Z]/g, "");
}

export function isValidInviteCode(value: string) {
  return invitePattern.test(normalizeInviteCode(value));
}

export function formatInviteCode(value: string) {
  const code = normalizeInviteCode(value);
  return code.length > 5 ? `${code.slice(0, 5)}-${code.slice(5)}` : code;
}

export function buildInviteLink(origin: string, code: string) {
  return `${origin}/join?code=${formatInviteCode(code)}`;
}

export function buildTelegramShareUrl(link: string, text: string) {
  return `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`;
}

// redeem_invite statuses → Uzbek messages (translated by the caller).
export const redeemErrorMessages: Record<string, string> = {
  not_found: "Taklif kodi topilmadi. Kodni tekshirib, qayta kiriting.",
  rate_limited: "Juda ko‘p noto‘g‘ri urinish. 15 daqiqadan keyin qayta urinib ko‘ring.",
  subscription_inactive: "Bu turnir tashkilotchisining obunasi tugagan. Tashkilotchiga murojaat qiling.",
  member_cannot_be_captain: "Tashkilot a’zosi jamoa sardori bo‘la olmaydi. Hisobdan chiqib, kodni qayta kiriting.",
  captain_cannot_be_member: "Jamoa sardori tashkilot a’zosi bo‘la olmaydi. Hisobdan chiqib, kodni qayta kiriting.",
  already_member: "Siz bu tashkilotga allaqachon a’zosiz.",
  registration_closed: "Turnir boshlangan: yangi jamoalar qabul qilinmaydi. Tashkilotchiga murojaat qiling.",
  team_limit_reached: "Turnirdagi jamoalar soni limitga yetgan. Tashkilotchiga murojaat qiling.",
  viewer_limit_reached: "Kuzatuvchilar soni limitga yetgan. Tashkilotchiga murojaat qiling.",
  tournament_archived: "Bu turnir arxivlangan: uning kodi endi ishlamaydi. Tashkilotchidan yangi turnir kodini so‘rang."
};

export function describeRedeemStatus(status: string) {
  return redeemErrorMessages[status] ?? "Kod bilan kirib bo‘lmadi. Keyinroq qayta urinib ko‘ring.";
}
