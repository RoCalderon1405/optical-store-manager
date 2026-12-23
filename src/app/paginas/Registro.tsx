import { useEffect, useState } from "react";
import { age as edad } from "../../shared/validation";
import { api, mensajeDe, type Marca } from "../api";
import { aplicarMarca } from "../marca";
import { Button as Boton, Field as Campo, Loading as Cargando, Checkbox as Casilla, Logo, Message as Mensaje } from "../ui";
import { useSubmit as useEnvio } from "../hooks";

type Vista = { optica: Marca; aviso: { texto: string; version: number }; hoy: string; paciente: { nombre: string; telefono: string; correo: string } };

/** Página pública: el paciente termina el registro que inició la óptica. */
export function Registro() {
  const [token] = useState(() => location.hash.slice(1));
  const [vista, setVista] = useState<Vista>();
  const [falla, setFalla] = useState("");
  const [listo, setListo] = useState(false);
  const [nacimiento, setNacimiento] = useState("");
  const { submitting: enviando, error, submit: enviar } = useEnvio();

  useEffect(() => {
    api<Vista>("/api/registro/consultar", { cuerpo: { token } })
      .then((v) => { aplicarMarca(v.optica, false); setVista(v); }, (e) => setFalla(mensajeDe(e)));
  }, [token]);

  if (falla) return <main className="mx-auto max-w-md p-6 pt-20"><Mensaje>{falla}</Mensaje></main>;
  if (!vista) return <Cargando />;
  const { optica, paciente, aviso, hoy } = vista;
  if (listo) return (
    <main className="mx-auto max-w-md space-y-6 p-6 pt-20">
      <Logo brand={optica} className="h-16" />
      <h1 className="text-3xl font-semibold tracking-tight">Tu registro está completo</h1>
      <p className="text-suave">Gracias. {optica.nombre} ya tiene tus datos. Puedes cerrar esta página.</p>
    </main>
  );
  const menor = /^\d{4}-/.test(nacimiento) && nacimiento <= hoy && edad(nacimiento, hoy) < 18;

  return (
    <main className="mx-auto max-w-2xl px-5 py-8 sm:py-14">
      <Logo brand={optica} className="h-14" />
      <h1 className="mt-8 text-3xl font-semibold tracking-tight">Completa tu registro</h1>
      <p className="mt-2 mb-8 text-suave">Toma unos minutos y nos ayuda a atenderte mejor.</p>
      <form className="space-y-5" onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const t = (n: string) => String(f.get(n) ?? "");
        enviar(async () => {
          await api("/api/registro/completar", {
            cuerpo: {
              token, nombre: t("nombre"), telefono: t("telefono"), correo: t("correo"), nacimiento, ocupacion: t("ocupacion"), tutor: t("tutor"),
              antecedentes: {
                usaLentes: f.has("usaLentes"), diabetes: f.has("diabetes"), hipertension: f.has("hipertension"), cirugiaOcular: f.has("cirugiaOcular"),
                alergias: t("alergias"), medicamentos: t("medicamentos"), otros: t("otros"),
              },
              firma: t("firma"), acepta: f.has("acepta"), avisoVersion: aviso.version,
            },
          });
          history.replaceState(null, "", "/registro");
          setListo(true);
          scrollTo(0, 0);
        });
      }}>
        <fieldset className="panel grid gap-4 sm:grid-cols-2">
          <legend className="float-left mb-4 text-lg font-semibold sm:col-span-2">Tus datos</legend>
          <Campo label="Nombre completo" name="nombre" autoComplete="name" required defaultValue={paciente.nombre} />
          <Campo label="Teléfono" name="telefono" type="tel" autoComplete="tel" required defaultValue={paciente.telefono} />
          <Campo label="Correo (opcional)" name="correo" type="email" autoComplete="email" defaultValue={paciente.correo} />
          <Campo label="Fecha de nacimiento" name="nacimiento" type="date" required min="1900-01-01" max={hoy} value={nacimiento} onChange={(e) => setNacimiento(e.target.value)} />
          <Campo label="Ocupación (opcional)" name="ocupacion" />
          {menor && <Campo label="Madre, padre o tutor" name="tutor" required minLength={3} />}
        </fieldset>
        <fieldset className="panel space-y-4">
          <legend className="float-left mb-2 w-full text-lg font-semibold">Tu salud visual</legend>
          <p className="clear-both text-sm text-suave">Marca lo que aplique.</p>
          <div className="grid sm:grid-cols-2">
            <Casilla name="usaLentes">Uso lentes o lentes de contacto</Casilla><Casilla name="diabetes">Tengo diabetes</Casilla>
            <Casilla name="hipertension">Tengo presión alta</Casilla><Casilla name="cirugiaOcular">Me han operado de los ojos</Casilla>
          </div>
          <Campo label="Alergias (opcional)" name="alergias" maxLength={500} />
          <Campo label="Medicamentos que tomas (opcional)" name="medicamentos" maxLength={500} />
          <Campo label="¿Algo más que debamos saber? (opcional)" name="otros" maxLength={1000} />
        </fieldset>
        <section className="panel space-y-4">
          <h2 className="text-lg font-semibold">Aviso de privacidad</h2>
          <div tabIndex={0} role="region" aria-label="Texto del aviso de privacidad" className="max-h-72 overflow-y-auto rounded-lg bg-fondo p-4 text-sm leading-relaxed whitespace-pre-wrap">{aviso.texto}</div>
          <Casilla name="acepta" required>Leí el aviso y doy mi consentimiento expreso para el uso de {menor ? "los datos personales y de salud del menor" : "mis datos personales y de salud"}.</Casilla>
          <Campo label={menor ? "Firma: nombre completo de la madre, padre o tutor" : "Firma: escribe tu nombre completo"} name="firma" required minLength={3} />
        </section>
        <Mensaje>{error}</Mensaje>
        <Boton type="submit" disabled={enviando} className="w-full">{enviando ? "Enviando…" : "Terminar registro"}</Boton>
      </form>
    </main>
  );
}
