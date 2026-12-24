import { Button } from "../../../common/Button";
import { age, isMinor, type Patient } from "../domain";
import { today } from "./today";

/** In UTC on both sides: the stored day is the one shown, whatever the time zone. */
const longDate = new Intl.DateTimeFormat("es-MX", { dateStyle: "long", timeZone: "UTC" });

export function PatientRecord({ patient: p, wide, onBack, onEdit }: { patient: Patient; wide: boolean; onBack: () => void; onEdit: () => void }) {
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
      {p.birthDate && <p className="meta">Nació el {longDate.format(new Date(p.birthDate))}</p>}
      {guardian && <p className="guardian">{minor && "Menor de edad. "}Tutor: {guardian}</p>}
      {minor && !p.guardianName && <p className="warning">Es menor de edad y falta el nombre de su mamá, papá o tutor. Complétalo en «Editar».</p>}
      <div className="actions">
        <Button variant="solid" onClick={onEdit}>Editar</Button>
        {call && <a className="ui-button" href={`tel:+52${call}`} aria-label={`Llamar al ${call}`}>Llamar</a>}
      </div>
    </article>
  );
}
