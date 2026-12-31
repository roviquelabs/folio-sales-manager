export const PRIMARY_MOBILE_TABS = [
  "Home",
  "Sales",
  "Purchases",
  "Stock",
  "More",
] as const;

export type PrimaryMobileTab = (typeof PRIMARY_MOBILE_TABS)[number];

export type SwipeConfig = {
  minDistancePx?: number;
  minFlickDistancePx?: number;
  minFlickVelocityPxPerMs?: number;
  dominanceRatio?: number;
  maxDurationMs?: number;
};

export type SwipeSample = {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  durationMs: number;
  cancelled?: boolean;
};

/**
 * Evaluates a touch gesture and returns -1 (previous tab / swipe right),
 * +1 (next tab / swipe left), or 0 (ignore gesture).
 * Supports both short intentional drags (~38px+) and quick flicks (~22px+ at >=0.45px/ms).
 */
export function resolveSwipeDirection(
  sample: SwipeSample,
  config: SwipeConfig = {},
): -1 | 0 | 1 {
  if (sample.cancelled) return 0;
  const minDistancePx = config.minDistancePx ?? 38;
  const minFlickDistancePx = config.minFlickDistancePx ?? 22;
  const minFlickVelocity = config.minFlickVelocityPxPerMs ?? 0.45;
  const dominanceRatio = config.dominanceRatio ?? 1.3;
  const maxDurationMs = config.maxDurationMs ?? 700;

  if (sample.durationMs <= 0 || sample.durationMs > maxDurationMs) return 0;

  const dx = sample.endX - sample.startX;
  const dy = sample.endY - sample.startY;
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);

  if (absX < absY * dominanceRatio) return 0;

  const velocity = absX / sample.durationMs;
  const isDistanceSwipe = absX >= minDistancePx;
  const isVelocityFlick = absX >= minFlickDistancePx && velocity >= minFlickVelocity;
  if (!isDistanceSwipe && !isVelocityFlick) return 0;

  // Swipe left (dx < 0) moves to next tab (+1); swipe right moves to previous (-1)
  return dx < 0 ? 1 : -1;
}

/**
 * Returns the next/previous primary mobile tab without wrapping past ends.
 */
export function stepPrimaryTab(
  current: PrimaryMobileTab,
  direction: -1 | 0 | 1,
): PrimaryMobileTab {
  if (direction === 0) return current;
  const idx = PRIMARY_MOBILE_TABS.indexOf(current);
  if (idx === -1) return current;
  const nextIdx = idx + direction;
  if (nextIdx < 0 || nextIdx >= PRIMARY_MOBILE_TABS.length) return current;
  return PRIMARY_MOBILE_TABS[nextIdx];
}

const INTERACTIVE_TAGS = new Set([
  "INPUT",
  "TEXTAREA",
  "SELECT",
  "OPTION",
  "BUTTON",
  "LABEL",
]);

/**
 * Returns true if the touch started inside an interactive form control,
 * contenteditable element, slider, or nested horizontally scrollable region.
 */
export function shouldIgnoreSwipeTarget(target: EventTarget | null): boolean {
  if (!target || typeof (target as HTMLElement).tagName !== "string") return false;
  let el = target as HTMLElement | null;
  while (el) {
    if (INTERACTIVE_TAGS.has(el.tagName)) return true;
    if (el.isContentEditable) return true;
    const role = el.getAttribute?.("role");
    if (role === "dialog" || role === "slider" || role === "tablist") return true;
    if (el.dataset?.noSwipe === "true" || el.dataset?.noPageSwipe === "true") return true;
    if (
      el.classList?.contains("hc-chips") ||
      el.classList?.contains("channel-scroll") ||
      el.classList?.contains("responsive-table-wrap") ||
      el.classList?.contains("swipe-row") ||
      el.classList?.contains("segmented")
    ) {
      return true;
    }
    // Dynamically respect any horizontally scrollable ancestor
    if (
      typeof el.scrollWidth === "number" &&
      typeof el.clientWidth === "number" &&
      el.scrollWidth > el.clientWidth + 2 &&
      typeof window !== "undefined" &&
      typeof window.getComputedStyle === "function"
    ) {
      const ox = window.getComputedStyle(el).overflowX;
      if (ox === "auto" || ox === "scroll") return true;
    }
    el = el.parentElement;
  }
  return false;
}
