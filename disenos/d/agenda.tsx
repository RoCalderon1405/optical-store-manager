/** Agenda primero: la pantalla principal es el día en una línea de tiempo; todo se ordena por cuándo pasa. */
import { useState, type CSSProperties } from "react";
import { Accion, Enlace, FUTURAS, Logo, useMaqueta } from "../comun";
import { AHORA, buscar, citaHoy, CITAS, dinero, diaSemana, edad, fechaCorta, fechaDia, fechaLarga, HOY, INVENTARIO_BAJO, PACIENTES, porId, RESPALDO, RESUMEN, saldo, saldoOrden, saldoVencido, telHref, type Paciente } from "../datos";
import "./agenda.css";

const INICIO = 9 * 60, FIN = 19 * 60;
const min = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3));
const lugar = (h: string) => ({ "--t": min(h) - INICIO }) as CSSProperties;

function Dia() {
  const [dia, setDia] = useState(HOY);
  const r = RESUMEN;
  const citas = CITAS.filter((c) => c.dia === dia);
  const entregas = r.trabajos.filter(({ o }) => o.entrega === dia);
  return (
    <div className="dia">
      <div className="centro">
        <h1>{fechaDia(dia)}</h1>
        <div className="semana" role="group" aria-label="Días de esta semana">
          {r.porDia.map(({ dia: d }) => {
            const n = CITAS.filter((c) => c.dia === d).length;
            return (
              <button key={d} type="button" aria-pressed={d === dia} onClick={() => setDia(d)} aria-label={`${fechaDia(d)}, ${n} citas`}>
                <span>{diaSemana(d).slice(0, 2)}</span><b>{Number(d.slice(8))}</b><i aria-hidden="true">{"•".repeat(n) || " "}</i>
              </button>
            );
          })}
        </div>
        <p className="conteo">{citas.length} citas y {entregas.length} entregas prometidas</p>
        {entregas.length > 0 && (
          <ul className="entregas" aria-label="Entregas prometidas para el día">
            {entregas.map(({ p, o }) => (
              <li key={o.folio}><Enlace a={{ p: "ficha", id: p.id }}><b>Entregar a {p.nombre}</b><span>{o.estado} · {saldoOrden(p, o) ? "cobrar " + dinero(saldoOrden(p, o)) : "pagado"}</span></Enlace></li>
            ))}
          </ul>
        )}
        {!citas.length && <p className="libre">No hay citas este día.</p>}
        <div className="linea">
          {Array.from({ length: (FIN - INICIO) / 60 + 1 }, (_, i) => (
            <div key={i} className="hora" style={{ "--t": i * 60 } as CSSProperties} aria-hidden="true">{9 + i}:00</div>
          ))}
          <ol>
            {citas.map((c) => {
              const p = porId(c.id)!;
              return (
                <li key={c.id} style={lugar(c.hora)} className={dia === HOY && c.hora < AHORA ? "pasada" : undefined}>
                  <Enlace a={{ p: "ficha", id: c.id }}><b>{c.hora}</b><span><strong>{p.nombre}</strong>{c.motivo}{saldo(p) > 0 && ` · debe ${dinero(saldo(p))}`}</span></Enlace>
                </li>
              );
            })}
          </ol>
          {dia === HOY && <div className="ahora" style={lugar(AHORA)}><span>{AHORA}</span></div>}
        </div>
        <Accion className="boton">Nueva cita</Accion>
      </div>
      <div className="lado">
        <section>
          <h2>Cierre del día</h2>
          <dl>
            <div><dt>Cobrado hoy</dt><dd>{dinero(r.hoy)}</dd></div>
            <div><dt>Cobrado en la semana</dt><dd>{dinero(r.semana)}</dd></div>
            <div><dt>Resultado de diciembre</dt><dd>{dinero(r.resultado)}</dd></div>
          </dl>
        </section>
        <section>
          <h2>Pendiente sin hora</h2>
          <p>Por cobrar {dinero(r.porCobrar)}; vencido <strong className="alerta">{dinero(r.vencido)}</strong>.</p>
          <ul>{r.vencidos.map((p) => <li key={p.id}><Enlace a={{ p: "ficha", id: p.id }}><span>{p.nombre}</span><b className="alerta">{dinero(saldoVencido(p))}</b></Enlace></li>)}</ul>
        </section>
        <section>
          <h2>Trabajos por entregar ({r.trabajos.length})</h2>
          <ul>{r.trabajos.map(({ p, o }) => <li key={o.folio}><Enlace a={{ p: "ficha", id: p.id }}><span>{p.nombre}<small>{o.estado}</small></span><b>{o.entrega === HOY ? "hoy" : fechaCorta(o.entrega)}</b></Enlace></li>)}</ul>
        </section>
        <section>
          <h2>Por resurtir</h2>
          <ul>{INVENTARIO_BAJO.map((i) => <li key={i.nombre}><div><span>{i.nombre}</span><b>quedan {i.quedan}</b></div></li>)}</ul>
          <p className="tenue">Respaldo al día. {RESPALDO}</p>
        </section>
      </div>
    </div>
  );
}

const GRUPOS: [string, (p: Paciente) => boolean][] = [
  ["Vienen hoy", (p) => !!citaHoy(p)],
  ["Tienen cita próxima", (p) => !citaHoy(p) && CITAS.some((c) => c.id === p.id && c.dia > HOY)],
  ["Con trabajo en curso", (p) => !citaHoy(p) && !CITAS.some((c) => c.id === p.id && c.dia > HOY) && p.ordenes.some((o) => o.estado !== "Entregado")],
];

function Personas() {
  const [q, setQ] = useState("");
  const lista = buscar(q);
  const cuando = (p: Paciente) => CITAS.find((c) => c.id === p.id && c.dia >= HOY);
  const orden = (p: Paciente) => { const c = cuando(p); return c ? c.dia + c.hora : (p.ordenes.find((o) => o.estado !== "Entregado")?.entrega ?? p.nombre); };
  const grupos = GRUPOS.map(([t, f]) => [t, lista.filter(f).sort((a, b) => orden(a).localeCompare(orden(b)))] as const);
  const resto = lista.filter((p) => !GRUPOS.some(([, f]) => f(p)));
  return (
    <div className="personas">
      <div className="titulo"><h1>Pacientes</h1><Accion className="boton">Nuevo paciente</Accion></div>
      <input type="search" spellCheck={false} name="buscar" autoComplete="off" aria-label="Buscar por nombre o teléfono" placeholder="Buscar por nombre o teléfono…" value={q} onChange={(e) => setQ(e.target.value)} />
      {!lista.length && <p className="libre">No encontramos a “{q}”. Revisa cómo está escrito o usa “Nuevo paciente”.</p>}
      {[...grupos, ["Sin pendientes de agenda", resto] as const].filter(([, l]) => l.length).map(([titulo, l]) => (
        <section key={titulo}>
          <h2>{titulo}</h2>
          <ul>
            {l.map((p) => {
              const cita = cuando(p);
              const o = p.ordenes.find((x) => x.estado !== "Entregado");
              return (
                <li key={p.id} data-paciente={p.id}>
                  <Enlace a={{ p: "ficha", id: p.id }}>
                    <b className="cuando">{cita ? (cita.dia === HOY ? cita.hora : fechaCorta(cita.dia)) : o ? fechaCorta(o.entrega) : "—"}</b>
                    <span><strong>{p.nombre}</strong><small>{p.telefono}{saldo(p) > 0 && <em className={saldoVencido(p) ? "alerta" : undefined}> · debe {dinero(saldo(p))}{saldoVencido(p) ? " vencido" : ""}</em>}</small></span>
                  </Enlace>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Historia() {
  const { ruta } = useMaqueta();
  const p = porId(ruta.id) ?? PACIENTES[0]!;
  const x = p.examen;
  const hechos = [
    ...CITAS.filter((c) => c.id === p.id && c.dia >= HOY).map((c) => ({ fecha: c.dia, tipo: "cita", titulo: `Cita a las ${c.hora}`, texto: c.motivo })),
    ...p.ordenes.map((o) => ({ fecha: o.fecha, tipo: "orden", titulo: `Orden ${o.folio}: ${o.estado.toLowerCase()}`, texto: `${o.detalle}. Total ${dinero(o.total)}, debe ${dinero(saldoOrden(p, o))}. Entrega ${fechaCorta(o.entrega)}; límite de pago ${fechaCorta(o.vence)}.` })),
    ...p.abonos.map((a) => ({ fecha: a.fecha, tipo: "abono", titulo: `Abono de ${dinero(a.monto)}`, texto: `${a.metodo}, orden ${a.folio}` })),
    ...(x ? [{ fecha: x.fecha, tipo: "examen", titulo: "Examen de la vista", texto: x.nota || "Graduación actual" }] : []),
  ].sort((a, b) => b.fecha.localeCompare(a.fecha));
  return (
    <div className="historia">
      <Enlace a={{ p: "pacientes" }} className="volver">Volver a pacientes</Enlace>
      <div className="encabezado">
        <h1 data-nombre>{p.nombre}</h1>
        <p>{edad(p)} años · {p.correo ?? "Sin correo"}</p>
        {p.tutor && <p>{p.tutor.parentesco}: {p.tutor.nombre} · {p.tutor.telefono}</p>}
        <div className="acciones">
          <a className="boton" href={telHref(p.tutor?.telefono ?? p.telefono)}>Llamar al {p.tutor?.telefono ?? p.telefono}</a>
          <Accion className="boton">Agendar cita</Accion>
        </div>
      </div>
      <div className="columnas">
        <aside>
          <section className={"deuda" + (saldoVencido(p) ? " vencida" : "")}>
            <h2>{saldoVencido(p) ? "Saldo vencido" : "Saldo"}</h2>
            <p>{dinero(saldo(p))}</p>
            {saldo(p) > 0 && <Accion className="boton">Registrar abono</Accion>}
          </section>
          <section>
            <h2>Graduación actual</h2>
            {x ? (
              <>
                <table>
                  <thead><tr><th scope="col">Ojo</th><th scope="col">Esf.</th><th scope="col">Cil.</th><th scope="col">Eje</th><th scope="col">Add.</th><th scope="col">AV</th></tr></thead>
                  <tbody>{([["OD", x.od], ["OI", x.oi]] as const).map(([t, o]) => <tr key={t}><th scope="row">{t}</th><td>{o.esf}</td><td>{o.cil}</td><td>{o.eje}°</td><td>{o.add}</td><td>{o.av}</td></tr>)}</tbody>
                </table>
                <p>Distancia pupilar {x.dp}. {fechaLarga(x.fecha)}.</p>
              </>
            ) : <p>Sin examen todavía.</p>}
          </section>
        </aside>
        <section className="tiempo">
          <h2>Historia</h2>
          {!hechos.length && <p>Aún no hay movimientos.</p>}
          <ol>{hechos.map((h, i) => <li key={i} className={h.tipo}><time dateTime={h.fecha}>{h.fecha === HOY ? "Hoy" : fechaCorta(h.fecha)}</time><div><h3>{h.titulo}</h3><p>{h.texto}</p></div></li>)}</ol>
        </section>
      </div>
    </div>
  );
}

export default function Agenda() {
  const { ruta } = useMaqueta();
  return (
    <div className="d-agenda">
      <header>
        <Logo />
        <nav aria-label="Secciones">
          <Enlace a={{ p: "tablero" }} aria-current={ruta.p === "tablero" ? "page" : undefined}>Día</Enlace>
          <Enlace a={{ p: "pacientes" }} aria-current={ruta.p !== "tablero" ? "page" : undefined}>Pacientes</Enlace>
        </nav>
        <p className="futuras">{FUTURAS}</p>
      </header>
      <main>{ruta.p === "tablero" ? <Dia /> : ruta.p === "pacientes" ? <Personas /> : <Historia />}<p className="futuras pie">{FUTURAS}</p></main>
    </div>
  );
}
