import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
const base = process.argv[2] || "http://127.0.0.1:3081";
mkdirSync("test-results", { recursive: true });
const browser = await chromium.launch({ headless: true });
const errors = [];
const page = async (width) => {
  const p = await browser.newPage({ viewport: { width, height: 844 } });
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(45000);
  return p;
};
const shot = (p, name) =>
  p.screenshot({ path: "test-results/" + name + ".png" });
const click = (p, name) =>
  p.getByRole("button", { name, exact: true }).first().click();
const host = await page(1366),
  guest = await page(390);
try {
  await host.goto(base, { waitUntil: "networkidle" });
  await shot(host, "updated");
  await click(host, "Group order");
  await host
    .getByRole("button", { name: /Chaat Hub 1\b/ })
    .first()
    .click();
  await click(host, "Create invite link");
  const invite = await host.getByLabel("Group invite link").inputValue();
  assert.match(invite, /#group=[A-Za-z0-9_-]{32}$/);
  await host.getByText(/Link ends at/).waitFor();
  await click(host, "Close group");
  await guest.goto(invite, { waitUntil: "networkidle" });
  await guest.getByLabel("Your nickname").fill("Riya");
  await guest.getByLabel("Search the shared menu").fill("Mysore");
  await shot(guest, "join");
  await guest
    .getByRole("button", { name: /D0001$/ })
    .first()
    .click();
  await guest
    .getByText(/Added Mysore/)
    .first()
    .waitFor();
  await shot(guest, "added");
  await host.getByText(/Riya added/).waitFor();
  await shot(host, "host");
  await click(host, "Review cart");
  await click(host, "Yes, place order");
  await host.locator(".tracking").first().waitFor();
  await guest.getByText(/expired or the host/).waitFor();
  await click(guest, "Done");
  await shot(guest, "unshared");
  assert.equal(await guest.locator(".cart-list").count(), 0);
  await click(guest, "Weather picks");
  await guest.locator(".offer").first().waitFor();
  const label = await guest.locator(".model-label").first().innerText();
  console.log("Routing:", label);
  assert.match(label, /LFM/);
  await guest.locator(".weather-credit").first().waitFor();
  await guest.locator(".trace summary").first().click();
  await shot(guest, "weather");
  assert.deepEqual(errors, []);
  console.log(
    "PASS isolated browsers, shared cart, host checkout, automatic link revocation, live weather and model trace",
  );
} catch (error) {
  await shot(host, "group-issue-host");
  await shot(guest, "group-issue-guest");
  console.log(errors);
  throw error;
} finally {
  await browser.close();
}
