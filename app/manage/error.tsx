"use client";

import { RouteErrorState } from "@/components/route-error-state";

export default function ManageError({ reset }: { reset: () => void }) {
  return <RouteErrorState title="Turnirni ochib bo‘lmadi" description="Ma’lumotlarni yuklashda vaqtinchi xato yuz berdi." reset={reset} />;
}
