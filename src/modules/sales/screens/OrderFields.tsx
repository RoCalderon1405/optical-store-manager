/** The fields of an order and its payment dates, shared by the new sale and the progress form. */
import { Button } from "../../../common/Button";
import { Field } from "../../../common/Field";
import { typedPesos } from "../../../shared/money";
import type { Due, Progress } from "../domain";
import { cents } from "../../../common/form";

export type TypedOrder = { laboratory: string; laboratoryCost: string; lens: string; treatments: string; promisedDate: string };
export type TypedDue = { key: string; date: string; amount: string };

export const BLANK_ORDER: TypedOrder = { laboratory: "", laboratoryCost: "", lens: "", treatments: "", promisedDate: "" };
export const typedOrder = ({ laboratory, laboratoryCost, lens, treatments, promisedDate }: Progress): TypedOrder =>
  ({ laboratory, laboratoryCost: laboratoryCost === null ? "" : typedPesos(laboratoryCost), lens, treatments, promisedDate });
/** Only these fields, whatever else the object carries: the rest is not part of an order. */
export const orderOf = ({ laboratory, laboratoryCost, lens, treatments, promisedDate }: TypedOrder) =>
  ({ laboratory, laboratoryCost: cents(laboratoryCost), lens, treatments, promisedDate });
export const typedDues = (dues: readonly Due[]): TypedDue[] => dues.map((d) => ({ key: crypto.randomUUID(), date: d.date, amount: typedPesos(d.cents) }));
export const duesOf = (typed: readonly TypedDue[]) => typed.map((d) => ({ date: d.date, cents: cents(d.amount) ?? NaN }));

/** `prefix` makes each name the path of its error. */
export function OrderFields({ prefix, value, onChange }: { prefix: string; value: TypedOrder; onChange: (value: TypedOrder) => void }) {
  const bind = (key: keyof TypedOrder) => ({
    name: prefix + key,
    value: value[key],
    autoComplete: "off",
    onChange: (e: { target: { value: string } }) => onChange({ ...value, [key]: e.target.value }),
  });
  return (
    <>
      <Field {...bind("laboratory")} label="Laboratorio" />
      <Field {...bind("laboratoryCost")} label="Costo de laboratorio en pesos" inputMode="decimal" />
      <Field {...bind("lens")} label="Mica" />
      <Field {...bind("treatments")} label="Tratamientos" />
      <Field {...bind("promisedDate")} label="Fecha prometida" type="date" />
    </>
  );
}

export function DueDates({ prefix, value, onChange }: { prefix: string; value: TypedDue[]; onChange: (value: TypedDue[]) => void }) {
  const set = (key: string, change: Partial<TypedDue>) => onChange(value.map((d) => (d.key === key ? { ...d, ...change } : d)));
  return (
    <fieldset className="dues">
      <legend>Fechas de pago (opcional)</legend>
      {value.map((due, i) => (
        <div key={due.key} className="due">
          <Field name={`${prefix}dueDates.${i}.date`} label={`Fecha del pago ${i + 1}`} type="date" value={due.date} onChange={(e) => set(due.key, { date: e.target.value })} />
          <Field name={`${prefix}dueDates.${i}.cents`} label={`Cantidad del pago ${i + 1}`} inputMode="decimal" autoComplete="off" value={due.amount} onChange={(e) => set(due.key, { amount: e.target.value })} />
          <Button variant="text" aria-label={`Quitar la fecha de pago ${i + 1}`} onClick={() => onChange(value.filter((d) => d.key !== due.key))}>Quitar</Button>
        </div>
      ))}
      <Button onClick={() => onChange([...value, { key: crypto.randomUUID(), date: "", amount: "" }])}>Agregar fecha de pago</Button>
    </fieldset>
  );
}
