/**
 * A list beside its detail (`list-detail.css`): from 980px both stay; below that each one is a page.
 * Keeps the focus, the place in the list and how many rows are drawn.
 */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

const wideQuery = window.matchMedia("(min-width: 980px)");
const onWideChange = (changed: () => void) => {
  wideQuery.addEventListener("change", changed);
  return () => wideQuery.removeEventListener("change", changed);
};

/** Rows drawn at a time: all 5,000 took over a second on a slowed processor. */
export const PAGE = 100;

export function useListDetail({ ready, page, id, form, atList, keepsList, base, index }: {
  /** The list has been read. */
  ready: boolean;
  page: string;
  id?: string;
  /** Changes when the detail becomes another form. */
  form: string;
  /** On a phone, the list is the page. */
  atList: boolean;
  /** On desktop the focus may stay in the list here. */
  keepsList: boolean;
  /** The address of a row without its id. */
  base: string;
  /** Where the open one is among the rows; -1 if it is not. */
  index: number;
}) {
  const wide = useSyncExternalStore(onWideChange, () => wideQuery.matches);
  const [limit, setLimit] = useState(PAGE);
  const panel = useRef<HTMLElement>(null);
  const detail = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  /** Where the list was on a phone, and what was last opened from it. */
  const place = useRef(0);
  const opened = useRef<string>(undefined);

  useEffect(() => {
    const scrolled = () => { if (!wideQuery.matches && !panel.current?.hidden) place.current = window.scrollY; };
    addEventListener("scroll", scrolled);
    return () => removeEventListener("scroll", scrolled);
  }, []);

  // The open one is drawn even if it is further down.
  const shown = Math.max(limit, index + 1);
  // Opening one further down leaves the list drawn that far, so its row is there to go back to.
  const view = ready ? `${page}-${id}-${form}` : "";
  const [drawnFor, setDrawnFor] = useState("");
  if (view !== drawnFor) {
    setDrawnFor(view);
    if (view && id && shown > limit) setLimit(shown);
  }

  // Each page change moves the focus to its heading, without taking it from the search or the list.
  useLayoutEffect(() => {
    if (!ready) return;
    const active = document.activeElement;
    const inList = !!active && !!panel.current?.contains(active) && (active === search.current || active.matches(".results a"));
    const link = opened.current ? panel.current?.querySelector<HTMLElement>(`a[href="${base}${opened.current}"]`) : null;
    if (id) opened.current = id;
    // Asked here and not taken from `wide`: resizing is not a page change.
    const wide = wideQuery.matches;
    // Opening from a link or an address must also show it in the list.
    if (wide && id) panel.current?.querySelector(".results [aria-current]")?.scrollIntoView({ block: "nearest" });
    if (wide && inList && keepsList) return;
    if (atList) {
      if (wide) return search.current?.focus();
      window.scrollTo(0, place.current);
      (link ?? panel.current?.querySelector<HTMLElement>("h1"))?.focus({ preventScroll: true });
    } else {
      window.scrollTo(0, 0);
      detail.current?.querySelector("h1")?.focus({ preventScroll: true });
    }
  }, [ready, page, id, form, atList, keepsList, base]);

  return { wide, panel, detail, search, shown, more: () => setLimit(shown + PAGE), restart: () => setLimit(PAGE) };
}
