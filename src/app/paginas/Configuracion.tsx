import { useState } from "react";
import { draftPrivacyNotice as borradorAviso } from "../../shared/privacy-notice";
import { isReadable as esLegible, makeReadable as hacerLegible, READY_PALETTES as PALETAS_LISTAS } from "../../shared/palette";
import { api, mensajeDe, type Marca } from "../api";
import { prepareLogo as prepararLogo, readLogo as leerLogo, type LoadedLogo as LogoLeido } from "../image";
import { useSesion } from "../sesion";
import { Button as Boton, Field as Campo, Loading as Cargando, Logo, Message as Mensaje, Title as Titulo } from "../ui";
import { useData as useDatos, useSubmit as useEnvio } from "../hooks";

type Optica = Marca & { telefono: string; correo: string; direccion: string; aviso: string; avisoVersion: number; configurada: boolean };

export function Configuracion() {
  const { data: datos, error } = useDatos<Optica>("/api/optica");
  if (error) return <Mensaje>{error}</Mensaje>;
  return datos ? <Formulario o={datos} /> : <Cargando />;
}

function Formulario({ o }: { o: Optica }) {
  const { recargar } = useSesion();
  const [f, setF] = useState(o);
  const [logo, setLogo] = useState<LogoLeido>();
  const [nota, setNota] = useState("");
  const [errorLogo, setErrorLogo] = useState("");
  const [guardado, setGuardado] = useState(false);
  const { submitting: enviando, error, submit: enviar } = useEnvio();
  const poner = (cambio: Partial<Optica>) => { setF((x) => ({ ...x, ...cambio })); setGuardado(false); };

  const elegir = async (archivo?: File) => {
    if (!archivo) return;
    setErrorLogo("");
    try {
      const l = await leerLogo(archivo);
      setLogo(l);
      if (l.palette) poner({ colorPrimario: l.palette.primary, colorAcento: l.palette.accent });
      else setGuardado(false);
      setNota(l.palette ? "Tomamos estos colores de tu logo. Puedes cambiarlos." : "Tu logo no tiene color propio. Elige una paleta.");
    } catch (e) { setErrorLogo(mensajeDe(e)); }
  };

  const guardar = () => enviar(async () => {
    if (logo) await api("/api/optica/logo", { metodo: "PUT", cuerpo: prepararLogo(logo, f.colorPrimario) });
    await api("/api/optica", {
      metodo: "PATCH",
      cuerpo: { nombre: f.nombre, telefono: f.telefono, correo: f.correo, direccion: f.direccion, colorPrimario: f.colorPrimario, colorAcento: f.colorAcento, aviso: f.aviso, configurada: true },
    });
    setGuardado(true);
    recargar();
  });

  const color = (campo: "colorPrimario" | "colorAcento", etiqueta: string) => (
    <label className="flex items-center gap-3 text-sm font-medium">
      <input type="color" className="h-12 w-16 rounded border border-linea bg-white p-1" value={f[campo]}
        onChange={(e) => {
          const legible = hacerLegible(e.target.value);
          poner({ [campo]: legible });
          setNota(esLegible(e.target.value) ? "" : "Oscurecimos ese color para que el texto se lea.");
        }} />
      {etiqueta}
    </label>
  );

  return (
    <form onSubmit={(e) => { e.preventDefault(); guardar(); }}>
      <Titulo>{o.configurada ? "Configuración" : "Configura tu óptica"}</Titulo>
      <div className="space-y-5">
        <section className="panel grid gap-4 sm:grid-cols-2">
          <h2 className="text-lg font-semibold sm:col-span-2">Tu óptica</h2>
          <Campo label="Nombre" required value={f.nombre} onChange={(e) => poner({ nombre: e.target.value })} />
          <Campo label="Teléfono" type="tel" value={f.telefono} onChange={(e) => poner({ telefono: e.target.value })} />
          <Campo label="Correo" type="email" value={f.correo} onChange={(e) => poner({ correo: e.target.value })} hint="Aquí llegan las respuestas de tus pacientes." />
          <Campo label="Dirección" value={f.direccion} onChange={(e) => poner({ direccion: e.target.value })} />
        </section>

        <section className="panel space-y-5">
          <h2 className="text-lg font-semibold">Logo y colores</h2>
          <div className="grid gap-6 sm:grid-cols-2">
            <div className="space-y-5">
              <Campo label="Logo" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={(e) => elegir(e.target.files?.[0])} hint="PNG, JPG, WebP o SVG." />
              <Mensaje>{errorLogo}</Mensaje>
              {nota && <Mensaje tone="warning">{nota}</Mensaje>}
              <div className="flex flex-wrap gap-6">{color("colorPrimario", "Principal")}{color("colorAcento", "Acento")}</div>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Paletas listas">
                {PALETAS_LISTAS.map((p) => (
                  <button key={p.name} type="button" onClick={() => { poner({ colorPrimario: p.primary, colorAcento: p.accent }); setNota(""); }}
                    className="flex min-h-11 items-center gap-2 rounded-lg border border-linea px-3 text-sm hover:border-acento">
                    <span aria-hidden className="size-4 rounded-full" style={{ background: p.primary }} /><span aria-hidden className="-ml-3 size-4 rounded-full" style={{ background: p.accent }} />{p.name}
                  </button>
                ))}
              </div>
            </div>
            <div aria-label="Vista previa" role="group" className="space-y-5 rounded-2xl border border-linea bg-fondo p-6"
              style={{ "--primario": f.colorPrimario, "--acento": f.colorAcento } as React.CSSProperties}>
              <p className="text-xs text-suave">Vista previa</p>
              {logo
                ? <img src={logo.image.src} alt="Logo nuevo" className="h-14 max-w-full object-contain object-left" style={logo.light ? { background: f.colorPrimario, padding: 8, borderRadius: 6 } : undefined} />
                : <Logo brand={{ ...f, colorPrimario: f.colorPrimario }} className="h-14" />}
              <p className="text-2xl font-semibold" style={{ color: f.colorPrimario }}>Bienvenido</p>
              <p className="text-sm font-medium" style={{ color: f.colorAcento }}>Tu registro está casi listo</p>
              <span className="inline-block rounded-lg px-5 py-3 font-medium text-white" style={{ background: f.colorPrimario }}>Continuar</span>
            </div>
          </div>
        </section>

        <section className="panel space-y-4">
          <h2 className="text-lg font-semibold">Aviso de privacidad</h2>
          <p className="text-sm text-suave">Tus pacientes lo aceptan al registrarse. Sin él no se pueden enviar enlaces. Al cambiar el texto se guarda como una versión nueva.</p>
          <Mensaje tone="warning">Pide a un abogado que lo revise antes de registrar pacientes reales.</Mensaje>
          <textarea aria-label="Texto del aviso de privacidad" rows={12} maxLength={20000} className="campo" value={f.aviso} onChange={(e) => poner({ aviso: e.target.value })} />
          {!f.aviso && <Boton variant="outline" onClick={() => poner({ aviso: borradorAviso(f) })}>Usar un borrador</Boton>}
        </section>

        <Mensaje>{error}</Mensaje>
        {guardado && <Mensaje tone="success">Configuración guardada.</Mensaje>}
        <Boton type="submit" disabled={enviando}>{enviando ? "Guardando…" : "Guardar"}</Boton>
      </div>
    </form>
  );
}
