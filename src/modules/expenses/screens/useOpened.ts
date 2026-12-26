/** A form that corrects something stored: what it opened, what is typed, and what to do when they are no longer the same. */
import { useState } from "react";
import { keepTyped } from "../../../common/form";
import { StaleError } from "../../../shared/stale";

export function useOpened<Stored, Typed extends object>({ current, data, typed, blank, read, onRead }: {
  /** As the list has it now; absent when creating. */
  current: Stored | undefined;
  data: (stored: Stored) => string;
  typed: (stored: Stored) => Typed;
  blank: () => Typed;
  /** What is stored now; undefined if it cannot be read. */
  read: (opened: Stored) => Promise<Stored | undefined>;
  onRead: () => Promise<void>;
}) {
  // As it was when the form opened: what the save is checked against.
  const [opened, setOpened] = useState(current);
  const [initial, setInitial] = useState(() => (current ? typed(current) : blank()));
  const [draft, setDraft] = useState(initial);
  const [stale, setStale] = useState<{ message: string; now: Stored }>();
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);

  // A merge brought another version and nothing was typed: the form shows it.
  if (!dirty && current && opened && data(current) !== data(opened)) {
    setOpened(current);
    setInitial(typed(current));
    setDraft(typed(current));
  }

  /** Answers a refused save. What was typed stays; what was not touched takes what is stored now. */
  async function refused(e: unknown) {
    if (!(e instanceof StaleError) || !opened) return false;
    const now = await read(opened).catch(() => undefined);
    if (!now) return false;
    setDraft((d) => keepTyped(d, typed(opened), typed(now)));
    setInitial(typed(now));
    setOpened(now);
    setStale({ message: e.message, now });
    await onRead();
    return true;
  }

  return { opened, draft, setDraft, dirty, stale, forget: () => setStale(undefined), refused };
}
