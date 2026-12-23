import { useState } from "react";
import { api } from "../api";
import { useSesion } from "../sesion";
import { Boton, Campo, Cargando, Casilla, Mensaje, Titulo } from "../ui";
import { useDatos, useEnvio } from "../usar";

type Persona = { id: string; nombre: string; correo: string; rol: "admin" | "optometrista"; accesoTotal: boolean; activo: boolean };

export function Personal() {
  const { sesion } = useSesion();
  const { datos, error, recargar } = useDatos<Persona[]>("/api/personal");
  const [nuevo, setNuevo] = useState(false);
  const [aviso, setAviso] = useState("");
  const cambio = useEnvio();
  const cambiar = (p: Persona, cuerpo: Partial<Persona>) =>
    cambio.enviar(async () => { await api(`/api/personal/${p.id}`, { metodo: "PATCH", cuerpo }); recargar(); });
  return (
    <>
      <Titulo extra={<Boton onClick={() => { setNuevo(!nuevo); setAviso(""); }}>{nuevo ? "Cancelar" : "Agregar persona"}</Boton>}>Personal</Titulo>
      <div className="space-y-4">
        {nuevo && <Nueva alCrear={(m) => { setNuevo(false); setAviso(m); recargar(); }} />}
        {aviso && <Mensaje tipo="bien">{aviso}</Mensaje>}
        <Mensaje>{error || cambio.error}</Mensaje>
        {!datos && !error && <Cargando />}
        {datos?.map((p) => {
          const yo = p.id === sesion.usuario.id;
          return (
            <section key={p.id} aria-label={p.nombre} className={`panel flex flex-wrap items-center justify-between gap-4 ${p.activo ? "" : "opacity-60"}`}>
              <div className="min-w-0"><p className="font-medium">{p.nombre}{yo && " (tú)"}</p><p className="truncate text-sm text-suave">{p.correo}</p></div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <span className="text-sm">{p.rol === "admin" ? "Administrador" : "Optometrista"}</span>
                {p.rol === "optometrista" && p.activo && (
                  <Casilla checked={p.accesoTotal} disabled={cambio.enviando} onChange={(e) => cambiar(p, { accesoTotal: e.target.checked })}>Acceso total</Casilla>
                )}
                {!yo && <Boton tono="linea" disabled={cambio.enviando} onClick={() => cambiar(p, { activo: !p.activo })}>{p.activo ? "Quitar acceso" : "Reactivar"}</Boton>}
              </div>
            </section>
          );
        })}
        <p className="text-sm text-suave">El acceso total permite a un optometrista ver también gastos y cortes.</p>
      </div>
    </>
  );
}

function Nueva({ alCrear }: { alCrear: (mensaje: string) => void }) {
  const [rol, setRol] = useState<Persona["rol"]>("optometrista");
  const { enviando, error, enviar } = useEnvio();
  return (
    <form className="panel grid gap-4 sm:grid-cols-3" onSubmit={(e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      enviar(async () => {
        const r = await api<{ invitacion: string }>("/api/personal", {
          cuerpo: { nombre: f.get("nombre"), correo: f.get("correo"), rol, accesoTotal: rol === "optometrista" && f.has("accesoTotal") },
        });
        alCrear(r.invitacion === "enviada" ? "Acceso creado. Le mandamos un correo." : "Acceso creado, pero el correo no salió. Pídele que entre con su correo.");
      });
    }}>
      <Campo etiqueta="Nombre completo" name="nombre" required autoFocus />
      <Campo etiqueta="Correo" name="correo" type="email" required />
      <label className="block text-sm font-medium">Rol
        <select className="campo font-normal" value={rol} onChange={(e) => setRol(e.target.value as Persona["rol"])}>
          <option value="optometrista">Optometrista</option><option value="admin">Administrador</option>
        </select>
      </label>
      <div className="space-y-3 sm:col-span-3">
        {rol === "optometrista" && <Casilla name="accesoTotal">Acceso total: también ve gastos y cortes</Casilla>}
        <Mensaje>{error}</Mensaje>
        <Boton type="submit" disabled={enviando}>Dar acceso</Boton>
      </div>
    </form>
  );
}
