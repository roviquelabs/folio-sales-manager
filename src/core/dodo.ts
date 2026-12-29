import {
  DODO_CREATE_CHECKOUT_URL,
  savePendingDodoOrder,
  type PaidPlanId,
} from "./subscription.ts";

export async function launchDodoCheckout({
  plan,
  email,
  name,
}: {
  plan: PaidPlanId;
  email?: string;
  name?: string;
}): Promise<void> {
  const cleanEmail = (email || "").trim().toLowerCase();
  const cleanName = (name || "").trim();

  const res = await fetch(DODO_CREATE_CHECKOUT_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      plan,
      email: cleanEmail || undefined,
      name: cleanName || undefined,
      returnOrigin:
        typeof window !== "undefined" ? window.location.origin : undefined,
    }),
  });

  const ct = res.headers.get("content-type") || "";
  if (!ct.includes("application/json")) {
    throw new Error(
      "Dodo Payments checkout is available on the live Vercel deployment.",
    );
  }
  const data = (await res.json()) as {
    checkoutUrl?: string;
    sessionId?: string;
    error?: string;
  };
  if (!res.ok || !data.checkoutUrl) {
    throw new Error(data.error || "Could not start Dodo Payments checkout.");
  }

  savePendingDodoOrder({
    sessionId: data.sessionId || "",
    plan,
    email: cleanEmail || undefined,
    createdAt: new Date().toISOString(),
  });

  window.location.href = data.checkoutUrl;
}
