import type { ReactNode } from "react";
import { Button } from "../../../common/Button";
import { longDate, today } from "../../../common/dates";
import { age, isMinor, type Patient } from "../domain";

/** `children` are the other things of this patient, such as the exams. */
export function PatientRecord({ patient: p, wide, onBack, onEdit, children }: { patient: Patient; wide: boolean; onBack: () => void; onEdit: () => void; children?: ReactNode }) {
  const now = today();
  const minor = isMinor(p.birthDate, now);
  const years = p.birthDate ? age(p.birthDate, now) : undefined;
  const guardian = [p.guardianName, p.guardianPhone].filter(Boolean).join(", ");
  const call = (minor && p.guardianPhone) || p.phone;
  return (
    <article className="record">
      {!wide && <Button variant="text" className="back" onClick={onBack}>‹ Volver</Button>}
      <h1 tabIndex={-1}>{p.name}</h1>
      <p className="meta">
        {years !== undefined && <span>{years} {years === 1 ? "año" : "años"}</span>}
        <span>{p.phone || "Sin teléfono"}</span>
        <span>{p.email || "Sin correo"}</span>
      </p>
      {p.birthDate && <p className="meta">Nació el {longDate(p.birthDate)}</p>}
      {guardian && <p className="guardian">{minor && "Menor de edad. "}Tutor: {guardian}</p>}
      {minor && !p.guardianName && <p className="warning">Es menor de edad y falta el nombre de su mamá, papá o tutor. Complétalo en «Editar».</p>}
      <div className="actions">
        <Button variant="solid" onClick={onEdit}>Editar</Button>
        {call && <a className="ui-button" href={`tel:+52${call}`} aria-label={`Llamar al ${call}`}>Llamar</a>}
      </div>
      {children}
    </article>
  );
}
