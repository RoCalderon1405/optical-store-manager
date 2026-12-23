import { useState } from "react";
import { Link, useParams } from "react-router";
import type { MedicalHistory as Antecedentes } from "../../shared/validation";
import { api } from "../api";
import { useSesion } from "../sesion";
import { Button as Boton, Field as Campo, Loading as Cargando, Message as Mensaje, Title as Titulo } from "../ui";
import { useData as useDatos, useSubmit as useEnvio } from "../hooks";
import { Estado } from "./Pacientes";

type Paciente = {
  id: string; nombre: string; telefono: string; correo: string; nacimiento: string | null; ocupacion: string; tutor: string; notas: string;
  estado: "pendiente" | "completo"; antecedentes: Antecedentes | null;
  consentimiento: { firmante: string; esTutor: boolean; avisoVersion: number; aceptadoEn: string } | null;
};

export function Ficha() {
  const { id } = useParams();
  const { data: p, error, reload: recargar } = useDatos<Paciente>(`/api/pacientes/${id}`);
  if (error) return <Mensaje>{error}</Mensaje>;
  if (!p) return <Cargando />;
  return (
    <>
      <Link to="/pacientes" className="mb-3 inline-block text-sm text-suave hover:underline">← Pacientes</Link>
      <Titulo extra={<Estado estado={p.estado} />}>{p.nombre}</Titulo>
      <div className="space-y-5">
        {p.estado === "pendiente" && <Enlace p={p} />}
        <Datos key={p.id + p.estado} p={p} alGuardar={recargar} />
        {p.antecedentes && <Historial a={p.antecedentes} />}
        {p.consentimiento && (
          <p className="text-sm text-suave">
            Aviso de privacidad (versión {p.consentimiento.avisoVersion}) aceptado por {p.consentimiento.firmante}
            {p.consentimiento.esTutor && ", madre, padre o tutor"} el {new Date(p.consentimiento.aceptadoEn).toLocaleString("es-MX", { dateStyle: "long", timeStyle: "short" })}.
          </p>
        )}
      </div>
    </>
  );
}

function Enlace({ p }: { p: Paciente }) {
  const { sesion: { optica } } = useSesion();
  const [r, setR] = useState<{ url: string; correo: "enviado" | "sin-correo" | "error" }>();
  const [copiado, setCopiado] = useState(false);
  const { submitting: enviando, error, submit: enviar } = useEnvio();
  const texto = r && `Hola, ${p.nombre.split(" ")[0]}. Completa tu registro en ${optica.nombre} antes de tu visita: ${r.url}`;
  return (
    <section className="panel space-y-4">
      <h2 className="text-lg font-semibold">Registro del paciente</h2>
      {!r ? (
        <>
          <p className="text-sm text-suave">Crea un enlace para que complete sus datos y acepte el aviso de privacidad. Vence en 7 días, se usa una vez y anula cualquier enlace anterior.</p>
          <Mensaje>{error}</Mensaje>
          <Boton disabled={enviando} onClick={() => enviar(async () => setR(await api(`/api/pacientes/${p.id}/enlace`, { metodo: "POST" })))}>
            {p.correo ? "Enviar enlace por correo" : "Crear enlace"}
          </Boton>
        </>
      ) : (
        <>
          {r.correo === "enviado" && <Mensaje tone="success">Enlace enviado a {p.correo}.</Mensaje>}
          {r.correo === "error" && <Mensaje>No se pudo enviar el correo. Compártelo por WhatsApp.</Mensaje>}
          <div className="flex flex-wrap gap-3">
            <a href={`https://wa.me/52${p.telefono}?text=${encodeURIComponent(texto!)}`} target="_blank" rel="noopener noreferrer"
              className="inline-flex min-h-12 items-center rounded-lg bg-primario px-5 font-medium text-white hover:opacity-90">Compartir por WhatsApp</a>
            <Boton variant="outline" onClick={async () => { await navigator.clipboard.writeText(r.url); setCopiado(true); }}>{copiado ? "Copiado" : "Copiar enlace"}</Boton>
          </div>
        </>
      )}
    </section>
  );
}

function Datos({ p, alGuardar }: { p: Paciente; alGuardar: () => void }) {
  const { submitting: enviando, error, submit: enviar } = useEnvio();
  const [guardado, setGuardado] = useState(false);
  return (
    <form className="panel grid gap-4 sm:grid-cols-2" onChange={() => setGuardado(false)} onSubmit={(e) => {
      e.preventDefault();
      // Solo lo que cambió: el paciente pudo completar su registro mientras la ficha estaba abierta.
      const cambios = Object.fromEntries([...new FormData(e.currentTarget)]
        .filter(([k, v]) => v !== (p[k as keyof Paciente] ?? "")).map(([k, v]) => [k, k === "nacimiento" ? v || null : v]));
      enviar(async () => {
        await api(`/api/pacientes/${p.id}`, { metodo: "PATCH", cuerpo: cambios });
        setGuardado(true);
        alGuardar();
      });
    }}>
      <h2 className="text-lg font-semibold sm:col-span-2">Datos</h2>
      <Campo label="Nombre completo" name="nombre" required defaultValue={p.nombre} />
      <Campo label="Teléfono" name="telefono" type="tel" required defaultValue={p.telefono} />
      <Campo label="Correo" name="correo" type="email" defaultValue={p.correo} />
      <Campo label="Fecha de nacimiento" name="nacimiento" type="date" defaultValue={p.nacimiento ?? ""} />
      <Campo label="Ocupación" name="ocupacion" defaultValue={p.ocupacion} />
      <Campo label="Madre, padre o tutor" name="tutor" defaultValue={p.tutor} />
      <label className="block text-sm font-medium sm:col-span-2">Notas internas
        <textarea name="notas" rows={3} maxLength={2000} className="campo font-normal" defaultValue={p.notas} />
      </label>
      <div className="space-y-3 sm:col-span-2">
        <Mensaje>{error}</Mensaje>
        {guardado && <Mensaje tone="success">Cambios guardados.</Mensaje>}
        <Boton type="submit" variant="outline" disabled={enviando}>Guardar cambios</Boton>
      </div>
    </form>
  );
}

function Historial({ a }: { a: Antecedentes }) {
  const si = [a.usaLentes && "Usa lentes", a.diabetes && "Diabetes", a.hipertension && "Hipertensión", a.cirugiaOcular && "Cirugía ocular"].filter(Boolean);
  const filas = [["Condiciones", si.join(", ") || "Ninguna"], ["Alergias", a.alergias || "Ninguna"], ["Medicamentos", a.medicamentos || "Ninguno"], ["Otros", a.otros || "Sin comentarios"]];
  return (
    <section className="panel">
      <h2 className="mb-4 text-lg font-semibold">Antecedentes</h2>
      <dl className="grid gap-4 sm:grid-cols-2">
        {filas.map(([k, v]) => <div key={k}><dt className="text-sm text-suave">{k}</dt><dd className="whitespace-pre-wrap">{v}</dd></div>)}
      </dl>
    </section>
  );
}
