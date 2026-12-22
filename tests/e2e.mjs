import assert from "node:assert/strict";
import fs from "node:fs";
import { preview } from "vite";
import { chromium } from "playwright-core";

const server = await preview({
  preview: { host: "127.0.0.1", port: 4188, strictPort: true },
});

const chromePath =
  process.env.CHROME ||
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";

const browser = await chromium.launch({
  executablePath: chromePath,
  args: ["--no-sandbox"],
});

try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 860 } });
  page.setDefaultTimeout(6000);
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));

  const btn = (name, scope = page) =>
    scope.getByRole("button", { name, exact: true }).first().click();

  await page.goto("http://127.0.0.1:4188/");
  assert.equal(await page.title(), "Folio - Sales Manager");
  assert.equal(await page.getByLabel("Language").inputValue(), "en");
  await page.getByRole("button", { name: "Continue with Google" }).waitFor();
  await btn("Use offline");
  await page.getByLabel("Business name").fill("Odour Elixirs");
  await btn("Create business");

  // First-time Feature Tour pop-up appears once for new users
  await page.getByText(/Welcome to Folio - Sales Manager/).waitFor();
  await btn("Get started");
  await page.getByText(/Welcome to Folio - Sales Manager/).waitFor({ state: "detached" });

  await page.getByRole("heading", { name: "Home" }).waitFor();

  // Add tracked product and Mareva variants (8ml, 6ml, 30ml) without mandatory stock
  await btn("Stock");
  await btn("Add product");
  await page.getByLabel("Product name").fill("Oud Reserve 50ml");
  assert.equal(await page.getByLabel("SKU").inputValue(), "OUD-RES-50ML-01");
  await page.getByLabel("Purchase cost (INR)").fill("450");
  await page.getByLabel("Selling price (INR)").fill("1250");
  await page.getByLabel("Current stock (optional)").fill("20");
  await btn("Save product");
  await page.getByText(/OUD-RES-50ML-01/).waitFor();

  // Add Mareva 8ml without entering stock (non-mandatory)
  await btn("Add product");
  await page.getByLabel("Product name").fill("Mareva");
  await page.getByLabel("Variant (optional)").fill("8ml");
  assert.equal(await page.getByLabel("SKU").inputValue(), "MAR-8ML-01");
  await page.getByLabel("Purchase cost (INR)").fill("150");
  await page.getByLabel("Selling price (INR)").fill("450");
  await btn("Save product");
  await page.getByText(/MAR-8ML-01/).waitFor();
  await page.getByText("Untracked").first().waitFor();

  // Add 6ml and 30ml variants, then remove 6ml cleanly via inline confirmation
  for (const [v, expectedSku] of [
    ["6ml", "MAR-6ML-01"],
    ["30ml", "MAR-30ML-01"],
  ]) {
    await btn("Add product");
    await page.getByLabel("Product name").fill("Mareva");
    await page.getByLabel("Variant (optional)").fill(v);
    assert.equal(await page.getByLabel("SKU").inputValue(), expectedSku);
    await page.getByLabel("Purchase cost (INR)").fill("150");
    await page.getByLabel("Selling price (INR)").fill("450");
    await btn("Save product");
    await page.getByText(new RegExp(expectedSku)).waitFor();
  }

  await page.getByRole("button", { name: "Remove Mareva · 6ml" }).click();
  await btn("Remove");
  await page.getByText(/MAR-6ML-01/).waitFor({ state: "detached" });

  // Record Instagram sale with Customer name and channel costs
  await btn("Sales");
  await btn("New sale");
  const sheet = page.locator('[role="dialog"]');
  await sheet.getByRole("button", { name: /Oud Reserve 50ml/ }).click();
  await sheet
    .getByRole("button", { name: "Increase Oud Reserve 50ml quantity" })
    .click();
  assert.equal(
    await sheet
      .getByLabel("Oud Reserve 50ml quantity", { exact: true })
      .inputValue(),
    "2",
  );
  await sheet
    .getByRole("button", { name: "Decrease Oud Reserve 50ml quantity" })
    .click();
  assert.equal(
    await sheet
      .getByLabel("Oud Reserve 50ml quantity", { exact: true })
      .inputValue(),
    "1",
  );
  await sheet.getByLabel("Sales channel").selectOption("Instagram");
  await sheet.getByLabel("Order reference").fill("IG-501");
  await sheet.getByLabel("Customer name (optional)").fill("Aarav Sharma");
  await sheet.getByLabel("Customer phone (optional)").fill("9876543210");
  await sheet.getByLabel("Courier paid").fill("60");
  await sheet.getByLabel("Platform commission").fill("40");
  await btn("Save sale");
  await page.getByText(/Aarav Sharma/).first().waitFor();

  // Check Home interactive graph & scrub tooltip
  await btn("Home");
  await page.getByText("₹700.00").first().waitFor();
  const box = await page.locator(".chart-stage").boundingBox();
  assert.ok(box && box.width > 120);
  await page.mouse.move(box.x + box.width / 2, box.y + 60);
  await page.locator(".chart-tooltip").waitFor();

  // Dark mode toggle & mobile dock
  await btn("Toggle theme");
  assert.ok(
    await page.evaluate(() =>
      document.documentElement.classList.contains("dark"),
    ),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(".mobile-dock").waitFor();
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );

  // Invoice PDF download & Send to WhatsApp check
  await page.setViewportSize({ width: 1360, height: 860 });
  await page
    .locator(".sidebar")
    .getByRole("button", { name: "Sales" })
    .click();
  await page.locator(".row-item").first().click();
  await page.getByRole("button", { name: "Send to WhatsApp" }).waitFor();
  const pdfDl = page.waitForEvent("download");
  await btn("Invoice PDF");
  const pdfPath = await (await pdfDl).path();
  assert.equal(fs.readFileSync(pdfPath).slice(0, 4).toString(), "%PDF");
  await btn("Close");

  // Purchases tab: Manufacturer account, stock link, paid vs due, & Home dashboard isolation
  await btn("Purchases");
  await page.getByRole("heading", { name: "Purchases" }).waitFor();
  await btn("New purchase");
  const purSheet = page.locator('[role="dialog"]');
  await purSheet.getByLabel("Supplier name (creates account)").fill("Royal Glass Co");
  await purSheet.getByLabel("Supplier type").selectOption("Manufacturer");
  await purSheet.getByRole("button", { name: /Oud Reserve 50ml/ }).click();
  await purSheet
    .getByRole("button", { name: "Increase Oud Reserve 50ml quantity" })
    .click();
  await purSheet.getByLabel("Payment").selectOption("Credit");
  await btn("Save purchase");

  // Open Royal Glass Co supplier account -> verify outstanding balance, edit & settle
  await page.getByRole("button", { name: /Royal Glass Co/ }).click();
  await page.getByText("Outstanding balance").waitFor();
  await btn("Pay balance");
  await btn("Record payment");
  await page.getByText("Settled").first().waitFor();

  // Confirm Stock updated from purchase (20 - 1 sold + 2 purchased = 21)
  await btn("Stock");
  await page.getByText("21 pcs").first().waitFor();

  // Confirm Home dashboard does not clutter with supplier Payable or Royal Glass Co
  await btn("Home");
  assert.equal(await page.getByText("Royal Glass Co").count(), 0);
  assert.equal(await page.getByText("Payable").count(), 0);

  // Edit & Delete a Sale to 7-day Trash and recover it cleanly
  await btn("Sales");
  await page.locator(".row-item").first().click();
  await btn("Edit sale");
  await page.locator('[role="dialog"]').getByLabel("Notes").fill("Updated invoice note");
  await btn("Update sale");
  await page.locator(".row-item").first().click();
  await page.getByText(/Updated invoice note/).waitFor();
  await btn("Delete sale");
  await btn("Confirm move to Trash");
  await page.getByText(/INV-0001 · Aarav Sharma/).first().waitFor({ state: "detached" });
  await page.getByRole("button", { name: /Trash \(/ }).click();
  await page.getByText("7d left").first().waitFor();
  await page.getByRole("button", { name: "Restore" }).first().click();
  await btn("Close");
  await page.getByText(/INV-0001 · Aarav Sharma/).first().waitFor();

  // Slide-left to reveal Delete on a Sale row, delete to Trash, and restore
  const swipeBox = await page.locator(".swipe-content").first().boundingBox();
  assert.ok(swipeBox);
  await page.mouse.move(swipeBox.x + swipeBox.width - 40, swipeBox.y + swipeBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(swipeBox.x + swipeBox.width - 140, swipeBox.y + swipeBox.height / 2, { steps: 6 });
  await page.mouse.up();
  await page.getByRole("button", { name: "Slide delete INV-0001" }).click();
  await page.getByText(/INV-0001 · Aarav Sharma/).first().waitFor({ state: "detached" });
  await page.getByRole("button", { name: /Trash \(/ }).click();
  await page.getByRole("button", { name: "Restore" }).first().click();
  await btn("Close");
  await page.getByText(/INV-0001 · Aarav Sharma/).first().waitFor();

  // Settings: Language, App Lock PIN (4 & 6 digits + reload lock + email reset), & Compact .lgz backup
  await btn("Settings");
  assert.equal(await page.getByLabel("Language").inputValue(), "en");
  await btn("Set PIN");
  await page.getByLabel("Recovery email (for reset)").fill("khatrimkashif@gmail.com");
  await page.getByLabel("New 4-digit PIN").fill("2580");
  await page.getByLabel("Confirm PIN").fill("2580");
  await btn("Enable PIN lock");
  const recBanner = await page.getByText(/Save your PIN Recovery Code:/).textContent();
  const recCode = (recBanner || "").match(/FOLIO-[0-9A-F]{4}-[0-9A-F]{4}/)?.[0] || "";
  assert.ok(recCode.startsWith("FOLIO-"));

  // Reloading web app must ask for PIN again on revisit
  await page.reload();
  await page.getByText("Enter 4-digit PIN").waitFor();
  await btn("Forgot PIN? Reset via email");
  await page.getByLabel("Email Recovery Code").fill(recCode);
  await btn("Verify recovery code");
  await page.getByLabel("PIN length").selectOption("6");
  await page.getByLabel("New 6-digit PIN").fill("123456");
  await page.getByLabel("Confirm PIN").fill("123456");
  await btn("Save new PIN & Unlock");
  await page.getByRole("heading", { name: "Home" }).waitFor();

  // Verify 6-digit PIN lock keypad on Lock now, then unlock & remove cleanly
  await btn("Settings");
  await btn("Lock now");
  await page.getByText("Enter 6-digit PIN").waitFor();
  for (const d of ["1", "2", "3", "4", "5", "6"]) {
    await btn(d);
  }
  await page.getByRole("heading", { name: "Settings" }).waitFor();
  await btn("Remove");
  await page.getByLabel("Enter current 6-digit PIN to remove lock").fill("123456");
  await btn("Confirm remove PIN");
  await page.getByRole("button", { name: "Set PIN" }).waitFor();

  const bakDl = page.waitForEvent("download");
  await btn("Save backup");
  const bakPath = await (await bakDl).path();
  await page.getByLabel("Restore backup").setInputFiles(bakPath);
  await page.getByText(/Restored 1 business/).first().waitFor();

  // App Support tab: Update check, Changelog & Bug Report compose (without company details card)
  await btn("App Support");
  await page.getByRole("heading", { name: "App Updates" }).waitFor();
  assert.equal(await page.getByText("khatrimkashif@gmail.com").count(), 0);
  await btn("Check for updates");
  await page.getByText(/Up to date/).first().waitFor();
  await page.getByLabel("Bug summary").fill("Test layout check");
  await page.getByLabel("What happened?").fill("Checking bug report compose");
  const popupPromise = page.waitForEvent("popup");
  await btn("Send via Gmail");
  const popup = await popupPromise;
  assert.ok(popup.url().includes("mail.google.com") || popup.url().includes("accounts.google.com"));
  await popup.close();

  // Dedicated About tab: Company, Brand ID, GitHub & Designer/Developer details
  await btn("About");
  await page.getByText("Company & Creator Details").waitFor();
  await page.getByText("roviquelabs@gmail.com").first().waitFor();
  await page.getByText("Kashif Khatri").first().waitFor();
  await page.getByText("khatrimkashif@gmail.com").first().waitFor();
  await page.getByText("github.com/roviquelabs").first().waitFor();

  // Log out returns to Welcome screen and allows resuming offline books
  await page.getByRole("button", { name: "Log out" }).first().click();
  await page.getByRole("button", { name: "Continue with Google" }).waitFor();
  await btn("Open offline books");
  await page.getByRole("heading", { name: "Home" }).waitFor();

  assert.deepEqual(pageErrors, []);
  console.log(
    "PASS fresh Ledgerly E2E (Apple-minimal UI, animated graph, Instagram order, PDF, dark/mobile, compact .lgz backup)",
  );
} finally {
  await browser.close();
  await server.close();
}
