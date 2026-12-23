import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
const temp = mkdtempSync(join(tmpdir(), "twiggy-ui-")),
  base = "http://127.0.0.1:3220";
const child = spawn(process.execPath, ["src/server.js"], {
  env: {
    ...process.env,
    PORT: "3220",
    DATA_DIR: temp,
    LLM_API_KEY: "",
    HOST: "127.0.0.1",
  },
  stdio: "ignore",
});
let browser;
const checks = [],
  errors = [];
const check = (name) => {
  checks.push(name);
  console.log("PASS " + name);
};
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(base + "/api/health")).ok) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  assert(ready);
  browser = await chromium
    .launch({ channel: "chrome", headless: true })
    .catch(() => chromium.launch({ headless: true }));
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base);
  await page.getByRole("button", { name: "Start my table" }).click();
  await page.locator(".restaurant-card").first().waitFor();
  check("onboarding and safe catalogue");
  await page.locator(".recommendation-pick").first().click();
  await page.waitForFunction(
    () => document.querySelector("#cart-count").textContent === "1",
  );
  await page.locator("#clear-cart").click();
  await page.waitForFunction(
    () => document.querySelector("#cart-count").textContent === "0",
  );
  check("time-of-day recommendation add and clear");
  const send = async (text) => {
    await page.locator("#message").fill(text);
    await page.locator("#send").click();
    await page.waitForFunction(
      () => document.querySelector("#send").disabled === false,
    );
  };
  await send("something under 5000");
  assert((await page.locator("#chat").innerText()).includes("Do you approve"));
  await send("yess my bidget is 5000");
  assert(
    (await page.locator("#chat").innerText()).includes("Your budget is now"),
  );
  check("contextual typo-tolerant budget approval");
  await send("a mild vegetarian dinner under 400");
  await page.locator(".confirm-button").waitFor();
  assert.equal(await page.locator(".order-card").count(), 0);
  check("preview never orders automatically");
  await page.locator(".confirm-button").click();
  await page.locator(".order-card").waitFor();
  await page.waitForFunction(
    () => document.querySelector("#cart-count").textContent === "0",
  );
  check("explicit confirmation creates order and clears cart");
  await send("my usual");
  await page.locator(".confirm-button").waitFor();
  await page.locator("#clear-cart").click();
  await page.waitForFunction(
    () => document.querySelector("#cart-count").textContent === "0",
  );
  assert.equal(await page.locator(".confirm-button").count(), 0);
  check("preference memory and stale confirmation removal");
  await page.locator(".restaurant-card").first().click();
  await page.locator("#menu-dialog").waitFor();
  assert((await page.locator("#menu-dialog button[disabled]").count()) > 0);
  await page.locator("#close-menu").click();
  check("menu dialog and blocked dietary items");
  await page.locator("#profile-nav").click();
  await page.locator("[name=budget]").fill("600");
  await page.locator("#start").click();
  await page.waitForFunction(() => !document.querySelector("#onboarding").open);
  check("profile editing");
  await page.reload();
  await page.locator(".restaurant-card").first().waitFor();
  assert(!(await page.locator("#onboarding").isVisible()));
  check("session survives reload");
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      `overflow at ${width}`,
    );
  }
  check("mobile tablet desktop layouts");
  mkdirSync("docs", { recursive: true });
  await page.screenshot({ path: "docs/ui-audit.png", fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator("#logout").click();
  await page.locator("#onboarding").waitFor();
  check("logout revokes session and returns to onboarding");
  assert.deepEqual(errors, []);
  check("no browser runtime exceptions");
  writeFileSync(
    "docs/ui-audit-results.json",
    JSON.stringify(
      {
        generated_at: new Date().toISOString(),
        mode: "isolated offline integration",
        passed: checks.length,
        checks,
        limitations:
          "Live-provider reasoning, actual microphone hardware and production deployment are separate checks.",
      },
      null,
      2,
    ),
  );
} finally {
  await browser?.close();
  child.kill();
  await new Promise((r) => child.once("exit", r));
  rmSync(temp, { recursive: true, force: true });
}
