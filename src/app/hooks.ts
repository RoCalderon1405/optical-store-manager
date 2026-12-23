import { useCallback, useEffect, useState } from "react";
import { api, mensajeDe } from "./api";

/** Loads a GET path. Discards stale responses if the path changes before they arrive. */
export function useData<T>(path: string) {
  const [state, setState] = useState<{ path: string; data?: T; error?: string }>({ path });
  const [round, setRound] = useState(0);
  useEffect(() => {
    let current = true;
    api<T>(path).then(
      (data) => current && setState({ path, data }),
      (e) => current && setState({ path, error: mensajeDe(e) }),
    );
    return () => { current = false; };
  }, [path, round]);
  const reload = useCallback(() => setRound((v) => v + 1), []);
  return { data: state.data, error: state.error, reload };
}

/** Submits a form: blocks double clicks and keeps the error. */
export function useSubmit() {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const submit = async (action: () => Promise<void>) => {
    if (submitting) return;
    setSubmitting(true);
    setError("");
    try { await action(); } catch (e) { setError(mensajeDe(e)); } finally { setSubmitting(false); }
  };
  return { submitting, error, submit };
}
