import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-expect-error plain JS server module
import { fulfilOrder } from "../api/_fulfil.js";
// @ts-expect-error plain JS server module
import { getAllUsers } from "../api/_store.js";
// @ts-expect-error plain JS server module
import webhook from "../api/cashfree-webhook.js";

const { privateKey } = await crypto.subtle.generateKey(
  { name: "ECDSA", namedCurve: "P-256" },
  true,
  ["sign", "verify"],
);
process.env.FOLIO_LICENSE_PRIVATE_JWK = JSON.stringify(
  await crypto.subtle.exportKey("jwk", privateKey),
);

const order = (email: string) => ({
  order_status: "PAID",
  order_amount: 199,
  customer_details: { customer_email: email },
});

test("one payment extends the buyer's plan only once", async () => {
  await fulfilOrder(order("buyer@example.com"), "folio_1m_1_aaaaaa");
  await fulfilOrder(order("buyer@example.com"), "folio_1m_1_aaaaaa");
  const { users } = await getAllUsers();
  const buyer = users.find((u: { email: string }) => u.email === "buyer@example.com");
  assert.equal(buyer.amountPaidInr, 199);
});

test("an order without an email cannot be reused", async () => {
  const id = "folio_1m_2_bbbbbb";
  assert.equal((await fulfilOrder(order("billing@roviquelabs.com"), id)).paid, true);
  assert.equal((await fulfilOrder(order("billing@roviquelabs.com"), id)).paid, false);
});

test("unsigned webhook is rejected", async () => {
  process.env.CASHFREE_APP_ID = "id";
  process.env.CASHFREE_SECRET_KEY = "secret";
  let code = 0;
  const res = { status: (c: number) => ((code = c), res), json: () => res };
  await webhook({ method: "POST", headers: {}, body: {} }, res);
  assert.equal(code, 401);
});
