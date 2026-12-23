import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
const browser = await chromium
  .launch({ channel: "chrome", headless: true })
  .catch(() => chromium.launch({ headless: true }));
const page = await browser.newPage({
  viewport: { width: 1512, height: 1100 },
  deviceScaleFactor: 1,
});
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});
try {
  await page.goto(process.env.BROWSER_BASE_URL || "http://localhost:3100");
  await page.getByRole("button", { name: "Start my table" }).click();
  await page.locator(".restaurant-card").first().waitFor();
  await page.locator(".recommendation-pick").first().waitFor();
  await page.screenshot({ path: "docs/desktop.png", fullPage: true });
  await page.locator(".recommendation-pick").first().click();
  await page.waitForFunction(
    () => document.querySelector("#cart-count").textContent === "1",
  );
  await page.locator("#clear-cart").click();
  await page.waitForFunction(
    () => document.querySelector("#cart-count").textContent === "0",
  );
  await page.getByRole("button", { name: "A little comfort food" }).click();
  await page.locator(".confirm-button").waitFor({ timeout: 90000 });
  const total = await page.locator("#total").textContent();
  assert(!total.includes("₹0"));
  await page.getByRole("button", { name: "Yes, place this order" }).click();
  await page.locator(".order-card").waitFor({ timeout: 15000 });
  await page.screenshot({ path: "docs/order-preview.png", fullPage: true });
  assert.equal(await page.locator("#cart-count").textContent(), "0");
  await page.locator("#message").fill("my usual");
  await page.locator("#send").click();
  await page.locator(".confirm-button").waitFor({ timeout: 90000 });
  assert.equal(await page.locator("#cart-count").textContent(), "1");
  await page.screenshot({ path: "docs/preference-memory.png", fullPage: true });
  await page.locator("#clear-cart").click();
  await page.waitForFunction(
    () => document.querySelector("#cart-count").textContent === "0",
  );
  assert.equal(
    await page.locator(".confirm-button").count(),
    0,
    "Cart edits must remove stale confirmation buttons",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "docs/mobile.png", fullPage: true });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
    "Mobile layout must not overflow horizontally",
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS browser: onboarding, catalogue, chat → MCP → preview → yes → order, live cart, time-of-day picks, remembered meals, stale-preview removal, mobile layout.",
  );
} finally {
  await browser.close();
}
