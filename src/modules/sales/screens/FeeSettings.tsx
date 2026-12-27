/** The commission of each payment method, in Configuración. */
import { Form } from "@base-ui/react/form";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../../../common/Button";
import { Field } from "../../../common/Field";
import { StaleNotice } from "../../../common/StaleNotice";
import { notify } from "../../../common/Toast";
import type { Database } from "../../../core/database/connection";
import { typedPesos } from "../../../shared/money";
import { StaleError } from "../../../shared/stale";
import { FEE_METHODS, type Fees, feesSchema, METHODS } from "../domain";
import { readFees, saveFees } from "../use-cases";
import { cents, errorsOf, useSave } from "../../../common/form";
import "./sales.css";

/** A percentage with two decimals is written like money: 2.5 is 250 basis points. */
type Typed = Record<keyof Fees, string>;
const typed = (fees: Fees) => Object.fromEntries(METHODS.map((m) => [m, fees[m] ? typedPesos(fees[m]) : ""])) as Typed;
const same = (a: Typed, b: Typed) => METHODS.every((m) => a[m] === b[m]);

function FeesForm({ database, stored, onDirty }: { database: Database; stored: Fees; onDirty: (dirty: boolean) => void }) {
  /** What the form was filled with: what a save is checked against. */
  const [base, setBase] = useState(stored);
  const [draft, setDraft] = useState(() => typed(stored));
  const [stale, setStale] = useState<{ message: string; now: Fees }>();
  const form = useRef<HTMLFormElement>(null);
  const dirty = !same(draft, typed(base));
  const { errors, setErrors, failed, saving, clear, run } = useSave(form, dirty, onDirty, true);
  const [seen, setSeen] = useState(stored);
  // A merge can change them with this open: an untouched form takes the new ones.
  if (seen !== stored) {
    setSeen(stored);
    if (!dirty) { setBase(stored); setDraft(typed(stored)); }
  }

  async function save() {
    const fees = Object.fromEntries(METHODS.map((m) => [m, cents(draft[m]) ?? 0])) as Fees;
    const found = errorsOf(feesSchema.safeParse(fees).error);
    if (Object.keys(found).length) return setErrors(found);
    setStale(undefined);
    await run(async () => {
      const next = await saveFees(database, base, fees);
      setBase(next);
      setDraft(typed(next));
      notify("Comisiones guardadas");
    }, async (e) => {
      if (!(e instanceof StaleError)) return false;
      const now = await readFees(database).catch(() => undefined);
      if (!now) return false;
      // Seen now: saving again writes over it knowingly. What was typed stays.
      setStale({ message: e.message, now });
      setBase(now);
      return true;
    });
  }

  return (
    <Form ref={form} errors={errors} onFormSubmit={save} onChange={clear}>
      {FEE_METHODS.map((m) => (
        <Field key={m} name={m} label={`${m} (%)`} inputMode="decimal" autoComplete="off" placeholder="0" value={draft[m]} onChange={(e) => setDraft((d) => ({ ...d, [m]: e.target.value }))} />
      ))}
      {failed && <p role="alert" className="ui-error mt-4">{failed}</p>}
      {stale && (
        <StaleNotice message={stale.message}>
          <ul>{FEE_METHODS.map((m) => <li key={m}>{m}: <b>{stale.now[m] / 100} %</b></li>)}</ul>
        </StaleNotice>
      )}
      <Button type="submit" className="mt-4 w-full" disabled={saving}>{saving ? "Guardando…" : "Guardar comisiones"}</Button>
    </Form>
  );
}

export function FeeSettings({ database, version, onDirty }: { database: Database; version: number; onDirty: (dirty: boolean) => void }) {
  const [fees, setFees] = useState<Fees | "failed">();
  const load = useCallback(() => readFees(database).then(setFees, () => setFees("failed")), [database]);
  useEffect(() => { void load(); }, [load, version]);

  return (
    <section className="fees" aria-labelledby="fees">
      <h2 id="fees">Comisiones por método de pago</h2>
      <p className="ui-hint">Lo que te cobra la terminal o el banco. Solo se aplica a los cobros que registres desde ahora.</p>
      {fees === "failed" ? (
        <>
          <p role="alert">No se pudieron leer las comisiones.</p>
          <Button onClick={() => { setFees(undefined); void load(); }}>Reintentar</Button>
        </>
      ) : !fees ? <p role="status">Cargando…</p> : <FeesForm database={database} stored={fees} onDirty={onDirty} />}
    </section>
  );
}
