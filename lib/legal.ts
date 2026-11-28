import type { Locale } from "./i18n/locale";
import { SITE_HOST } from "./seo.ts";

export const legalSlugs = ["oferta", "refund", "privacy"] as const;
export type LegalSlug = (typeof legalSlugs)[number];

// A paragraph, or a bulleted list.
export type LegalBlock = string | { list: string[] };
export type LegalSection = { title: string; body: LegalBlock[] };
export type LegalDocument = { title: string; description: string; sections: LegalSection[] };

// The date the current wording took effect (Asia/Tashkent).
export const legalUpdatedAt = "2026-10-17";

export type LegalRequisites = {
  name: string | null;
  taxId: string | null;
  phone: string | null;
  email: string | null;
};

function clean(value: string | undefined, maxLength = 120) {
  const text = value?.trim().replace(/\s+/g, " ") ?? "";
  return text && text.length <= maxLength ? text : null;
}

// The seller's details from LEGAL_SELLER_NAME, LEGAL_SELLER_TAX_ID,
// LEGAL_CONTACT_PHONE and LEGAL_CONTACT_EMAIL; they change without a code
// release and are never hard-coded.
export function readLegalRequisites(env: Record<string, string | undefined>): LegalRequisites {
  const email = clean(env.LEGAL_CONTACT_EMAIL);
  return {
    name: clean(env.LEGAL_SELLER_NAME),
    taxId: clean(env.LEGAL_SELLER_TAX_ID, 32),
    phone: clean(env.LEGAL_CONTACT_PHONE, 32),
    email: email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null
  };
}

export const legalPaths: Record<LegalSlug, string> = { oferta: "/oferta", refund: "/refund", privacy: "/privacy" };

// Short names for links between the documents (Uzbek source, translated by t()).
export const legalLinkLabels: Record<LegalSlug, string> = {
  oferta: "Ommaviy oferta",
  refund: "Qaytarish siyosati",
  privacy: "Maxfiylik siyosati"
};

const uz: Record<LegalSlug, LegalDocument> = {
  oferta: {
    title: "Ommaviy oferta",
    description: "Ligalar.uz platformasidan obuna asosida foydalanish bo‘yicha xizmat ko‘rsatish shartnomasi.",
    sections: [
      {
        title: "1. Umumiy qoidalar",
        body: [
          "Ushbu hujjat O‘zbekiston Respublikasi Fuqarolik kodeksiga muvofiq ommaviy oferta hisoblanadi. Unda Ligalar.uz platformasi egasi (keyingi o‘rinlarda — Ijrochi) platformadan obuna asosida foydalanish xizmatini ko‘rsatish shartlari belgilangan. Ijrochining rekvizitlari ushbu sahifaning oxirida keltirilgan.",
          "Obuna uchun to‘lovni amalga oshirgan har qanday shaxs (keyingi o‘rinlarda — Buyurtmachi) ushbu ofertani to‘liq va so‘zsiz qabul qilgan (akseptlagan) hisoblanadi. Akseptlangan oferta Ijrochi va Buyurtmachi o‘rtasida yozma shaklda tuzilgan shartnomaga tenglashtiriladi.",
          "Agar Buyurtmachi oferta shartlariga rozi bo‘lmasa, u to‘lovni amalga oshirmasligi kerak."
        ]
      },
      {
        title: "2. Atamalar",
        body: [
          {
            list: [
              `Platforma — ${SITE_HOST} manzilidagi havaskor futbol turnirlari va ligalarini boshqarish veb-xizmati.`,
              "Buyurtmachi (tashkilotchi) — Google hisobi orqali kirgan, liga yaratgan va obuna uchun to‘lov qilgan shaxs.",
              "Foydalanuvchilar — Buyurtmachi bergan kod orqali platformaga kiradigan sardorlar va kuzatuvchilar.",
              "Tarif — /pricing sahifasida e’lon qilingan obuna turi: uning narxi, muddati yoki turnirlar soni va limitlari.",
              "Obuna — tanlangan tarif bo‘yicha platformadan foydalanish huquqi.",
              "Buyurtma — /subscription sahifasida ochiladigan, LG- bilan boshlanadigan raqamga ega to‘lov so‘rovi."
            ]
          }
        ]
      },
      {
        title: "3. Shartnoma predmeti",
        body: [
          "Ijrochi Buyurtmachiga tanlangan tarif doirasida platformadan foydalanish huquqini beradi: turnir yaratish, jamoalar va o‘yinchilarni kiritish, o‘yinlar jadvali va natijalarini yuritish, guruh jadvali, pley-off va boshqa mavjud imkoniyatlar.",
          "Platforma «boricha» (as is) taqdim etiladi. Ijrochi platformani doimiy ravishda takomillashtirib boradi va uning imkoniyatlarini o‘zgartirishi mumkin. Bunda obuna davomida tarifning asosiy imkoniyatlari saqlanadi."
        ]
      },
      {
        title: "4. Narx va to‘lov tartibi",
        body: [
          "Tariflar narxi /pricing sahifasida O‘zbekiston so‘mida ko‘rsatilgan. To‘lov summasi buyurtma ochilgan paytda tanlangan tarif va promokod asosida belgilanadi va keyin o‘zgarmaydi.",
          "To‘lov /subscription sahifasida ko‘rsatilgan Ijrochi kartasiga pul o‘tkazish orqali amalga oshiriladi (Click, Payme yoki bank ilovasi orqali). Buyurtmachi o‘tkazma izohida buyurtma raqamini ko‘rsatadi, keyin “To‘ladim” tugmasini bosadi.",
          "Bank yoki to‘lov ilovasining komissiyasi Buyurtmachi zimmasida. Ijrochi kartasiga buyurtma summasi to‘liq tushishi kerak.",
          "Ijrochi pul tushganini tekshirib, obunani faollashtiradi. Bu odatda 24 soat ichida amalga oshiriladi. To‘lov topilmasa yoki summa mos kelmasa, buyurtma sababi ko‘rsatilgan holda rad etiladi.",
          "Promokodlar Ijrochi belgilagan shartlar va limitlar asosida qo‘llaniladi. Promokodni naqd pulga almashtirib bo‘lmaydi."
        ]
      },
      {
        title: "5. Obuna muddati va limitlar",
        body: [
          {
            list: [
              "Havaskor tariflari kun bilan sotiladi (7, 15, 20 kun yoki 1 oy). Muddat davomida tarifda ko‘rsatilgan sondagi turnirni bir vaqtda ochiq tutish mumkin. Turnir yakunlansa yoki o‘chirilsa, uning o‘rniga yangisini ochish mumkin.",
              "Stadion paketlari turnirlar soni bilan sotiladi: yaratilgan har bir turnir paketdan hisoblanadi.",
              "Jamoalar va qo‘shimcha kirish kodlari soni tarif limitlari bilan cheklangan.",
              "Yangi obuna to‘lansa, u joriy obuna tugaganidan keyin boshlanadi.",
              "Obuna tugaganidan keyin 2 kun davomida ma’lumotlarni faqat ko‘rish mumkin, so‘ng kirish yopiladi.",
              "Yakunlangan turnirlar arxivlanadi va arxivlangandan 2 kun o‘tgach o‘chiriladi. Kerakli ma’lumotlarni Buyurtmachi bu muddatda yuklab olishi kerak.",
              "Havaskor tarifini /pricing sahifasidagi shartlar asosida bir marta 2 kunga bepul uzaytirish mumkin."
            ]
          }
        ]
      },
      {
        title: "6. Taraflarning huquq va majburiyatlari",
        body: [
          "Ijrochi:",
          {
            list: [
              "to‘lov tasdiqlangach, obunani faollashtiradi;",
              "platformaning ishlashini ta’minlash uchun oqilona choralar ko‘radi va texnik nosozliklarni imkon qadar tez bartaraf etadi;",
              "Buyurtmachi ma’lumotlarini Maxfiylik siyosatiga muvofiq qayta ishlaydi;",
              "oferta shartlari buzilganda, qonunga zid kontent joylashtirilganda yoki platformaga zarar yetkazishga urinilganda kirishni to‘xtatib qo‘yishi mumkin."
            ]
          },
          "Buyurtmachi:",
          {
            list: [
              "to‘lovni o‘z vaqtida va to‘liq summada amalga oshiradi;",
              "kiritilgan ma’lumotlarning (jamoa nomlari, o‘yinchilar ismlari, logotiplar) to‘g‘riligi va qonuniyligi uchun javob beradi;",
              "o‘yinchilarning shaxsga doir ma’lumotlarini kiritishdan oldin ularning, voyaga yetmaganlar uchun esa ota-onasining roziligini oladi;",
              "kirish kodlarini faqat o‘z ligasi ishtirokchilariga beradi va Google hisobining xavfsizligini ta’minlaydi;",
              "platformadan qonunga zid maqsadlarda foydalanmaydi, uning ishiga aralashmaydi va uni avtomatlashtirilgan usulda ortiqcha yuklamaydi."
            ]
          }
        ]
      },
      {
        title: "7. Javobgarlik",
        body: [
          "Ijrochining ushbu shartnoma bo‘yicha javobgarligi Buyurtmachi joriy obuna davri uchun haqiqatda to‘lagan summa bilan cheklanadi.",
          "Ijrochi Buyurtmachi kiritgan ma’lumotlar uchun, shuningdek internet provayderlari, Google, xosting va boshqa uchinchi tomon xizmatlaridagi uzilishlar sababli yuzaga kelgan nosozliklar uchun javob bermaydi.",
          "Taraflar yengib bo‘lmas kuch (fors-major) holatlari tufayli majburiyatlarini bajarmaganlik uchun javobgar bo‘lmaydi."
        ]
      },
      {
        title: "8. Pulni qaytarish",
        body: [
          `Pulni qaytarish shartlari va tartibi Qaytarish siyosatida (${SITE_HOST}/refund) belgilangan va ushbu ofertaning ajralmas qismi hisoblanadi.`
        ]
      },
      {
        title: "9. Ofertani o‘zgartirish va shartnomani bekor qilish",
        body: [
          "Ijrochi oferta shartlarini o‘zgartirishi mumkin. Yangi tahrir ushbu sahifada e’lon qilingan kundan kuchga kiradi va undan keyingi to‘lovlarga qo‘llaniladi. To‘langan obuna davri uchun to‘lov paytidagi shartlar amal qiladi.",
          "Buyurtmachi platformadan foydalanishni istalgan vaqtda to‘xtatishi mumkin. Bunda pul faqat Qaytarish siyosatida ko‘rsatilgan hollarda qaytariladi.",
          "Shartnoma obuna muddati tugaguncha amal qiladi."
        ]
      },
      {
        title: "10. Nizolarni hal qilish",
        body: [
          "Nizolar avvalo muzokaralar orqali hal qilinadi. Buyurtmachi murojaatini quyidagi aloqa ma’lumotlari orqali yuboradi, Ijrochi unga 10 ish kuni ichida javob beradi.",
          "Kelishuvga erishilmasa, nizo O‘zbekiston Respublikasi qonunchiligiga muvofiq sudda ko‘rib chiqiladi."
        ]
      }
    ]
  },
  refund: {
    title: "Qaytarish siyosati",
    description: "Ligalar.uz obunasi uchun to‘langan pulni qaytarish shartlari va tartibi.",
    sections: [
      {
        title: "1. Umumiy qoidalar",
        body: [
          "Ushbu siyosat Ommaviy ofertaning ajralmas qismi bo‘lib, Ligalar.uz obunasi uchun to‘langan pul qaysi hollarda va qanday tartibda qaytarilishini belgilaydi.",
          "Qaytariladigan summa Buyurtmachi haqiqatda to‘lagan summadan (promokod chegirmasi ayirilgandan keyin) oshmaydi."
        ]
      },
      {
        title: "2. Pul to‘liq qaytariladigan hollar",
        body: [
          {
            list: [
              "Pul o‘tkazilgan, lekin buyurtma tasdiqlanmagan yoki rad etilgan bo‘lsa.",
              "Buyurtma summasidan ortiqcha yoki bir buyurtma uchun ikki marta pul o‘tkazilgan bo‘lsa — ortiqcha qismi qaytariladi.",
              "To‘langan obuna hali boshlanmagan bo‘lsa (joriy obunadan keyin navbatda turgan bo‘lsa).",
              "Obuna faollashtirilganidan keyin 24 soat o‘tmagan va bu obuna davrida birorta ham turnir yaratilmagan bo‘lsa."
            ]
          }
        ]
      },
      {
        title: "3. Pul qaytarilmaydigan hollar",
        body: [
          {
            list: [
              "Obuna faollashtirilganidan keyin 24 soatdan ko‘p vaqt o‘tgan yoki obuna davrida turnir yaratilgan bo‘lsa.",
              "Stadion paketidan kamida bitta turnir yaratilgan bo‘lsa.",
              "Obunaning foydalanilmagan kunlari yoki turnirlari uchun.",
              "Kirish oferta shartlarini buzganlik uchun to‘xtatilgan bo‘lsa."
            ]
          }
        ]
      },
      {
        title: "4. Platforma Ijrochi aybi bilan ishlamaganda",
        body: [
          "Agar platforma Ijrochi aybi bilan ketma-ket 24 soatdan ko‘p ishlamasa, Ijrochi obuna muddatini ishlamagan vaqtga uzaytiradi. Buyurtmachi xohlasa, uzaytirish o‘rniga obunaning foydalanilmagan qismiga mutanosib summani qaytarib olishi mumkin."
        ]
      },
      {
        title: "5. Qaytarish tartibi",
        body: [
          {
            list: [
              "Buyurtmachi pastdagi aloqa ma’lumotlari orqali murojaat yuboradi va unda buyurtma raqamini (LG-…), liga nomini va pul o‘tkazilgan kartaning oxirgi 4 raqamini ko‘rsatadi.",
              "Ijrochi murojaatni 3 ish kuni ichida ko‘rib chiqadi va javob beradi.",
              "Qaytarish tasdiqlansa, pul 10 ish kuni ichida to‘lov qilingan kartaga o‘tkaziladi. Boshqa kartaga faqat Buyurtmachining yozma iltimosiga ko‘ra o‘tkaziladi.",
              "Pul to‘liq qaytarilganda obuna bekor qilinadi."
            ]
          }
        ]
      }
    ]
  },
  privacy: {
    title: "Maxfiylik siyosati",
    description: "Ligalar.uz qanday shaxsga doir ma’lumotlarni yig‘adi, ulardan qanday foydalanadi va qanday himoya qiladi.",
    sections: [
      {
        title: "1. Umumiy qoidalar",
        body: [
          `Ushbu siyosat ${SITE_HOST} platformasi foydalanuvchilarining shaxsga doir ma’lumotlarini qayta ishlash tartibini belgilaydi. Ma’lumotlarni qayta ishlash uchun platforma egasi (Ijrochi) javobgar. Uning rekvizitlari sahifaning oxirida keltirilgan.`,
          "Ma’lumotlar O‘zbekiston Respublikasining «Shaxsga doir ma’lumotlar to‘g‘risida»gi Qonuni asosida qayta ishlanadi. Platformadan foydalanish orqali siz ushbu siyosatga rozilik bildirasiz."
        ]
      },
      {
        title: "2. Qanday ma’lumotlarni yig‘amiz",
        body: [
          {
            list: [
              "Tashkilotchi: Google hisobidagi ism, elektron pochta va profil rasmi.",
              "Kod orqali kirganlar (sardorlar va kuzatuvchilar): o‘zlari kiritgan ism va anonim sessiya identifikatori. Telefon raqami va elektron pochta so‘ralmaydi.",
              "Turnir ma’lumotlari: liga va jamoa nomlari, logotiplar, o‘yinchilarning ism-familiyasi va raqami, o‘yinlar, natijalar va protokollar. Ularni tashkilotchi yoki sardorlar kiritadi.",
              "To‘lov ma’lumotlari: tarif, summa, buyurtma raqami va to‘lovchi yozgan izoh (masalan, ism yoki kartaning oxirgi 4 raqami). To‘liq karta raqami, CVV yoki SMS kodlarni so‘ramaymiz va saqlamaymiz.",
              "Texnik ma’lumotlar: sessiya va til uchun cookie fayllari, xavfsizlik va nosozliklarni aniqlash uchun xosting jurnallaridagi IP manzil va brauzer turi."
            ]
          }
        ]
      },
      {
        title: "3. Ma’lumotlardan qanday maqsadda foydalanamiz",
        body: [
          {
            list: [
              "tizimga kirish va liga a’zoligini boshqarish uchun;",
              "turnir jadvallari, natijalar va statistikani ko‘rsatish uchun;",
              "to‘lovlarni tekshirish va obunani faollashtirish uchun;",
              "murojaatlarga javob berish va xizmat haqida muhim xabarlarni yuborish uchun;",
              "platforma xavfsizligini ta’minlash va nosozliklarni tuzatish uchun."
            ]
          },
          "Ma’lumotlarni sotmaymiz va reklama maqsadida uchinchi shaxslarga bermaymiz."
        ]
      },
      {
        title: "4. Ma’lumotlarni kim ko‘radi",
        body: [
          "Turnir ma’lumotlarini faqat shu liga a’zolari — tashkilotchi va u bergan kod bilan kirganlar — ko‘radi. Tashkilotchi yuklab olgan yoki ulashgan rasm va fayllar uning o‘zi tanlagan joyda tarqatiladi.",
          "Platforma ishlashi uchun quyidagi xizmat ko‘rsatuvchilar ma’lumotlarni Ijrochi nomidan qayta ishlaydi:",
          {
            list: [
              "Supabase — ma’lumotlar bazasi, autentifikatsiya va fayllar ombori;",
              "Vercel — sayt xostingi;",
              "Google — Google hisobi orqali kirish."
            ]
          },
          "Qonunda belgilangan hollarda ma’lumotlar vakolatli davlat organlariga ularning so‘roviga ko‘ra berilishi mumkin."
        ]
      },
      {
        title: "5. Ma’lumotlar qayerda saqlanadi",
        body: [
          "Ma’lumotlar bazasi Supabase’ning Hindistondagi (Mumbay) serverlarida joylashgan. Sayt Vercel orqali xizmat ko‘rsatadi. Ma’lumotlar uzatilganda shifrlanadi (HTTPS)."
        ]
      },
      {
        title: "6. Saqlash muddati",
        body: [
          {
            list: [
              "Arxivlangan turnir ma’lumotlari arxivlangandan 2 kun o‘tgach o‘chiriladi.",
              "Hisob va liga ma’lumotlari foydalanuvchi o‘chirishni so‘ragunga qadar saqlanadi.",
              "To‘lov yozuvlari soliq va buxgalteriya qonunchiligida belgilangan muddat davomida saqlanadi."
            ]
          }
        ]
      },
      {
        title: "7. Cookie fayllari",
        body: [
          "Platforma faqat zarur cookie fayllaridan foydalanadi: kirish sessiyasini saqlash va tanlangan tilni eslab qolish uchun. Reklama va kuzatuv cookie fayllari ishlatilmaydi."
        ]
      },
      {
        title: "8. Sizning huquqlaringiz",
        body: [
          "Siz o‘zingiz haqingizdagi ma’lumotlar bilan tanishish, ularni tuzatish yoki o‘chirishni talab qilish, shuningdek ma’lumotlarni qayta ishlashga rozilikni qaytarib olish huquqiga egasiz. Buning uchun pastdagi aloqa ma’lumotlari orqali murojaat qiling — 10 ish kuni ichida javob beramiz.",
          "O‘yinchi o‘z ma’lumotlarini tuzatish yoki o‘chirish uchun liga tashkilotchisiga yoki bevosita bizga murojaat qilishi mumkin."
        ]
      },
      {
        title: "9. Voyaga yetmaganlar",
        body: [
          "Tashkilotchi voyaga yetmagan o‘yinchilarning ma’lumotlarini kiritishdan oldin ularning ota-onasi yoki qonuniy vakilining roziligini olishi shart."
        ]
      },
      {
        title: "10. Ma’lumotlar xavfsizligi",
        body: [
          "Ma’lumotlarga kirish ma’lumotlar bazasi darajasidagi qoidalar bilan cheklangan: har bir foydalanuvchi faqat o‘z ligasining ma’lumotlarini ko‘radi. Ulanishlar shifrlangan, ma’muriy amallar alohida himoyalangan."
        ]
      },
      {
        title: "11. Siyosatni o‘zgartirish",
        body: [
          "Siyosatga o‘zgartirish kiritilsa, yangi tahrir ushbu sahifada yangilangan sana bilan e’lon qilinadi."
        ]
      }
    ]
  }
};

const ru: Record<LegalSlug, LegalDocument> = {
  oferta: {
    title: "Публичная оферта",
    description: "Договор оказания услуг по использованию платформы Ligalar.uz на основе подписки.",
    sections: [
      {
        title: "1. Общие положения",
        body: [
          "Настоящий документ является публичной офертой в соответствии с Гражданским кодексом Республики Узбекистан. В нём определены условия, на которых владелец платформы Ligalar.uz (далее — Исполнитель) предоставляет доступ к платформе по подписке. Реквизиты Исполнителя приведены в конце страницы.",
          "Любое лицо, оплатившее подписку (далее — Заказчик), считается полностью и безоговорочно принявшим (акцептовавшим) настоящую оферту. Акцептованная оферта приравнивается к договору, заключённому между Исполнителем и Заказчиком в письменной форме.",
          "Если Заказчик не согласен с условиями оферты, он не должен производить оплату."
        ]
      },
      {
        title: "2. Термины",
        body: [
          {
            list: [
              `Платформа — веб-сервис управления любительскими футбольными турнирами и лигами по адресу ${SITE_HOST}.`,
              "Заказчик (организатор) — лицо, вошедшее через аккаунт Google, создавшее лигу и оплатившее подписку.",
              "Пользователи — капитаны и наблюдатели, входящие на платформу по коду, выданному Заказчиком.",
              "Тариф — вид подписки, опубликованный на странице /pricing: цена, срок или количество турниров и лимиты.",
              "Подписка — право пользоваться платформой по выбранному тарифу.",
              "Заказ — заявка на оплату на странице /subscription с номером, начинающимся с LG-."
            ]
          }
        ]
      },
      {
        title: "3. Предмет договора",
        body: [
          "Исполнитель предоставляет Заказчику право пользоваться платформой в рамках выбранного тарифа: создавать турниры, вносить команды и игроков, вести расписание и результаты матчей, турнирные таблицы, плей-офф и другие доступные функции.",
          "Платформа предоставляется «как есть» (as is). Исполнитель постоянно совершенствует платформу и может менять её возможности. При этом основные возможности тарифа сохраняются на весь срок подписки."
        ]
      },
      {
        title: "4. Цена и порядок оплаты",
        body: [
          "Цены тарифов указаны на странице /pricing в узбекских сумах. Сумма к оплате определяется в момент открытия заказа по выбранному тарифу и промокоду и после этого не меняется.",
          "Оплата производится переводом на карту Исполнителя, указанную на странице /subscription (через Click, Payme или банковское приложение). Заказчик указывает номер заказа в комментарии к переводу, затем нажимает кнопку «Я оплатил».",
          "Комиссия банка или платёжного приложения оплачивается Заказчиком. На карту Исполнителя должна поступить полная сумма заказа.",
          "Исполнитель проверяет поступление средств и активирует подписку, как правило, в течение 24 часов. Если платёж не найден или сумма не совпадает, заказ отклоняется с указанием причины.",
          "Промокоды применяются на условиях и в пределах лимитов, установленных Исполнителем. Промокод не обменивается на деньги."
        ]
      },
      {
        title: "5. Срок подписки и лимиты",
        body: [
          {
            list: [
              "Любительские тарифы продаются по дням (7, 15, 20 дней или 1 месяц). В течение срока можно одновременно держать открытыми столько турниров, сколько указано в тарифе. Завершённый или удалённый турнир освобождает место для нового.",
              "Пакеты «Стадион» продаются по количеству турниров: каждый созданный турнир списывается с пакета.",
              "Количество команд и дополнительных кодов доступа ограничено лимитами тарифа.",
              "Новая оплаченная подписка начинается после окончания текущей.",
              "После окончания подписки данные доступны только для просмотра в течение 2 дней, затем доступ закрывается.",
              "Завершённые турниры архивируются и удаляются через 2 дня после архивации. Заказчик должен скачать нужные данные в этот срок.",
              "Любительский тариф можно один раз бесплатно продлить на 2 дня на условиях, указанных на странице /pricing."
            ]
          }
        ]
      },
      {
        title: "6. Права и обязанности сторон",
        body: [
          "Исполнитель:",
          {
            list: [
              "активирует подписку после подтверждения оплаты;",
              "принимает разумные меры для работы платформы и по возможности быстро устраняет технические сбои;",
              "обрабатывает данные Заказчика в соответствии с Политикой конфиденциальности;",
              "может приостановить доступ при нарушении условий оферты, размещении противоправного контента или попытке нанести вред платформе."
            ]
          },
          "Заказчик:",
          {
            list: [
              "своевременно и в полном объёме производит оплату;",
              "отвечает за достоверность и законность внесённых данных (названия команд, имена игроков, логотипы);",
              "до внесения персональных данных игроков получает их согласие, а для несовершеннолетних — согласие родителей;",
              "передаёт коды доступа только участникам своей лиги и обеспечивает безопасность своего аккаунта Google;",
              "не использует платформу в противоправных целях, не вмешивается в её работу и не создаёт чрезмерную автоматизированную нагрузку."
            ]
          }
        ]
      },
      {
        title: "7. Ответственность",
        body: [
          "Ответственность Исполнителя по настоящему договору ограничена суммой, фактически уплаченной Заказчиком за текущий период подписки.",
          "Исполнитель не отвечает за данные, внесённые Заказчиком, а также за сбои, вызванные перебоями у интернет-провайдеров, Google, хостинга и других сторонних сервисов.",
          "Стороны не несут ответственности за неисполнение обязательств вследствие обстоятельств непреодолимой силы (форс-мажор)."
        ]
      },
      {
        title: "8. Возврат средств",
        body: [
          `Условия и порядок возврата средств определены в Политике возврата (${SITE_HOST}/refund), которая является неотъемлемой частью настоящей оферты.`
        ]
      },
      {
        title: "9. Изменение оферты и расторжение договора",
        body: [
          "Исполнитель вправе изменять условия оферты. Новая редакция вступает в силу со дня публикации на этой странице и применяется к последующим оплатам. К оплаченному периоду подписки применяются условия, действовавшие на момент оплаты.",
          "Заказчик может прекратить пользоваться платформой в любое время. Деньги при этом возвращаются только в случаях, указанных в Политике возврата.",
          "Договор действует до окончания срока подписки."
        ]
      },
      {
        title: "10. Разрешение споров",
        body: [
          "Споры решаются прежде всего путём переговоров. Заказчик направляет обращение по контактам ниже, Исполнитель отвечает в течение 10 рабочих дней.",
          "Если согласие не достигнуто, спор рассматривается в суде в соответствии с законодательством Республики Узбекистан."
        ]
      }
    ]
  },
  refund: {
    title: "Политика возврата",
    description: "Условия и порядок возврата средств, уплаченных за подписку Ligalar.uz.",
    sections: [
      {
        title: "1. Общие положения",
        body: [
          "Настоящая политика является неотъемлемой частью Публичной оферты и определяет, в каких случаях и в каком порядке возвращаются средства, уплаченные за подписку Ligalar.uz.",
          "Сумма возврата не превышает суммы, фактически уплаченной Заказчиком (с учётом скидки по промокоду)."
        ]
      },
      {
        title: "2. Когда деньги возвращаются полностью",
        body: [
          {
            list: [
              "Деньги переведены, но заказ не подтверждён или отклонён.",
              "Переведено больше суммы заказа или дважды за один заказ — возвращается излишек.",
              "Оплаченная подписка ещё не началась (стоит в очереди после текущей).",
              "С момента активации подписки прошло не более 24 часов и за этот период подписки не создано ни одного турнира."
            ]
          }
        ]
      },
      {
        title: "3. Когда деньги не возвращаются",
        body: [
          {
            list: [
              "С момента активации подписки прошло более 24 часов или в период подписки был создан турнир.",
              "С пакета «Стадион» создан хотя бы один турнир.",
              "За неиспользованные дни или турниры подписки.",
              "Доступ приостановлен за нарушение условий оферты."
            ]
          }
        ]
      },
      {
        title: "4. Если платформа не работала по вине Исполнителя",
        body: [
          "Если платформа по вине Исполнителя не работала более 24 часов подряд, Исполнитель продлевает подписку на время простоя. По желанию Заказчика вместо продления возвращается сумма, пропорциональная неиспользованной части подписки."
        ]
      },
      {
        title: "5. Порядок возврата",
        body: [
          {
            list: [
              "Заказчик направляет обращение по контактам ниже и указывает номер заказа (LG-…), название лиги и последние 4 цифры карты, с которой был сделан перевод.",
              "Исполнитель рассматривает обращение и отвечает в течение 3 рабочих дней.",
              "Если возврат одобрен, деньги переводятся на карту, с которой была оплата, в течение 10 рабочих дней. На другую карту — только по письменной просьбе Заказчика.",
              "При полном возврате подписка отменяется."
            ]
          }
        ]
      }
    ]
  },
  privacy: {
    title: "Политика конфиденциальности",
    description: "Какие персональные данные собирает Ligalar.uz, как их использует и защищает.",
    sections: [
      {
        title: "1. Общие положения",
        body: [
          `Настоящая политика определяет порядок обработки персональных данных пользователей платформы ${SITE_HOST}. За обработку данных отвечает владелец платформы (Исполнитель), реквизиты которого приведены в конце страницы.`,
          "Данные обрабатываются на основании Закона Республики Узбекистан «О персональных данных». Пользуясь платформой, вы соглашаетесь с настоящей политикой."
        ]
      },
      {
        title: "2. Какие данные мы собираем",
        body: [
          {
            list: [
              "Организатор: имя, электронная почта и фото профиля из аккаунта Google.",
              "Вошедшие по коду (капитаны и наблюдатели): указанное ими имя и идентификатор анонимной сессии. Номер телефона и электронная почта не запрашиваются.",
              "Данные турниров: названия лиг и команд, логотипы, имена, фамилии и номера игроков, матчи, результаты и протоколы. Их вносят организатор или капитаны.",
              "Платёжные данные: тариф, сумма, номер заказа и комментарий плательщика (например, имя или последние 4 цифры карты). Полный номер карты, CVV и SMS-коды мы не запрашиваем и не храним.",
              "Технические данные: cookie для сессии и языка, IP-адрес и тип браузера в журналах хостинга для безопасности и поиска сбоев."
            ]
          }
        ]
      },
      {
        title: "3. Для чего мы используем данные",
        body: [
          {
            list: [
              "для входа в систему и управления участием в лиге;",
              "для отображения турнирных таблиц, результатов и статистики;",
              "для проверки оплат и активации подписки;",
              "для ответов на обращения и отправки важных сообщений о сервисе;",
              "для обеспечения безопасности платформы и исправления сбоев."
            ]
          },
          "Мы не продаём данные и не передаём их третьим лицам в рекламных целях."
        ]
      },
      {
        title: "4. Кто видит данные",
        body: [
          "Данные турнира видят только участники лиги — организатор и вошедшие по выданному им коду. Изображения и файлы, которые организатор скачивает или публикует, распространяются там, где он сам решит.",
          "Для работы платформы данные от имени Исполнителя обрабатывают следующие поставщики услуг:",
          {
            list: [
              "Supabase — база данных, аутентификация и хранилище файлов;",
              "Vercel — хостинг сайта;",
              "Google — вход через аккаунт Google."
            ]
          },
          "В случаях, предусмотренных законом, данные могут быть переданы уполномоченным государственным органам по их запросу."
        ]
      },
      {
        title: "5. Где хранятся данные",
        body: [
          "База данных размещена на серверах Supabase в Индии (Мумбаи). Сайт обслуживается через Vercel. Данные при передаче шифруются (HTTPS)."
        ]
      },
      {
        title: "6. Срок хранения",
        body: [
          {
            list: [
              "Данные архивированного турнира удаляются через 2 дня после архивации.",
              "Данные аккаунта и лиги хранятся до запроса пользователя на удаление.",
              "Записи об оплатах хранятся в течение срока, установленного налоговым и бухгалтерским законодательством."
            ]
          }
        ]
      },
      {
        title: "7. Cookie",
        body: [
          "Платформа использует только необходимые cookie: для сохранения сессии входа и выбранного языка. Рекламные и отслеживающие cookie не используются."
        ]
      },
      {
        title: "8. Ваши права",
        body: [
          "Вы вправе ознакомиться с данными о себе, потребовать их исправления или удаления, а также отозвать согласие на обработку. Для этого обратитесь по контактам ниже — мы ответим в течение 10 рабочих дней.",
          "Игрок может обратиться для исправления или удаления своих данных к организатору лиги или напрямую к нам."
        ]
      },
      {
        title: "9. Несовершеннолетние",
        body: [
          "Организатор обязан получить согласие родителей или законных представителей до внесения данных несовершеннолетних игроков."
        ]
      },
      {
        title: "10. Безопасность данных",
        body: [
          "Доступ к данным ограничен правилами на уровне базы данных: каждый пользователь видит только данные своей лиги. Соединения шифруются, административные действия защищены отдельно."
        ]
      },
      {
        title: "11. Изменение политики",
        body: [
          "При изменении политики новая редакция публикуется на этой странице с обновлённой датой."
        ]
      }
    ]
  }
};

const documents: Record<Locale, Record<LegalSlug, LegalDocument>> = { uz, ru };

export function getLegalDocument(slug: LegalSlug, locale: Locale): LegalDocument {
  return documents[locale][slug];
}
