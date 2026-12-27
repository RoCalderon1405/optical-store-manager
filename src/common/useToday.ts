import { useSyncExternalStore } from "react";
import { today } from "./dates";

/** Looks once a minute, and on coming back to the page. */
function subscribe(check: () => void) {
  const timer = setInterval(check, 60_000);
  window.addEventListener("focus", check);
  document.addEventListener("visibilitychange", check);
  return () => {
    clearInterval(timer);
    window.removeEventListener("focus", check);
    document.removeEventListener("visibilitychange", check);
  };
}

/** `today()` for a screen that stays open: it renders again when the store's date changes, and only then. */
export const useToday = () => useSyncExternalStore(subscribe, today);
