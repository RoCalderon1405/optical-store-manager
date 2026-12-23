/** Mostrador: buscar es lo primero; acciones grandes que llevan a la persona en dos toques. */
import { Form } from "@base-ui/react/form";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { z } from "zod";
import { Button } from "../../src/common/Button";
import { Dialog } from "../../src/common/Dialog";
import { Field } from "../../src/common/Field";
import { birthDate, fullName, optionalEmail, phone } from "../../src/shared/validation";
import { Accion, Enlace, FUTURAS, Logo, useMaqueta } from "../comun";
import { buscar, citaHoy, dinero, edad, fechaCorta, HOY, INVENTARIO_BAJO, PACIENTES, porId, RESPALDO, RESUMEN, saldo, saldoOrden, saldoVencido, telHref, type Paciente } from "../datos";
import "./mostrador.css";

const MODOS = {
  cobrar: { tecla: "Cobrar abono", titulo: "¿A quién le cobras?", filtro: (p: Paciente) => saldo(p) > 0 },
  entregar: { tecla: "Entregar lentes", titulo: "Lentes listos para entregar", filtro: (p: Paciente) => p.ordenes.some((o) => o.estado === "Listo") },
  citas: { tecla: "Citas de hoy", titulo: "Vienen hoy", filtro: (p: Paciente) => !!citaHoy(p) },
} as const;
type Modo = keyof typeof MODOS;

/** The amount shown is always the total owed, so a partly overdue debt has to say how much of it is late. */
function textoVencido(p: Paciente) {
  const vencido = saldoVencido(p);
  if (!vencido) return "";
  return vencido < saldo(p) ? `Vencido ${dinero(vencido)}` : "Vencido";
}

/** From this width on, the patient list stays beside the detail. */
const wideQuery = window.matchMedia("(min-width: 980px)");
const onWideChange = (notify: () => void) => {
  wideQuery.addEventListener("change", notify);
  return () => wideQuery.removeEventListener("change", notify);
};
const useWide = () => useSyncExternalStore(onWideChange, () => wideQuery.matches);

type Search = { q: string; setQ: (q: string) => void; modo: Modo | undefined; setModo: (m?: Modo) => void; lista: Paciente[]; registrar: () => void };

function Buscador({ q, setQ, lista }: Search) {
  const { ir } = useMaqueta();
  return (
    <form role="search" onSubmit={(e) => { e.preventDefault(); if (lista[0]) ir({ p: "ficha", id: lista[0].id }); }}>
      <input type="search" spellCheck={false} name="buscar" autoComplete="off" enterKeyHint="go" aria-label="Buscar por nombre o teléfono" placeholder="Nombre o teléfono…" value={q} onChange={(e) => setQ(e.target.value)} />
    </form>
  );
}

function Acciones({ modo, setModo, registrar, compactas }: Search & { compactas?: boolean }) {
  return (
    <div className={"acciones" + (compactas ? " compactas" : "")}>
      <div className="teclas">
        {(Object.keys(MODOS) as Modo[]).map((m) => {
          const n = PACIENTES.filter(MODOS[m].filtro).length;
          return (
            <button key={m} type="button" aria-pressed={modo === m} onClick={() => setModo(modo === m ? undefined : m)}>
              <span className="nombre">{MODOS[m].tecla}</span>
              <span><b>{n}</b> <span className="unidad">personas</span></span>
            </button>
          );
        })}
      </div>
      <Button className="nuevo" onClick={registrar}>Nuevo paciente</Button>
    </div>
  );
}

function Resultados({ q, modo, lista, registrar }: Search) {
  const { ruta } = useMaqueta();
  const ref = useRef<HTMLDivElement>(null);
  // Opening someone from the day's summary must also reveal them in the list.
  useEffect(() => { ref.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" }); }, [ruta.id]);
  return (
    <div className="resultados" ref={ref}>
      {lista.length ? (
        <ul className="personas">
          {lista.map((p) => {
            const cita = citaHoy(p);
            const vencido = textoVencido(p);
            const debe = saldo(p);
            return (
              <li key={p.id} data-paciente={p.id}>
                <Enlace a={{ p: "ficha", id: p.id }} aria-current={ruta.p === "ficha" && ruta.id === p.id ? "true" : undefined}>
                  <span className="persona">
                    <b>{p.nombre}</b>
                    <span className="meta">
                      <span>{p.telefono}</span>
                      {cita && <span className="cita">Cita {cita.hora}</span>}
                      {p.ordenes.some((o) => o.estado === "Listo") && <span className="listo">Lentes listos</span>}
                    </span>
                  </span>
                  {debe > 0 && (
                    <span className={"importe" + (vencido ? " alerta" : "")}>
                      <b>{dinero(debe)}</b>
                      <span>{vencido || "Debe"}</span>
                    </span>
                  )}
                </Enlace>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="vacio">
          <p><b>Nadie coincide con “{q}”{modo && ` en ${MODOS[modo].tecla.toLowerCase()}`}.</b></p>
          <p>Revisa cómo lo escribiste o regístralo.</p>
          <Button variant="solid" onClick={registrar}>Registrar paciente nuevo</Button>
        </div>
      )}
    </div>
  );
}

const patientForm = z.object({ nombre: fullName, telefono: phone, correo: optionalEmail, nacimiento: birthDate.nullable() });

/** The form of the new patient. It validates with the app's rules and saves nothing. */
function NuevoPaciente({ cerrar }: { cerrar: () => void }) {
  const { aviso } = useMaqueta();
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <Form
      className="registro"
      errors={errors}
      onFormSubmit={(values) => {
        const result = patientForm.safeParse({ ...values, nacimiento: values.nacimiento || null });
        if (!result.success) return setErrors(Object.fromEntries(result.error.issues.map((i) => [String(i.path[0]), i.message])));
        cerrar();
        aviso("Datos correctos. Es una maqueta: aquí no se guarda nada.");
      }}
    >
      <Field name="nombre" label="Nombre completo" autoComplete="off" autoCapitalize="words" />
      <Field name="telefono" label="Teléfono" hint="10 dígitos" type="tel" autoComplete="off" />
      <Field name="correo" label="Correo (opcional)" inputMode="email" autoCapitalize="none" autoComplete="off" spellCheck={false} />
      <Field name="nacimiento" label="Fecha de nacimiento (opcional)" type="date" />
      <div className="registro-acciones">
        <Button onClick={cerrar}>Cancelar</Button>
        <Button type="submit" variant="solid">Guardar paciente</Button>
      </div>
    </Form>
  );
}

function Turno() {
  const r = RESUMEN;
  return (
    <aside className="turno" aria-label="Resumen del día">
      <div>
        <section>
          <h2>Citas de hoy</h2>
          <ul className="renglones">{r.citas.map((c) => <li key={c.id}><Enlace a={{ p: "ficha", id: c.id }}><b>{c.hora}</b><span>{c.p.nombre}<small>{c.motivo}</small></span></Enlace></li>)}</ul>
        </section>
        <section>
          <h2>Por entregar ({r.trabajos.length})</h2>
          <ul className="renglones">{r.trabajos.map(({ p, o }) => <li key={o.folio}><Enlace a={{ p: "ficha", id: p.id }}><b>{o.entrega === HOY ? "Hoy" : fechaCorta(o.entrega)}</b><span>{p.nombre}<small className={o.estado === "Listo" ? "listo" : undefined}>{o.estado}</small></span></Enlace></li>)}</ul>
        </section>
      </div>
      <div>
        <section className="caja">
          <h2>Caja</h2>
          <dl>
            <div className="hoy"><dt>Cobrado hoy</dt><dd>{dinero(r.hoy)}</dd></div>
            <div><dt>En la semana</dt><dd>{dinero(r.semana)}</dd></div>
            <div><dt>Por cobrar</dt><dd>{dinero(r.porCobrar)}</dd></div>
            <div className="alerta"><dt>Vencido</dt><dd>{dinero(r.vencido)}</dd></div>
            <div><dt>Resultado de diciembre</dt><dd>{dinero(r.resultado)}</dd></div>
          </dl>
        </section>
        <section>
          <h2>Stock bajo</h2>
          <ul className="cifras">{INVENTARIO_BAJO.map((i) => <li key={i.nombre}><span>{i.nombre}</span><b>{i.quedan} de {i.minimo}</b></li>)}</ul>
        </section>
        <p className="nota">Respaldo al día. {RESPALDO}</p>
      </div>
    </aside>
  );
}

function Cliente({ wide }: { wide: boolean }) {
  const { ruta } = useMaqueta();
  const p = porId(ruta.id) ?? PACIENTES[0]!;
  const x = p.examen;
  const debe = saldo(p);
  const vencido = textoVencido(p);
  const parcial = vencido !== "" && vencido !== "Vencido";
  const telefono = p.tutor?.telefono ?? p.telefono;
  return (
    <article className="ficha">
      {!wide && <Enlace a={{ p: "pacientes" }} className="volver">‹ Volver</Enlace>}
      <div className="quien">
        <h1 data-nombre>{p.nombre}</h1>
        <p className="meta"><span>{edad(p)} años</span><span>{p.telefono}</span><span>{p.correo ?? "Sin correo"}</span></p>
        {p.tutor && <p className="tutor">Menor de edad. {p.tutor.parentesco}: {p.tutor.nombre}, <span className="entero">{p.tutor.telefono}</span></p>}
      </div>
      <div className="cuenta">
        <p className={"saldo" + (vencido ? " alerta" : "")}>
          <span>{vencido === "Vencido" ? "Saldo vencido" : "Saldo"}</span>
          <b>{dinero(debe)}</b>
          {parcial && <span>{vencido}</span>}
        </p>
        <div className="barra">
          {debe > 0 && <Accion variant="solid">Registrar abono</Accion>}
          <a className="ui-button" href={telHref(telefono)} aria-label={`Llamar al ${telefono}`}>Llamar</a>
          <Accion>Nueva orden</Accion>
        </div>
      </div>
      <section>
        <h2>Graduación</h2>
        {!x && <p className="nota">Sin examen. Captúralo en esta visita.</p>}
        {x && (
          <>
            <table className="rx">
              <thead>
                <tr><th scope="col">Ojo</th><th scope="col">Esfera</th><th scope="col">Cilindro</th><th scope="col">Eje</th><th scope="col">Adición</th><th scope="col">Agudeza</th></tr>
              </thead>
              <tbody>
                {([["OD", "derecho", x.od], ["OI", "izquierdo", x.oi]] as const).map(([sigla, lado, o]) => (
                  <tr key={sigla}>
                    <th scope="row"><abbr title={"Ojo " + lado}>{sigla}</abbr></th>
                    <td>{o.esf}</td><td>{o.cil}</td><td>{o.eje}°</td><td>{o.add}</td><td>{o.av}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="nota">Distancia pupilar <b>{x.dp}</b>. Examen del {fechaCorta(x.fecha)}.</p>
            {x.nota && <p>{x.nota}</p>}
          </>
        )}
      </section>
      <div className="historial">
        <section>
          <h2>Órdenes</h2>
          {!p.ordenes.length && <p className="nota">Sin órdenes todavía.</p>}
          <ul className="cifras">
            {p.ordenes.map((o) => {
              const resta = saldoOrden(p, o);
              return (
                <li key={o.folio}>
                  <span>
                    <strong>{o.detalle}</strong>
                    <span className="meta"><span className={o.estado === "Listo" ? "listo" : "estado"}>{o.estado}</span><span>{o.folio}</span><span>{fechaCorta(o.fecha)}</span>{resta > 0 && <span>Vence {fechaCorta(o.vence)}</span>}</span>
                  </span>
                  <span className="importe"><b>{dinero(o.total)}</b><span>Debe {dinero(resta)}</span></span>
                </li>
              );
            })}
          </ul>
        </section>
        {p.abonos.length > 0 && (
          <section>
            <h2>Abonos</h2>
            <ul className="cifras">{p.abonos.map((a, i) => <li key={i}><span>{fechaCorta(a.fecha)}<span className="meta"><span>{a.metodo}</span><span>{a.folio}</span></span></span><b>{dinero(a.monto)}</b></li>)}</ul>
          </section>
        )}
      </div>
    </article>
  );
}

export default function Mostrador() {
  const { ruta } = useMaqueta();
  const wide = useWide();
  // Search and filter live above the route switch so opening a patient never loses them.
  const [q, setQ] = useState("");
  const [modo, setModo] = useState<Modo>();
  const [registrando, setRegistrando] = useState(false);
  const lista = buscar(q, modo ? PACIENTES.filter(MODOS[modo].filtro) : PACIENTES);
  const search: Search = { q, setQ, modo, setModo, lista, registrar: () => setRegistrando(true) };
  const cerrar = () => setRegistrando(false);
  const ficha = ruta.p === "ficha";
  // On phone, the list makes the actions shrink so that more people fit on screen.
  const listando = ruta.p === "pacientes" || !!q || !!modo;
  const futuras = <p className="nota futuras">{FUTURAS}</p>;
  return (
    <div className={"d-mostrador" + (wide ? " ancho" : "")}>
      <header>
        <Logo oscuro />
        <nav aria-label="Secciones">
          <Enlace
            a={{ p: "tablero" }}
            // Next customer: start clean. A modified click only opens another tab, so this one keeps its search.
            onClick={(e) => { if (!(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) { setQ(""); setModo(undefined); } }}
            aria-current={ruta.p === "tablero" ? "page" : undefined}>Mostrador</Enlace>
          <Enlace a={{ p: "pacientes" }} aria-current={ruta.p !== "tablero" ? "page" : undefined}>Pacientes</Enlace>
        </nav>
      </header>
      <div className="cuerpo">
        {wide && (
          <div className="panel">
            <Buscador {...search} />
            <div className="filtro">
              <h2>{modo ? MODOS[modo].titulo : "Pacientes"} <span>{lista.length}</span></h2>
              {(modo || q) && <button type="button" onClick={() => { setQ(""); setModo(undefined); }}>Ver a todos</button>}
            </div>
            <Resultados {...search} />
          </div>
        )}
        {/* Keyed so that each screen starts scrolled to the top. */}
        <main key={ruta.p + (ficha ? ruta.id : "")}>
          {ficha ? <Cliente wide={wide} /> : wide ? (
            <div className="inicio-ancho">
              <h1>{ruta.p === "tablero" ? "¿Quién está enfrente?" : "Elige a un paciente"}</h1>
              {ruta.p === "pacientes" && <p className="nota">Búscalo o tócalo en la lista. También puedes empezar por lo que vas a hacer.</p>}
              <Acciones {...search} />
              {ruta.p === "tablero" && <Turno />}
            </div>
          ) : (
            <>
              <h1>{modo ? MODOS[modo].titulo : ruta.p === "pacientes" ? "Pacientes" : "¿Quién está enfrente?"}</h1>
              <Buscador {...search} />
              <Acciones {...search} compactas={listando} />
              {listando ? <Resultados {...search} /> : <Turno />}
            </>
          )}
          {futuras}
        </main>
      </div>
      <Dialog open={registrando} onClose={cerrar} title="Nuevo paciente">
        <NuevoPaciente cerrar={cerrar} />
      </Dialog>
    </div>
  );
}
