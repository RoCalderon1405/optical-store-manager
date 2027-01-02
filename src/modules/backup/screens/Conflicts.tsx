/** Both devices changed the same thing: shows the values and returns which one stays in each. */
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Button } from "../../../common/Button";
import type { Database } from "../../../core/database/connection";
import { parseAppointment } from "../../appointments/domain";
import { listPatients } from "../../patients/use-cases";
import { parseProgress } from "../../sales/domain";
import { saleSubjects } from "../../sales/use-cases";
import type { Choices, Conflict } from "../domain";
import { patientName, subjectOf, textOf, unknownSale } from "./describe";

/** How the values that belong to other modules are drawn; the app provides them. */
export type Views = { exam: (value: string) => ReactNode; product: (value: string) => ReactNode; progress: (value: string) => ReactNode; expense: (value: string) => ReactNode; fixed: (value: string) => ReactNode; appointment: (value: string) => ReactNode; brand: (value: string) => ReactNode };

export function Conflicts({ database, conflicts, otherLabel = "En el otro", views, busy, onChoose, onCancel }: {
  database: Database;
  conflicts: Conflict[];
  /** Where the value that is not this device's comes from. */
  otherLabel?: string;
  views: Views;
  busy: boolean;
  onChoose: (choices: Choices) => void;
  onCancel: () => void;
}) {
  // Kept by conflict id, which changes with its values: what changed meanwhile has to be chosen again.
  const [choices, setChoices] = useState<Choices>({});
  const [patients, setPatients] = useState<{ id: string; name: string }[]>();
  /** To say which sale a conflict is about. */
  const [sales, setSales] = useState<Awaited<ReturnType<typeof saleSubjects>>>([]);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const ready = !!patients;
  const missing = conflicts.filter((c) => choices[c.id] === undefined).length;

  useEffect(() => { listPatients(database).then(setPatients, () => setPatients([])); }, [database]);
  useEffect(() => { saleSubjects(database).then(setSales, () => {}); }, [database]);
  useEffect(() => { heading.current?.focus(); }, [ready, conflicts]);

  if (!patients) return <p role="status">Cargando…</p>;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!missing) onChoose(Object.fromEntries(conflicts.map((c) => [c.id, choices[c.id]!])));
  };

  return (
    <form className="conflicts" onSubmit={submit} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} ref={heading} tabIndex={-1}>Elige con cuál te quedas</h2>
      <p>Los dos dispositivos cambiaron lo mismo. Todavía no se ha unido nada.</p>
      {conflicts.map((conflict, i) => {
        const subject = subjectOf(conflict.key);
        const { kind } = subject;
        const sale = kind === "progress" ? sales.find((s) => `sale_progress/${s.id}` === conflict.key) : undefined;
        const reviewedOf = kind === "review" ? sales.find((s) => s.returnIds.some((r) => `return_review/${r}` === conflict.key)) : undefined;
        const folio = (sale ?? reviewedOf)?.folio;
        const label = folio ? `${subject.label} (folio ${folio})` : subject.label;
        // This device's is always drawn first: with a changing order it is easy to pick the wrong one.
        const options = [...conflict.options].sort((a, b) => Number(b.here) - Number(a.here));
        // An appointment's patient is inside its value and can differ between the two: then each option says whose it is.
        const booked = kind === "appointment" ? options.map((o) => parseAppointment(o.value)?.patientId) : [];
        // A version that cannot be read says nothing about whose it is.
        const known = [...new Set(booked.filter(Boolean))];
        const patientId = subject.patientId ?? sale?.patientId ?? reviewedOf?.patientId ?? (known.length === 1 ? known[0] : undefined);
        const others = options.filter((o) => !o.here);
        const rich = Object.hasOwn(views, kind) && conflict.options.some((o) => o.value);
        const cancelled = kind === "progress" ? conflict.options.flatMap((o) => { const p = o.value && parseProgress(o.value); return p ? [!!p.cancelled] : []; }) : [];
        // Said without amounts: the other device's payments are not merged yet.
        const warning = new Set(cancelled).size > 1 ? `${id}-${i}-cancel` : undefined;
        return (
          <fieldset key={conflict.id}>
            <legend>{patientId ? `${patientName(patientId, patients, conflicts)} · ` : kind !== "appointment" ? "Tu óptica · " : known.length > 1 ? "Dos pacientes · " : ""}{label}</legend>
            {kind === "password" && <p className="ui-hint">La que elijas es la que usarás desde la próxima vez que entres.</p>}
            {unknownSale(kind, !!reviewedOf) && <p className="ui-warning">{unknownSale(kind, !!reviewedOf)}</p>}
            {warning && (
              <p id={warning} className="ui-warning">
                Una versión cancela esta venta. Si eliges la que no está cancelada, la venta vuelve a contar y lo que ya se haya reembolsado
                quedará como deuda. Revisa sus pagos después de unir.
              </p>
            )}
            <div className="options">
              {options.map((option, j) => {
                const described = `${id}-${i}-${j}`;
                const number = others.length > 1 ? ` (${others.indexOf(option) + 1})` : "";
                const who = kind === "password"
                  ? `La contraseña ${option.here ? "de este dispositivo" : `del otro dispositivo${number}`}`
                  : option.here ? "En este dispositivo" : `${otherLabel}${number}`;
                return (
                  <div key={option.value} className="option">
                    <label>
                      <input type="radio" name={`${id}-${i}`} checked={choices[conflict.id] === option.value} disabled={busy}
                        aria-describedby={[warning, rich && described].filter(Boolean).join(" ") || undefined} onChange={() => setChoices((c) => ({ ...c, [conflict.id]: option.value }))} />
                      <span>
                        {who}
                        {!rich && kind !== "password" && <b>{textOf(kind, option.value)}</b>}
                      </span>
                    </label>
                    {rich && (
                      <div id={described}>
                        {!patientId && booked[j] && <p>Paciente: <b>{patientName(booked[j], patients, conflicts)}</b></p>}
                        {option.value ? views[kind as keyof Views](option.value) : <b>Sin dato</b>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </fieldset>
        );
      })}
      <p role="status" className="ui-hint">{missing ? `Falta elegir en ${missing} de ${conflicts.length}.` : "Ya elegiste todo."}</p>
      <div className="conflict-actions">
        <Button onClick={onCancel} disabled={busy}>Cancelar</Button>
        <Button type="submit" variant="solid" disabled={busy || missing > 0}>{busy ? "Uniendo…" : "Unir"}</Button>
      </div>
    </form>
  );
}
