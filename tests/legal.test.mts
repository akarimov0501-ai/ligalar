import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getLegalDocument, legalSlugs, readLegalRequisites } from "../lib/legal.ts";

describe("legal pages", () => {
  it("keeps the Uzbek and Russian documents section for section", () => {
    for (const slug of legalSlugs) {
      const uz = getLegalDocument(slug, "uz");
      const ru = getLegalDocument(slug, "ru");
      assert.equal(ru.sections.length, uz.sections.length, slug);
      uz.sections.forEach((section, index) => {
        const other = ru.sections[index];
        assert.equal(other.title.split(".")[0], section.title.split(".")[0], `${slug} #${index + 1}`);
        assert.deepEqual(
          other.body.map((block) => (typeof block === "string" ? "p" : block.list.length)),
          section.body.map((block) => (typeof block === "string" ? "p" : block.list.length)),
          `${slug}: ${section.title}`
        );
      });
    }
  });

  it("reads the seller's details from the environment and drops malformed values", () => {
    assert.deepEqual(readLegalRequisites({
      LEGAL_SELLER_NAME: "  Ali   Valiyev ",
      LEGAL_SELLER_TAX_ID: "123456789",
      LEGAL_CONTACT_PHONE: "+998 90 123 45 67",
      LEGAL_CONTACT_EMAIL: "support@example.com"
    }), { name: "Ali Valiyev", taxId: "123456789", phone: "+998 90 123 45 67", email: "support@example.com" });
    assert.deepEqual(readLegalRequisites({ LEGAL_CONTACT_EMAIL: "not an email", LEGAL_SELLER_NAME: "" }), { name: null, taxId: null, phone: null, email: null });
  });
});
