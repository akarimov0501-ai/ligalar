import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

// Old captain invite links point here; codes are entered on /join now.
export default async function CaptainJoinPage({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const { code } = await searchParams;
  redirect(typeof code === "string" && code ? `/join?code=${encodeURIComponent(code.slice(0, 20))}` : "/join");
}
