import { expect, test, type Page } from "@playwright/test";

// The organizer's main path through a tournament, against a real (local) database:
// create → 4 teams → draw (one league + final) → start → 6 results → playoff → final → champion.
// Results are fixed by the alphabet (the earlier name wins 2:0), so the table is known:
// Alfa 9, Bravo 6, Charli 3, Delta 0 — and the final Alfa vs Bravo is won by Bravo.
const teams = ["Alfa FC", "Bravo FC", "Charli FC", "Delta FC"];
const tournamentName = "E2E Kubogi";

function tashkentDate(offsetDays = 0) {
  const date = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(date);
}

async function confirmDialog(page: Page, label: string) {
  const dialog = page.getByRole("alertdialog");
  await dialog.getByRole("button", { name: label }).click();
  await expect(dialog).toBeHidden();
}

// Fills the open result modal: the winner is decided by `winner(home, away)`.
async function saveResult(page: Page, winner: (home: string, away: string) => string) {
  const modal = page.getByRole("dialog", { name: "O‘yin natijasini kiritish" });
  await expect(modal).toBeVisible();
  const [home, away] = await modal.locator(".manager-result-teams strong").allInnerTexts();
  const homeWins = winner(home, away) === home;
  await modal.locator("#result-home-score").fill(homeWins ? "2" : "0");
  await modal.locator("#result-away-score").fill(homeWins ? "0" : "2");
  const openNext = modal.getByRole("checkbox", { name: /keyingi o‘yinni ochish/ });
  if (await openNext.count()) await openNext.uncheck();
  await modal.getByRole("button", { name: /Natija saqlash|Saqlash va keyingisi/ }).click();
  await expect(modal).toBeHidden();
}

test("organizer runs a tournament from creation to champion", async ({ page }) => {
  await test.step("create the tournament", async () => {
    await page.goto("/dashboard?new=1");
    const modal = page.getByRole("dialog", { name: "Yangi turnir yaratish" });
    await modal.getByLabel("Turnir nomi").fill(tournamentName);
    await modal.getByLabel("Mavsum").fill("2026");
    await modal.getByLabel("Boshlanish sanasi").fill(tashkentDate());
    await modal.getByLabel("Tugash sanasi").fill(tashkentDate(13));
    await modal.getByRole("button", { name: "Turnirni yaratish" }).click();
    await expect(modal).toBeHidden();
    await expect(page.getByText(`${tournamentName} turniri muvaffaqiyatli yaratildi.`)).toBeVisible();
  });

  await page.goto("/manage");
  await expect(page.getByRole("heading", { name: "Turnir boshqaruvi" })).toBeVisible();

  await test.step("add four teams", async () => {
    for (const name of teams) {
      await page.getByRole("button", { name: "Jamoa qo‘shish" }).first().click();
      const modal = page.getByRole("dialog", { name: "Jamoa qo‘shish" });
      await modal.getByLabel("Jamoa nomi").fill(name);
      await modal.getByLabel("Guruh").fill("A");
      await modal.getByRole("button", { name: "Jamoani qo‘shish" }).click();
      await expect(modal).toBeHidden();
      await expect(page.locator(".standings-table").getByText(name, { exact: true }).first()).toBeVisible();
    }
  });

  await test.step("draw one league with a final", async () => {
    await page.locator(".next-step-card").getByRole("button", { name: "Qur’a tashlash" }).click();
    const modal = page.getByRole("dialog", { name: "Qur’a tashlash" });
    await modal.locator("#draw-groups").selectOption("1");
    await modal.locator("#draw-playoff").selectOption("2");
    await expect(modal.locator(".draw-summary")).toContainText("6 ta o‘yin");
    await modal.getByRole("button", { name: "Qur’a tashlash" }).click();
    await expect(modal).toBeHidden();
  });

  await test.step("start the tournament", async () => {
    await page.locator(".next-step-card").getByRole("button", { name: "Turnirni boshlash" }).click();
    await confirmDialog(page, "Turnirni boshlash");
    await expect(page.locator(".next-step-card")).toContainText("Natijalarni kiriting");
  });

  await test.step("enter the six league results", async () => {
    const alphabetical = (home: string, away: string) => (home.localeCompare(away) < 0 ? home : away);
    for (let index = 0; index < 6; index += 1) {
      await page.locator(".next-step-card").getByRole("button", { name: "Natija kiritish" }).click();
      await saveResult(page, alphabetical);
    }
  });

  await test.step("build the playoff from the table", async () => {
    const outcome = page.getByRole("region", { name: "Guruh bosqichi yakunlandi" });
    await outcome.getByRole("button", { name: "Pley-off tuzish" }).click();
    const modal = page.getByRole("dialog", { name: "Pley-off tuzish" });
    await expect(modal.locator("#bracket-size")).toHaveValue("2");
    await modal.getByRole("button", { name: "Pley-offni tuzish" }).click();
    // The table decides the pair: 1st (Alfa) against 2nd (Bravo).
    const confirm = page.getByRole("alertdialog");
    await expect(confirm).toContainText("Alfa FC");
    await expect(confirm).toContainText("Bravo FC");
    await confirmDialog(page, "Pley-offni tuzish");
    await expect(modal).toBeHidden();
  });

  await test.step("schedule and play the final", async () => {
    await page.locator(".next-step-card").getByRole("button", { name: "O‘yinni rejalashtirish" }).click();
    const matchModal = page.getByRole("dialog", { name: "O‘yin qo‘shish" });
    await matchModal.getByRole("button", { name: "O‘yinni rejalashtirish" }).click();
    await expect(matchModal).toBeHidden();

    await page.locator(".next-step-card").getByRole("button", { name: "Natija kiritish" }).click();
    await saveResult(page, () => "Bravo FC");
  });

  await test.step("complete the tournament and announce the champion", async () => {
    await page.getByRole("region", { name: "Turnirni yakunlash" }).getByRole("button", { name: "Turnirni yakunlash va chempionni e’lon qilish" }).click();
    await confirmDialog(page, "Yakunlash");
    const champion = page.getByRole("region", { name: "Turnir yakuni" });
    await expect(champion).toBeVisible();
    await expect(champion).toContainText("Bravo FC");
  });

  await test.step("the dashboard shows the finished tournament", async () => {
    await page.goto("/dashboard");
    await expect(page.getByText(tournamentName).first()).toBeVisible();
    await expect(page.getByText("Bravo FC").first()).toBeVisible();
  });
});
