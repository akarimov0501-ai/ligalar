import { AlertTriangle, Settings2 } from "lucide-react";
import { StateScreen } from "@/components/state-screen";
import { getServerI18n } from "@/lib/i18n/server";

// Shown when the Supabase environment variables are missing. The variable list is shown together
// with the description; needsSiteUrl also lists NEXT_PUBLIC_SITE_URL.
export async function SupabaseConfigState({ description, needsSiteUrl = false }: { description?: string; needsSiteUrl?: boolean }) {
  const { t } = await getServerI18n();
  const variables = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", ...(needsSiteUrl ? ["NEXT_PUBLIC_SITE_URL"] : [])];
  return (
    <StateScreen
      tone="config"
      icon={<Settings2 size={28} aria-hidden="true" />}
      title={t("Supabase sozlamalari kerak")}
      description={description && t(description)}
      code={description ? variables.join("\n") : undefined}
      actions={<a className="button button--primary" href="/login">{t("Login oynasiga qaytish")}</a>}
    />
  );
}

// A server page whose data failed to load. withLogin also offers the login page (for a broken session).
export async function LoadErrorState({ title, description, retryHref, withLogin = false }: { title: string; description: string; retryHref: string; withLogin?: boolean }) {
  const { t } = await getServerI18n();
  return (
    <StateScreen
      tone="error"
      icon={<AlertTriangle size={28} aria-hidden="true" />}
      title={t(title)}
      description={t(description)}
      actions={withLogin
        ? <><a className="button button--primary" href="/login">{t("Login sahifasiga o‘tish")}</a><a className="button button--secondary" href={retryHref}>{t("Qayta urinish")}</a></>
        : <a className="button button--primary" href={retryHref}>{t("Qayta urinish")}</a>}
    />
  );
}
