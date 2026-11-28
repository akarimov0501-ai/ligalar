import { getLegalMetadata, LegalPage } from "@/components/legal-page";

export const generateMetadata = () => getLegalMetadata("refund");

export default function RefundPage() {
  return <LegalPage slug="refund" />;
}
