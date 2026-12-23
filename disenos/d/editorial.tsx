/** Editorial: la app se lee como una revista. Sin barras ni tarjetas; el día se cuenta en frases. */
import { useState } from "react";
import { Accion, Enlace, FUTURAS, Logo, useMaqueta } from "../comun";
import { AHORA, buscar, dinero, edad, fechaCorta, fechaDia, fechaLarga, HOY, INVENTARIO_BAJO, PACIENTES, porId, RESPALDO, RESUMEN, saldo, saldoOrden, saldoVencido, telHref } from "../datos";
import "./editorial.css";

const Persona = ({ id, children }: { id: string; children: React.ReactNode }) => <Enlace a={{ p: "ficha", id }}>{children}</Enlace>;

function Portada() {
  const r = RESUMEN;
  const sigue = r.citas.find((c) => c.hora >= AHORA)!;
  return (
    <>
      <header className="portada">
        <p className="fecha">{fechaDia(HOY)}</p>
        <h1>Hoy vienen {r.citas.length} personas y hay {r.trabajos.length} trabajos por entregar.</h1>
        <p className="sumario">Lo siguiente, a las {sigue.hora}: <Persona id={sigue.id}>{sigue.p.nombre}</Persona>, {sigue.motivo.toLowerCase()}.</p>
      </header>
      <section>
        <h2>Las citas</h2>
        <ul className="filas">
          {r.citas.map((c) => (
            <li key={c.id}>
              <Persona id={c.id}><b>{c.hora}</b><span>{c.p.nombre}<small>{c.motivo}</small></span></Persona>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2>El dinero</h2>
        <p className="entrada">Hoy entraron <strong>{dinero(r.hoy)}</strong>. En la semana van <strong>{dinero(r.semana)}</strong>.</p>
        <p>Quedan por cobrar {dinero(r.porCobrar)}, de los cuales <strong className="alerta">{dinero(r.vencido)} ya vencieron</strong>:</p>
        <ul className="filas">
          {r.vencidos.map((p) => (
            <li key={p.id}><Persona id={p.id}><b className="alerta">{dinero(saldoVencido(p))}</b><span>{p.nombre}<small>Saldo vencido</small></span></Persona></li>
          ))}
        </ul>
        <p>El resultado de diciembre va en <strong>{dinero(r.resultado)}</strong>: {dinero(r.ventas)} en ventas, menos {dinero(r.costos)} de costo y {dinero(r.gastos)} de gastos.</p>
      </section>
      <section>
        <h2>El taller</h2>
        <ul className="filas">
          {r.trabajos.map(({ p, o }) => (
            <li key={o.folio}><Persona id={p.id}><b>{o.entrega === HOY ? "Hoy" : fechaCorta(o.entrega)}</b><span>{p.nombre}<small>{o.estado}. {o.detalle}</small></span></Persona></li>
          ))}
        </ul>
      </section>
      <section>
        <h2>La trastienda</h2>
        <p>Se están acabando {INVENTARIO_BAJO.map((i) => `${i.nombre.toLowerCase()} (${i.quedan} de ${i.minimo})`).join(", ")}.</p>
        <p>Tus datos están respaldados. Última copia: {RESPALDO.toLowerCase()}</p>
      </section>
    </>
  );
}

function Indice() {
  const [q, setQ] = useState("");
  const lista = [...buscar(q)].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  const letras = [...new Set(lista.map((p) => p.nombre[0]!))];
  return (
    <>
      <header className="portada con-accion">
        <h1>Pacientes</h1>
        <Accion className="boton">Nuevo paciente</Accion>
      </header>
      <label className="busca">
        <span>Buscar por nombre o teléfono</span>
        <input type="search" spellCheck={false} name="buscar" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      <p className="solo-lector" aria-live="polite">{lista.length} pacientes</p>
      {!lista.length && (
        <div className="vacio">
          <p className="entrada">No hay nadie que coincida con “{q}”.</p>
          <p>Revisa el nombre o el teléfono, o regístralo como paciente nuevo.</p>
          <Accion className="boton">Nuevo paciente</Accion>
        </div>
      )}
      {letras.map((letra) => (
        <section key={letra} className="capitulo">
          <h2 className="letra">{letra}</h2>
          <ul className="filas indice">
            {lista.filter((p) => p.nombre[0] === letra).map((p) => (
              <li key={p.id} data-paciente={p.id}>
                <Persona id={p.id}>
                  <span>{p.nombre}<small>{p.telefono}</small></span>
                  <em className={saldoVencido(p) ? "alerta" : undefined}>{saldo(p) ? `Debe ${dinero(saldo(p))}` : ""}</em>
                </Persona>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

function Reportaje() {
  const { ruta } = useMaqueta();
  const p = porId(ruta.id) ?? PACIENTES[0]!;
  const x = p.examen;
  return (
    <article>
      <header className="portada">
        <Enlace a={{ p: "pacientes" }} className="volver">Volver a pacientes</Enlace>
        <h1 data-nombre>{p.nombre}</h1>
        <p className="firma">{edad(p)} años. <a href={telHref(p.telefono)}>{p.telefono}</a> {p.correo ? <a href={"mailto:" + p.correo}>{p.correo}</a> : <span>Sin correo registrado.</span>}</p>
        {p.tutor && <p className="firma">Tutora: {p.tutor.nombre} ({p.tutor.parentesco.toLowerCase()}), <a href={telHref(p.tutor.telefono)}>{p.tutor.telefono}</a></p>}
        <p className="saldo">{saldo(p) ? <>Debe <strong className={saldoVencido(p) ? "alerta" : undefined}>{dinero(saldo(p))}</strong>{saldoVencido(p) ? ", vencido" : ""}</> : "Sin saldo pendiente"}</p>
        {saldo(p) > 0 && <Accion className="boton">Registrar abono</Accion>}
      </header>
      <section>
        <h2>La vista</h2>
        {x ? (
          <>
            <p>Último examen, {fechaLarga(x.fecha)}.</p>
            <table>
              <thead><tr><td /><th scope="col">Derecho</th><th scope="col">Izquierdo</th></tr></thead>
              <tbody>
                {([["Esfera", "esf"], ["Cilindro", "cil"], ["Eje", "eje"], ["Adición", "add"], ["Agudeza visual", "av"]] as const).map(([t, k]) => (
                  <tr key={k}><th scope="row">{t}</th><td>{x.od[k]}{k === "eje" ? "°" : ""}</td><td>{x.oi[k]}{k === "eje" ? "°" : ""}</td></tr>
                ))}
              </tbody>
            </table>
            <p>Distancia pupilar: <strong>{x.dp}</strong>. {x.nota}</p>
          </>
        ) : <p>Aún no tiene examen. Captúralo en su primera visita.</p>}
      </section>
      <section>
        <h2>Los lentes</h2>
        {!p.ordenes.length && <p>Todavía no hay órdenes.</p>}
        {p.ordenes.map((o) => (
          <div key={o.folio} className="orden">
            <h3>{o.detalle}</h3>
            <p>Orden {o.folio}, {fechaCorta(o.fecha)}. {o.estado}. Total {dinero(o.total)}; saldo {dinero(saldoOrden(p, o))}{saldoOrden(p, o) ? `, a pagar antes del ${fechaCorta(o.vence)}` : ""}.</p>
          </div>
        ))}
        {p.abonos.length > 0 && <h3 className="sub">Abonos</h3>}
        <ul className="filas">
          {p.abonos.map((a, i) => <li key={i}><div><b>{fechaCorta(a.fecha)}</b><span>{dinero(a.monto)}<small>{a.metodo}, orden {a.folio}</small></span></div></li>)}
        </ul>
      </section>
    </article>
  );
}

export default function Editorial() {
  const { ruta } = useMaqueta();
  return (
    <div className="d-editorial">
      <div className="cabecera">
        <Logo />
        <nav aria-label="Secciones">
          <Enlace a={{ p: "tablero" }} aria-current={ruta.p === "tablero" ? "page" : undefined}>Hoy</Enlace>
          <Enlace a={{ p: "pacientes" }} aria-current={ruta.p !== "tablero" ? "page" : undefined}>Pacientes</Enlace>
        </nav>
      </div>
      <main>
        {ruta.p === "tablero" ? <Portada /> : ruta.p === "pacientes" ? <Indice /> : <Reportaje />}
      </main>
      <footer>{FUTURAS}</footer>
    </div>
  );
}
