/**
 * Every history entry is numbered (`i`) so that a move of any length can be undone and repeated, and
 * remembers the hash it came from (`from`, undefined when there is nothing of ours behind).
 * Only hashes with a random id go there: never names, phones or what was searched.
 */
let at = -1;
let last: string | undefined;

/** Numbers the entries the browser creates by itself: links and addresses typed by hand, also while locked. */
function number() {
  if (typeof history.state?.i !== "number") history.replaceState({ i: location.hash === last ? at : at + 1, from: last }, "");
  at = history.state.i;
  last = location.hash;
}
history.scrollRestoration = "manual"; // the screens put each list where it was
number();
addEventListener("popstate", number); // registered on import, so it runs before anyone reads the entry

const url = (hash: string) => hash || location.pathname;
const moved = () => dispatchEvent(new PopStateEvent("popstate"));

export function go(hash: string) {
  history.pushState(null, "", url(hash));
  moved();
}
export function replace(hash: string) {
  history.replaceState(history.state, "", url(hash));
  moved();
}
/** Goes back if that entry is `hash`; otherwise goes there. */
export const backOr = (hash: string, otherwise: (hash: string) => void) => (history.state?.from === hash ? history.back() : otherwise(hash));
/** Back to wherever they came from, or to `fallback` if the app was opened here. */
export const leave = (fallback: string) => (history.state?.from === undefined ? replace(fallback) : history.back());
