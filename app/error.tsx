"use client";

import { useEffect } from "react";
import { RouteErrorState } from "@/components/route-error-state";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return <RouteErrorState title="Kutilmagan xato yuz berdi" description="Sahifani qayta yuklashdan oldin muammoni tekshirish uchun qayta urinib ko‘ring." reset={reset} />;
}
