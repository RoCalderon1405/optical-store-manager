import { useCallback, useEffect, useState } from "react";

/**
 * What `read` brings, read again when it changes: give it through `useCallback`. An answer to an earlier `read` is
 * not shown, so figures are never those of another period.
 */
export function useRead<T>(read: () => Promise<T>) {
  const [result, setResult] = useState<{ read: () => Promise<T>; data?: T }>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    void read().then((data) => { if (live) setResult({ read, data }); }, () => { if (live) setResult({ read }); });
    return () => { live = false; };
  }, [read, attempt]);

  const current = result?.read === read ? result : undefined;
  return {
    data: current?.data,
    failed: !!current && current.data === undefined,
    retry: useCallback(() => { setResult(undefined); setAttempt((n) => n + 1); }, []),
  };
}
