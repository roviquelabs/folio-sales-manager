import {
  CASHFREE_CREATE_ORDER_URL,
  getCashfreeCheckoutInfo,
  savePendingCashfreeOrder,
  type PaidPlanId,
} from "./subscription.ts";

type CashfreeInstance = {
  checkout: (options: {
    paymentSessionId: string;
    redirectTarget?: "_self" | "_blank" | "_top" | "_modal";
  }) => Promise<{ error?: { message?: string }; redirect?: boolean }>;
};

type CashfreeConstructor = (options: {
  mode: "sandbox" | "production";
}) => CashfreeInstance;

let sdkPromise: Promise<CashfreeConstructor> | null = null;

function loadCashfreeJs(): Promise<CashfreeConstructor> {
  const w = window as Window & { Cashfree?: CashfreeConstructor };
  if (w.Cashfree) return Promise.resolve(w.Cashfree);
  if (sdkPromise) return sdkPromise;

  sdkPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-cashfree-sdk="v3"]',
    );
    if (existing) {
      existing.addEventListener("load", () => {
        if (w.Cashfree) resolve(w.Cashfree);
        else reject(new Error("Cashfree SDK failed to initialize."));
      });
      existing.addEventListener("error", () => {
        sdkPromise = null;
        reject(new Error("Could not load Cashfree checkout script."));
      });
      return;
    }

    const script = document.createElement("script");
    script.src = "https://sdk.cashfree.com/js/v3/cashfree.js";
    script.async = true;
    script.dataset.cashfreeSdk = "v3";
    script.onload = () => {
      if (w.Cashfree) resolve(w.Cashfree);
      else reject(new Error("Cashfree SDK failed to initialize."));
    };
    script.onerror = () => {
      sdkPromise = null;
      reject(new Error("Could not load Cashfree payment gateway."));
    };
    document.head.appendChild(script);
  });

  return sdkPromise;
}

function isNativeAppShell(): boolean {
  if (typeof window === "undefined") return false;
  const cap = (
    window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }
  ).Capacitor;
  return cap?.isNativePlatform?.() === true;
}

export type CheckoutLaunchResult = {
  launched: "gateway" | "payment-link";
  orderId?: string;
};

/**
 * Creates a server-verified Cashfree order on Vercel (/api/cashfree-create-order)
 * and immediately opens the Cashfree Payment Gateway UI. Falls back to static
 * Cashfree payment links if configured when running without serverless routes.
 */
export async function launchCashfreeCheckout(options: {
  plan: PaidPlanId;
  email?: string;
  phone?: string;
  name?: string;
  createOrderUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<CheckoutLaunchResult> {
  const endpoint = (options.createOrderUrl ?? CASHFREE_CREATE_ORDER_URL).trim();
  const fetcher = options.fetchImpl || globalThis.fetch;

  let serverErr = "";
  if (endpoint && fetcher) {
    try {
      const res = await fetcher(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          plan: options.plan,
          email: options.email?.trim() || undefined,
          phone: options.phone?.trim() || undefined,
          name: options.name?.trim() || undefined,
          returnOrigin:
            typeof window !== "undefined" &&
            /^https?:\/\//.test(window.location.origin)
              ? window.location.origin
              : undefined,
        }),
      });

      const contentType = res.headers.get("content-type") || "";
      if (res.ok && contentType.includes("application/json")) {
        const data = (await res.json()) as {
          orderId?: string;
          paymentSessionId?: string;
          mode?: "sandbox" | "production";
          error?: string;
        };
        if (data.paymentSessionId && data.orderId) {
          savePendingCashfreeOrder({
            orderId: data.orderId,
            plan: options.plan,
            email: options.email?.trim() || undefined,
            createdAt: new Date().toISOString(),
          });
          const Cashfree = await loadCashfreeJs();
          const cf = Cashfree({ mode: data.mode || "production" });
          const out = await cf.checkout({
            paymentSessionId: data.paymentSessionId,
            redirectTarget: isNativeAppShell() ? "_blank" : "_self",
          });
          if (out?.error?.message) {
            throw new Error(out.error.message);
          }
          return { launched: "gateway", orderId: data.orderId };
        }
        if (data.error) serverErr = data.error;
      } else if (contentType.includes("application/json")) {
        const data = (await res.json()) as { error?: string };
        if (data?.error) serverErr = data.error;
      }
    } catch (ex) {
      serverErr = (ex as Error).message || "Could not start Cashfree checkout.";
    }
  }

  // Fallback to static Cashfree Payment Link if configured
  const fallback = getCashfreeCheckoutInfo(options.plan, {
    email: options.email,
    businessName: options.name,
  });
  if (fallback.configured) {
    if (typeof window !== "undefined") {
      window.open(fallback.url, "_blank", "noopener,noreferrer");
    }
    return { launched: "payment-link" };
  }

  throw new Error(
    serverErr ||
      "Cashfree gateway is not configured yet. Add CASHFREE_APP_ID & CASHFREE_SECRET_KEY in Vercel Environment Variables.",
  );
}
