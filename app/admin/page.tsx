import { localizeMetadata } from "@/lib/i18n/server";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient, getServerUser } from "@/lib/supabase/server";
import { AdminView } from "./admin-view";

const baseMetadata: Metadata = {
  title: "Admin panel",
  robots: { index: false, follow: false }
};
export const dynamic = "force-dynamic";

// The Ligalar.uz owner's panel: confirm payment orders, see every league's
// subscription and activate one by hand. Anyone else gets a 404.
export default async function AdminPage() {
  if (!isSupabaseConfigured) notFound();

  const supabase = await createSupabaseServerClient();
  const user = await getServerUser(supabase);
  if (!user || user.is_anonymous) notFound();

  const { data: isAdmin } = await supabase.rpc("is_platform_admin");
  if (!isAdmin) notFound();

  const [{ data: orders }, { data: organizations }, { data: plans }, { data: promos }] = await Promise.all([
    supabase.rpc("admin_list_payment_orders"),
    supabase.rpc("admin_list_organizations"),
    supabase.rpc("list_pricing_plans"),
    supabase.rpc("admin_list_promo_codes")
  ]);

  return <AdminView orders={orders ?? []} organizations={organizations ?? []} plans={plans ?? []} promos={promos ?? []} />;
}

export const generateMetadata = () => localizeMetadata(baseMetadata);
