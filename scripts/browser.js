import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
const base = process.argv[2] || "http://127.0.0.1:3079";
const browser = await chromium.launch({ headless: true });
mkdirSync("test-results", { recursive: true });
try {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const page = await ctx.newPage();
  page.on("pageerror", (err) => console.error(err.message));
  page.on("response", (r) => {
    if (r.status() >= 400) console.log(r.status(), r.url());
  });
  const shot = async (name) => {
    await page.screenshot({ path: "test-results/" + name + ".png" });
  };
  await page.goto(base, { waitUntil: "networkidle", timeout: 60000 });
  await shot("home");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot("mobile");
  await page.setViewportSize({ width: 1280, height: 720 });
  await shot("small");
  if (!process.argv.includes("--visual")) {
    const click = (name) =>
      page
        .getByRole("button", { name, exact: true })
        .first()
        .click({ timeout: 12000 });
    const send = async (msg) => {
      await page.getByLabel("Message Genie").fill(msg);
      await click("Send message");
    };
    await click("Edit");
    await click("Peanut");
    await click("Save changes");
    await page.getByText("Avoid Peanut").waitFor();
    await send(
      "Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I am vegetarian",
    );
    await page.getByText("Yes, place order").waitFor();
    assert.ok(await page.locator(".cart-list").isVisible());
    await shot("preview");
    await click("Yes, place order");
    await page
      .locator(".tracking")
      .first()
      .waitFor({ timeout: 15000 })
      .catch(async (e) => {
        await shot("unexpected");
        console.log((await page.locator(".messages").innerText()).slice(-500));
        throw e;
      });
    console.log(
      "Initial status",
      await page.locator(".tracking strong").first().innerText(),
    );
    await shot("placed");
    await page
      .getByText("Accepted", { exact: true })
      .waitFor({ timeout: 30000 });
    await click("Cancel order");
    await page.getByText("Cancelled", { exact: true }).first().waitFor();
    await click("Orders");
    await page
      .getByRole("dialog")
      .getByText("Cancelled", { exact: true })
      .waitFor();
    assert.equal(await page.getByText("Reorder my usual").count(), 0);
    await page.keyboard.press("Escape");
    await page.reload({ waitUntil: "networkidle" });
    await page.getByText("Avoid Peanut").waitFor();
    console.log(
      "PASS private browser, profile persistence, preview, chat, SSE, cancellation, history",
    );
  }
} finally {
  await browser.close();
}
