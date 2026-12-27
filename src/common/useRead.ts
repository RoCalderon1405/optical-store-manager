import { useCallback, useEffect, useState } from "react";

/**
 * What `read` brings, read again when it changes: give it through `useCallback`. An answer to an earlier `read` is
 * not shown, so figures are never those of another period, unless both are of the same `subject`: then what is
 * there stays while it is read again, and the page does not move.
 */
export function useRead<T>(read: () => Promise<T>, subject: unknown = read) {
  const [result, setResult] = useState<{ subject: unknown; data?: T }>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    void read().then((data) => { if (live) setResult({ subject, data }); }, () => { if (live) setResult({ subject }); });
    return () => { live = false; };
  }, [read, subject, attempt]);

  const current = result && result.subject === subject ? result : undefined;
  return {
    data: current?.data,
    failed: !!current && current.data === undefined,
    retry: useCallback(() => { setResult(undefined); setAttempt((n) => n + 1); }, []),
  };
}
