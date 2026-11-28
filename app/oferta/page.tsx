import { getLegalMetadata, LegalPage } from "@/components/legal-page";

export const generateMetadata = () => getLegalMetadata("oferta");

export default function OfertaPage() {
  return <LegalPage slug="oferta" />;
}
