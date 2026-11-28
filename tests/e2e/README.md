# E2E testlar (Playwright)

Tashkilotchining asosiy yo‘li haqiqiy brauzerda va haqiqiy (lokal) bazada tekshiriladi:
turnir yaratish → 4 jamoa → qur’a (bitta liga + final) → boshlash → 6 natija → pley-off → final → chempion.

Testlar **faqat lokal Supabase** ustida ishlaydi (`supabase/config.toml`, migratsiyalar
`supabase/migrations` dan). Live loyihaga ulanish taqiqlangan: `global-setup.ts`
`127.0.0.1`/`localhost` dan boshqa manzilni rad etadi.

## CI

`.github/workflows/verify.yml` dagi `e2e` job har PR’da: `supabase start` → `seed.sql` →
`npm run build` → `npm run test:e2e`. Xato bo‘lsa, `playwright-report` artefaktida trace va skrinshotlar bo‘ladi.

## Lokal ishga tushirish (Docker kerak)

```bash
npx supabase start
psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -f tests/e2e/seed.sql
# .env.local: NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<supabase status dagi ANON_KEY>
npm run build && npm run test:e2e
```

Seed qayta ishga tushmaydi (foydalanuvchi allaqachon bor) — toza baza uchun `npx supabase db reset`, keyin seed.

## Tashkilotchi qanday kiradi

Ilova faqat Google orqali kiritadi, CI’da esa OAuth ishlamaydi. `seed.sql` email/parolli
tashkilotchi, uning tashkiloti va faol `amateur_30d` obunasini yaratadi; `global-setup.ts`
parol bilan kirib, `@supabase/ssr` cookie’larini `tests/e2e/.auth/` ga saqlaydi.
