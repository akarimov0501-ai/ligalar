"use client";

import { RouteErrorState } from "@/components/route-error-state";

export default function ScheduleError({ reset }: { reset: () => void }) {
  return <RouteErrorState title="Jadvalni ochib bo‘lmadi" description="Ma’lumotlarni yuklashda vaqtinchi xato yuz berdi." reset={reset} />;
}
