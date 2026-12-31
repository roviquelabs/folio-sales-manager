import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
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
  await page.getByText(/7-day free trial/).waitFor();
  await btn("Guest mode");
  await page.getByLabel("Business name").fill("Odour Elixirs");
  await btn("Create business");

  // First-time 7-Day Free Trial + Interactive Walkthrough (Next, Previous, Skip)
  await page.getByText(/Welcome to Folio - Sales Manager/).waitFor();
  await page.getByText(/7-Day Free Trial/).waitFor();
  await btn("Next");
  await page.getByText(/Step 2 · Stock/).waitFor();
  await btn("Previous");
  await page.getByText(/Step 1 · Home Dashboard/).waitFor();
  await btn("Skip");
  await page.getByText(/Welcome to Folio - Sales Manager/).waitFor({ state: "detached" });

  await page.getByRole("heading", { name: "Home" }).waitFor();
  await page.locator(".trial-strip").getByText(/days left/).waitFor();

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
  await sheet.getByLabel("Customer name", { exact: true }).fill("Aarav Sharma");
  await sheet.getByLabel("Customer phone (optional)").fill("9876543210");
  await sheet.getByRole("button", { name: /Shipping & Other cost/ }).click();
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

  // Customer accounts: unique Customer ID, phone/ID search, credit settlement, & duplicate name prompt
  await btn("Customers");
  await page.getByText("CUST-AAR-01").first().waitFor();
  await page.getByLabel("Search customers").fill("9876543210");
  await page.getByText("CUST-AAR-01").first().waitFor();
  await page.getByLabel("Search customers").fill("");
  await page.getByRole("button", { name: /Aarav Sharma/ }).first().click();
  await page.getByText("Paid · Settled").waitFor();
  await btn("New sale for Aarav Sharma");
  const custSaleSheet = page.locator('[role="dialog"]');
  await custSaleSheet.getByRole("button", { name: /Mareva · 8ml/ }).click();
  await custSaleSheet.getByLabel("Payment").selectOption("Credit");
  await btn("Save sale");
  await page.getByText(/Due ₹450.00/).waitFor();
  await btn("Record payment");
  await btn("Save payment");
  await page.getByText("Paid · Settled").waitFor();
  await btn("All customers");

  // Typing a new product name inside Sale opens Quick Add Product popup & adds straight to sale
  await page.getByRole("group", { name: "Sales view" }).getByRole("button", { name: "Sales" }).click();
  await btn("New sale");
  const dupSheet = page.locator('[role="dialog"]').first();
  await dupSheet.getByLabel("Add items").fill("Velvet Musk");
  await dupSheet.getByRole("button", { name: /Add "Velvet Musk" as product/ }).click();
  const quickDlg = page.getByRole("dialog", { name: "Quick add product" });
  await quickDlg.getByLabel(/Purchase cost/).fill("120");
  await quickDlg.getByLabel(/Selling price/).fill("350");
  await quickDlg.getByRole("button", { name: "Save & add to sale" }).click();
  await dupSheet.getByLabel("Velvet Musk quantity", { exact: true }).waitFor();
  await dupSheet.getByLabel("Customer name", { exact: true }).fill("Aarav Sharma");
  await btn("Save sale");
  await dupSheet.getByText(/Customer "Aarav Sharma" already exists/).waitFor();
  await dupSheet.getByRole("button", { name: /Create new \(CUST-AAR-02\)/ }).click();
  await btn("Customers");
  await page.getByText("CUST-AAR-02").first().waitFor();
  await page.getByRole("group", { name: "Sales view" }).getByRole("button", { name: "Sales" }).click();

  const inv1Re = /INV-(?:[A-Z0-9]{2,6}-)?0001/;
  await page.locator(".row-item", { hasText: inv1Re }).first().click();
  await btn("Edit sale");
  await page.locator('[role="dialog"]').getByLabel("Notes").fill("Updated invoice note");
  await btn("Update sale");
  await page.locator(".row-item", { hasText: inv1Re }).first().click();
  await page.getByText(/Updated invoice note/).waitFor();
  await btn("Delete sale");
  await btn("Confirm move to Trash");
  await page.getByText(/INV-(?:[A-Z0-9]{2,6}-)?0001 · Aarav Sharma/).first().waitFor({ state: "detached" });
  await page.getByRole("button", { name: /Trash \(/ }).click();
  await page.getByText("7d left").first().waitFor();
  await page.getByRole("button", { name: "Restore" }).first().click();
  await btn("Close");
  await page.getByText(/INV-(?:[A-Z0-9]{2,6}-)?0001 · Aarav Sharma/).first().waitFor();

  // Slide-left to reveal Delete on a Sale row, delete to Trash, and restore
  const swipeBox = await page.locator(".swipe-content", { hasText: inv1Re }).first().boundingBox();
  assert.ok(swipeBox);
  await page.mouse.move(swipeBox.x + swipeBox.width - 40, swipeBox.y + swipeBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(swipeBox.x + swipeBox.width - 140, swipeBox.y + swipeBox.height / 2, { steps: 6 });
  await page.mouse.up();
  await page.getByRole("button", { name: /Slide delete INV-(?:[A-Z0-9]{2,6}-)?0001/ }).click();
  await page.getByText(/INV-(?:[A-Z0-9]{2,6}-)?0001 · Aarav Sharma/).first().waitFor({ state: "detached" });
  await page.getByRole("button", { name: /Trash \(/ }).click();
  await page.getByRole("button", { name: "Restore" }).first().click();
  await btn("Close");
  await page.getByText(/INV-(?:[A-Z0-9]{2,6}-)?0001 · Aarav Sharma/).first().waitFor();

  // Settings: Subscription & Plan (7-day trial, Monthly ₹249, Yearly ₹1,999) + SaaS Upgrade Modal + Language + PIN + Backup
  await btn("Settings");
  await page.getByText(/7-day Free Trial/).first().waitFor();
  await page.getByText("₹249").first().waitFor();
  await page.getByText("₹1,999").first().waitFor();
  await btn("Upgrade via Dodo Payments");
  await page.getByRole("heading", { name: "Upgrade your workspace" }).waitFor();
  await page.getByRole("button", { name: /Continue to Dodo Payments/ }).waitFor();
  await page.getByRole("button", { name: "Close plans" }).click();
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

  // Business logo auto-shrinks large uploaded images to save storage
  await btn("Edit business");
  const bigPngUrl = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 1600;
    c.height = 800;
    const ctx = c.getContext("2d");
    const grad = ctx.createLinearGradient(0, 0, 1600, 800);
    grad.addColorStop(0, "#0a84ff");
    grad.addColorStop(1, "#30d158");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1600, 800);
    return c.toDataURL("image/png");
  });
  const bigPngBuf = Buffer.from(bigPngUrl.split(",")[1], "base64");
  const profileSheet = page.locator('[role="dialog"]');
  await profileSheet.locator('input[type="file"]').first().setInputFiles({
    name: "big-logo.png",
    mimeType: "image/png",
    buffer: bigPngBuf,
  });
  await profileSheet.getByAltText("Business logo preview").waitFor();
  const shrunkSrc = await profileSheet
    .getByAltText("Business logo preview")
    .getAttribute("src");
  assert.ok(shrunkSrc && shrunkSrc.length < bigPngUrl.length);
  await profileSheet.getByRole("button", { name: "Remove" }).click();
  await profileSheet.getByRole("button", { name: "Close" }).click();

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
  await page.getByRole("button", { name: /Report a Bug or Feedback/ }).click();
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

  // Log out returns to Welcome screen and allows resuming guest books
  await page.getByRole("button", { name: "Log out" }).first().click();
  await page.getByRole("button", { name: "Continue with Google" }).waitFor();
  await btn("Continue as guest");
  await page.getByRole("heading", { name: "Home" }).waitFor();

  // Mobile responsive check (360x780): top trial pill + NO floating global FAB + 5-tab dock + zero overflow
  await page.setViewportSize({ width: 360, height: 780 });
  await page.locator(".trial-strip").getByText(/days left/).waitFor();
  assert.equal(await page.locator(".mobile-fab").count(), 1);
  const fabBox = await page.locator(".mobile-fab").boundingBox();
  const dockBox = await page.locator(".mobile-dock").boundingBox();
  assert.ok(fabBox && dockBox && fabBox.y + fabBox.height <= dockBox.y, "mobile FAB overlaps dock");
  const dockLabels = await page.locator(".mobile-dock button span").allTextContents();
  assert.deepEqual(dockLabels, ["Home", "Sales", "Purchases", "Stock", "More"]);
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    true,
  );
  await page.locator(".mobile-dock button", { hasText: "More" }).click();
  await page.locator('[role="dialog"]').getByRole("button", { name: /Money/ }).click();
  await page.getByRole("heading", { name: "Money" }).waitFor();
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    true,
  );

  // Full Paywall Lock check after 7-day trial expires (with Emergency Backup Export)
  await page.evaluate(() => {
    const raw = window.localStorage.getItem("folioSub:local");
    const rec = raw ? JSON.parse(raw) : { scope: "local", plan: "trial" };
    rec.trialEndsAt = new Date(Date.now() - 60_000).toISOString();
    rec.activeUntil = undefined;
    window.localStorage.setItem("folioSub:local", JSON.stringify(rec));
  });
  await page.reload();
  await page.getByRole("heading", { name: "Your Free Trial Has Ended" }).waitFor();
  await page.getByRole("button", { name: "Export Backup (.lgz)" }).waitFor();
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    true,
  );

  // Admin Portal route (/admin) renders passkey gate cleanly without errors
  await page.goto("http://127.0.0.1:4188/admin");
  await page.getByRole("heading", { name: "Owner Admin Portal" }).waitFor();
  await page.getByLabel("Admin Passkey").waitFor();

  // Public Privacy & Terms routes render cleanly for Google & Dodo Payments verification
  await page.goto("http://127.0.0.1:4188/privacy");
  await page.getByRole("heading", { name: "Privacy Policy" }).waitFor();
  await page.goto("http://127.0.0.1:4188/terms");
  await page.getByRole("heading", { name: /Terms of Service/ }).waitFor();

  assert.deepEqual(pageErrors, []);
  console.log(
    "PASS fresh Folio - Sales Manager E2E (Apple-minimal UI, shadcn graph, customer accounts, PDF, dark/mobile, compact .lgz backup)",
  );
} finally {
  await browser.close();
  await server.close();
}
