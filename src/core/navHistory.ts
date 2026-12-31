export type NavRoute =
  | "Home"
  | "Sales"
  | "Purchases"
  | "Stock"
  | "Money"
  | "Settings"
  | "Support"
  | "About"
  | "More";

const MAX_HISTORY = 24;

/**
 * Pushes a route onto the navigation history stack without adding
 * duplicate consecutive entries or exceeding MAX_HISTORY.
 */
export function pushNavRoute(
  stack: readonly NavRoute[],
  current: NavRoute,
  next: NavRoute,
): NavRoute[] {
  if (next === current) return [...stack];
  const last = stack[stack.length - 1];
  const base = last === current ? stack : [...stack, current];
  return base.length > MAX_HISTORY ? base.slice(base.length - MAX_HISTORY) : [...base];
}

/**
 * Pops the previous route from the navigation stack.
 * Safely falls back to "Home" when the stack is empty.
 */
export function popNavRoute(
  stack: readonly NavRoute[],
): { previous: NavRoute; stack: NavRoute[] } {
  if (!stack.length) {
    return { previous: "Home", stack: [] };
  }
  const nextStack = stack.slice(0, -1);
  return { previous: stack[stack.length - 1], stack: nextStack };
}
