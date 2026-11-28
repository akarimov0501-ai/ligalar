import { getLegalMetadata, LegalPage } from "@/components/legal-page";

export const generateMetadata = () => getLegalMetadata("privacy");

export default function PrivacyPage() {
  return <LegalPage slug="privacy" />;
}
