import { useDeferredValue, useState } from "react";
import { Link, useNavigate } from "react-router";
import { api } from "../api";
import { Button as Boton, Field as Campo, Loading as Cargando, Message as Mensaje, Title as Titulo } from "../ui";
import { useData as useDatos, useSubmit as useEnvio } from "../hooks";

type Fila = { id: string; nombre: string; telefono: string; estado: "pendiente" | "completo" };

export const Estado = ({ estado }: { estado: Fila["estado"] }) => (
  <span className={`rounded-full px-3 py-1 text-xs font-medium ${estado === "completo" ? "bg-emerald-50 text-emerald-900" : "bg-amber-50 text-amber-900"}`}>
    {estado === "completo" ? "Completo" : "Pendiente"}
  </span>
);

export function Pacientes() {
  const [q, setQ] = useState("");
  const [nuevo, setNuevo] = useState(false);
  const { data: datos, error } = useDatos<Fila[]>(`/api/pacientes?q=${encodeURIComponent(useDeferredValue(q))}`);
  return (
    <>
      <Titulo extra={<Boton onClick={() => setNuevo(!nuevo)}>{nuevo ? "Cancelar" : "Nuevo paciente"}</Boton>}>Pacientes</Titulo>
      {nuevo && <Nuevo />}
      <input type="search" aria-label="Buscar paciente" placeholder="Buscar por nombre, teléfono o correo" className="campo mb-4" value={q} onChange={(e) => setQ(e.target.value)} />
      <Mensaje>{error}</Mensaje>
      {!datos && !error && <Cargando />}
      {datos && (datos.length ? (
        <ul className="divide-y divide-linea overflow-hidden rounded-2xl border border-linea bg-white">
          {datos.map((p) => (
            <li key={p.id}>
              <Link to={`/pacientes/${p.id}`} className="flex items-center justify-between gap-4 px-5 py-4 hover:bg-fondo">
                <span className="min-w-0"><span className="block truncate font-medium">{p.nombre}</span><span className="text-sm text-suave">{p.telefono}</span></span>
                <Estado estado={p.estado} />
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className="panel text-center text-suave">{q ? "Nadie coincide con tu búsqueda." : "Aún no hay pacientes. Registra al primero."}</p>)}
    </>
  );
}

function Nuevo() {
  const ir = useNavigate();
  const { submitting: enviando, error, submit: enviar } = useEnvio();
  return (
    <form className="panel mb-6 grid gap-4 sm:grid-cols-3" onSubmit={(e) => {
      e.preventDefault();
      const cuerpo = Object.fromEntries(new FormData(e.currentTarget));
      enviar(async () => { ir(`/pacientes/${(await api<{ id: string }>("/api/pacientes", { cuerpo })).id}`); });
    }}>
      <Campo label="Nombre completo" name="nombre" required autoFocus />
      <Campo label="Teléfono" name="telefono" type="tel" required />
      <Campo label="Correo (opcional)" name="correo" type="email" />
      <div className="space-y-3 sm:col-span-3">
        <Mensaje>{error}</Mensaje>
        <Boton type="submit" disabled={enviando}>Guardar y continuar</Boton>
      </div>
    </form>
  );
}
