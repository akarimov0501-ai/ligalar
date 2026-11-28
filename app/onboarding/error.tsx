"use client";

import { RouteErrorState } from "@/components/route-error-state";

export default function OnboardingError({ reset }: { reset: () => void }) {
  return <RouteErrorState title="Kutilmagan xato yuz berdi" description="Sahifani yangilab ko‘ring. Muammo davom etsa, server loglarini tekshiring." reset={reset} />;
}
