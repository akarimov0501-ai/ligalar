# Ligalar.uz

Havaskor futbol ligalari va turnirlarini boshqarish uchun veb-ilova: jamoalar, qur’a, o‘yinlar jadvali, natijalar, guruh jadvali, pley-off va chempion — bir joyda.

Next.js 16 (App Router) + React 19 + TypeScript, backend sifatida Supabase (Auth, Postgres + RLS, Storage, Realtime, `pg_cron`). Interfeys o‘zbek (lotin) va rus tillarida.

## Imkoniyatlar

- **Tashkilotchi** Google orqali kiradi, tashkilot yaratadi va obuna doirasida turnirlar ochadi (bir vaqtda bir nechta faol turnir).
- **Sardorlar, yordamchi adminlar va kuzatuvchilar** faqat taklif kodi bilan kiradi (`/join`, Supabase anonim sessiyasi); kod boshqa qurilmada kiritilsa, o‘rin o‘sha qurilmaga ko‘chadi.
- Jamoalarni tashkilotchi kiritadi yoki har bir sardor o‘z jamoasini o‘zi yaratadi (`/captain`), gerb yuklash (Supabase Storage), tarkiblar.
- Avtomatik qur’a, guruhlar va o‘yinlar jadvali, natija va o‘yin protokoli, teng ochkoda shaxsiy uchrashuv bo‘yicha saralash.
- Pley-off to‘ri guruh jadvallaridan avtomatik tuziladi, chempion e’loni, PNG ulashish kartalari, Excel (.xlsx) eksport.
- Dashboard’da real vaqt yangilanishlari (Supabase Realtime).
- Obuna va tariflar: narxlar faqat `public.pricing_plans` jadvalida, promokodlar, karta orqali yarim-qo‘lda to‘lov va `/admin` panelida tasdiqlash.
- Huquqiy sahifalar (`/oferta`, `/refund`, `/privacy`) — rekvizitlar environment o‘zgaruvchilaridan olinadi.
- Barcha sanalar Asia/Tashkent vaqtida.

Avtorizatsiya to‘liq Postgres RLS va `security definer` RPC’larda — alohida API qatlami yo‘q, service-role kaliti ishlatilmaydi.

## Talablar

- Node.js 20.9+ va npm
- Supabase loyihasi (bepul tarif ham yetadi)
- Ixtiyoriy: Supabase CLI (`db push` va lokal stack uchun), Docker (E2E testlarni lokal ishga tushirish uchun)

## Lokal ishga tushirish

### 1. Paketlar va environment

```bash
npm install
cp .env.example .env.local      # Windows: copy .env.example .env.local
```

Faqat interfeysni ko‘rmoqchi bo‘lsangiz, Supabase’siz preview rejimi yetadi: `.env.local` da `NEXT_PUBLIC_INTERNAL_PREVIEW=true` qiling va `npm run dev` ni ishga tushiring — `/dashboard`, `/manage` va `/schedule` statik namunaviy ma’lumot bilan ochiladi.

### 2. Supabase loyihasi

1. [supabase.com](https://supabase.com) da yangi loyiha yarating.
2. Migration’larni vaqt tartibida qo‘llang:

   ```bash
   npx supabase link --project-ref <PROJECT_REF>
   npx supabase db push
   ```

   CLI’siz: `supabase/migrations/*.sql` fayllarini nom tartibida SQL Editor’da bajaring. Migration’lar `pg_cron` kengaytmasini yoqadi va tozalash cron job’larini yaratadi.
3. **Authentication → Providers:** Google’ni yoqing (Google Cloud’dagi OAuth client ID/secret bilan), **Allow anonymous sign-ins** ni yoqing — taklif kodlari shunga tayanadi. Email/parol bilan kirish ilovada ishlatilmaydi.
4. **Authentication → URL Configuration:** Site URL `http://localhost:3000`, Redirect URLs’ga `http://localhost:3000/auth/callback` (production’da o‘z domeningizniki ham).
5. Tavsiya: anonim kirishlar uchun CAPTCHA (Turnstile/hCaptcha) va Auth → Rate Limits’da IP bo‘yicha limit.
6. **Project Settings → API** dan URL va publishable (anon) kalitni `.env.local` ga yozing.

### 3. Ishga tushirish

```bash
npm run dev
```

http://localhost:3000 — Google bilan kiring, `/onboarding` da tashkilot yarating.

### 4. Platforma admini va obuna

`/admin` paneli (to‘lovlarni tasdiqlash, promokodlar, hisobotlar) faqat `private.platform_admins` jadvalidagi foydalanuvchilarga ochiq. O‘zingizni qo‘shish (SQL Editor, `postgres`):

```sql
insert into private.platform_admins (user_id)
select id from auth.users where email = 'siz@example.com';
```

Turnir yaratish uchun tashkilotda faol obuna kerak. `/subscription` orqali to‘lov buyurtmasi ochib, `/admin` da tasdiqlash mumkin, yoki qo‘lda:

```sql
select private.activate_subscription('<organization_id>', 'amateur_7d');
```

Tariflar, narxlar va limitlar `public.pricing_plans` jadvalida — ularni o‘zgartirish uchun kod o‘zgarishi kerak emas.

## Environment o‘zgaruvchilari

| O‘zgaruvchi | Vazifasi |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase loyihasi URL’i |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable (anon) kalit — brauzerga ochiq bo‘lishi mumkin, himoya RLS’da |
| `NEXT_PUBLIC_SITE_URL` | Saytning ochiq manzili: auth redirect, canonical URL, sitemap, huquqiy matnlardagi domen |
| `NEXT_PUBLIC_INTERNAL_PREVIEW` | `true` — lokal preview rejimi (auth’siz, namunaviy ma’lumot). Production’da `false` |
| `INTERNAL_PREVIEW_ENABLED` | Vercel preview deploy’larida preview rejimini yoqish. Production’da `false` |
| `PAYMENT_CARD_NUMBER`, `PAYMENT_CARD_HOLDER` | `/subscription` da ko‘rsatiladigan, to‘lov qabul qilinadigan karta |
| `LEGAL_SELLER_NAME`, `LEGAL_SELLER_TAX_ID`, `LEGAL_CONTACT_PHONE`, `LEGAL_CONTACT_EMAIL` | Huquqiy sahifalardagi xizmat ko‘rsatuvchi rekvizitlari |

**Service-role kalitini hech qachon** `.env` fayllariga yoki hostingga qo‘ymang — ilova unga muhtoj emas.

## Production’ga joylash (Vercel)

1. Repozitoriyni Vercel’ga ulang (framework: Next.js, build: `npm run build`).
2. Yuqoridagi environment o‘zgaruvchilarini kiriting (`NEXT_PUBLIC_SITE_URL=https://domeningiz`).
3. `vercel.json` funksiyalarni `bom1` (Mumbay) regioniga bog‘laydi — Supabase loyihasi `ap-south-1` da bo‘lgani uchun. Har bir sahifa Supabase’ga ketma-ket bir necha so‘rov yuboradi, shuning uchun regionni Supabase loyihangizga eng yaqin Vercel regioniga o‘zgartiring.
4. Supabase Auth Redirect URLs’ga `https://domeningiz/auth/callback` ni qo‘shing.
5. `GET /api/health` Supabase’ga ulanishni tekshiradi (`200` — ok, `503` — degraded); uptime monitoringni shu manzilga ulang.

Boshqa hostingda ham ishlaydi (oddiy Next.js ilovasi); `VERCEL_ENV` faqat preview rejimini aniqlash uchun ishlatiladi.

## Testlar va tekshiruv

```bash
npm run verify       # typecheck + lint + unit testlar + build (CI shuni ishlatadi)
npm test             # node:test bilan lib/ birlik testlari
npm run test:e2e     # Playwright E2E, lokal Supabase stack kerak — tests/e2e/README.md
```

`tests/*-regression.sql` — baza regression skriptlari: `postgres` sifatida bajariladi va hammasi `begin; … rollback` ichida, ya’ni hech qanday ma’lumot qoldirmaydi. Ularni production bazada emas, lokal yoki test loyihada ishga tushiring.

## Loyiha tuzilishi

- `app/` — sahifalar (server komponentlar) va ularning `"use client"` ko‘rinishlari
- `components/` — umumiy UI, `components/manager/` — turnir boshqaruvi kartalari va oynalari
- `lib/` — domen mantig‘i (jadval, qur’a, pley-off, eksport, sanalar) va Supabase klientlari
- `supabase/migrations/` — sxema, RLS, RPC, triggerlar va cron job’lar
- `tests/` — birlik testlari, SQL regression skriptlari, `tests/e2e/` — Playwright

Arxitektura bo‘yicha batafsil: [CLAUDE.md](CLAUDE.md).

## Xavfsizlik

Zaiflik topsangiz, ochiq issue o‘rniga repozitoriy egasiga GitHub’ning **Security → Report a vulnerability** orqali xabar bering.

## Litsenziya

[MIT](LICENSE) — kodni istalgan maqsadda, jumladan tijoriy loyihalarda erkin ishlatish, o‘zgartirish va tarqatish mumkin; faqat litsenziya matni va mualliflik qatori saqlanishi kerak.
