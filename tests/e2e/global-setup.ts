import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { createServerClient } from "@supabase/ssr";

// Signs the seeded organizer in with a password (the app itself only offers Google) and saves the
// session cookies the same way @supabase/ssr writes them, so every test starts signed in.
export const organizer = { email: "e2e-organizer@example.test", password: "e2e-password-123" };
const statePath = "tests/e2e/.auth/organizer.json";

export default async function globalSetup() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY must point to the local Supabase stack");
  if (!/^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(url)) throw new Error(`E2E tests write data: refusing to run against ${url}`);

  const jar = new Map<string, string>();
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (cookies) => cookies.forEach(({ name, value }) => (value ? jar.set(name, value) : jar.delete(name)))
    }
  });
  const { error } = await supabase.auth.signInWithPassword(organizer);
  if (error) throw new Error(`E2E organizer sign-in failed: ${error.message}`);

  const expires = Math.floor(Date.now() / 1000) + 3600;
  const cookies = [...jar].map(([name, value]) => ({ name, value, domain: "localhost", path: "/", expires, httpOnly: false, secure: false, sameSite: "Lax" as const }));
  await mkdir(dirname(statePath), { recursive: true });
  await writeFile(statePath, JSON.stringify({ cookies, origins: [] }, null, 2));
}
