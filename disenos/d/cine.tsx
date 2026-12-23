/** Cinematográfica: una escena a la vez. El siguiente paciente es el protagonista y la graduación se ve como dos lentes. */
import { useState } from "react";
import { Accion, Enlace, FUTURAS, Logo, useMaqueta } from "../comun";
import { AHORA, buscar, citaHoy, dinero, edad, fechaCorta, fechaLarga, HOY, iniciales, INVENTARIO_BAJO, PACIENTES, porId, RESPALDO, RESUMEN, saldo, saldoOrden, saldoVencido, telHref, type Ojo } from "../datos";
import "./cine.css";

const minutos = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3));

function Funcion() {
  const r = RESUMEN;
  const sigue = r.citas.find((c) => c.hora >= AHORA)!;
  return (
    <>
      <section className="estelar" aria-labelledby="sigue">
        <p>Sigue a las {sigue.hora}. Faltan {minutos(sigue.hora) - minutos(AHORA)} minutos.</p>
        <h1 id="sigue">{sigue.p.nombre}</h1>
        <p>{sigue.motivo}</p>
        <Enlace a={{ p: "ficha", id: sigue.id }} className="boton">Abrir su ficha</Enlace>
      </section>
      <section aria-label="Citas de hoy">
        <h2>El resto del día</h2>
        <ul className="carrete">
          {r.citas.map((c) => (
            <li key={c.id}><Enlace a={{ p: "ficha", id: c.id }} className={c.hora < AHORA ? "antes" : undefined}><b>{c.hora}</b><span>{c.p.nombre}</span><small>{c.motivo}</small></Enlace></li>
          ))}
        </ul>
      </section>
      <section className="dinero" aria-label="Dinero">
        <div className="protagonista"><h2>Cobrado hoy</h2><p>{dinero(r.hoy)}</p></div>
        <dl>
          <div><dt>En la semana</dt><dd>{dinero(r.semana)}</dd></div>
          <div><dt>Por cobrar</dt><dd>{dinero(r.porCobrar)}</dd></div>
          <div><dt>Vencido</dt><dd className="alerta">{dinero(r.vencido)}</dd></div>
          <div><dt>Resultado de diciembre</dt><dd>{dinero(r.resultado)}</dd></div>
        </dl>
      </section>
      <div className="par">
        <section>
          <h2>{r.trabajos.length} trabajos por entregar</h2>
          <ul>{r.trabajos.map(({ p, o }) => <li key={o.folio}><Enlace a={{ p: "ficha", id: p.id }}><span>{p.nombre}<small>{o.estado}</small></span><b>{o.entrega === HOY ? "Hoy" : fechaCorta(o.entrega)}</b></Enlace></li>)}</ul>
        </section>
        <section>
          <h2>Saldos vencidos</h2>
          <ul>{r.vencidos.map((p) => <li key={p.id}><Enlace a={{ p: "ficha", id: p.id }}><span>{p.nombre}<small>{p.telefono}</small></span><b className="alerta">{dinero(saldoVencido(p))}</b></Enlace></li>)}</ul>
          <h2>Stock bajo</h2>
          <ul>{INVENTARIO_BAJO.map((i) => <li key={i.nombre}><div><span>{i.nombre}</span><b>{i.quedan} de {i.minimo}</b></div></li>)}</ul>
          <p className="tenue">Respaldo al día. {RESPALDO}</p>
        </section>
      </div>
    </>
  );
}

function Reparto() {
  const [q, setQ] = useState("");
  const lista = buscar(q);
  return (
    <>
      <div className="titulo"><h1>Pacientes</h1><Accion className="boton">Nuevo paciente</Accion></div>
      <input type="search" spellCheck={false} name="buscar" autoComplete="off" aria-label="Buscar por nombre o teléfono" placeholder="¿A quién buscas?" value={q} onChange={(e) => setQ(e.target.value)} />
      {!lista.length && <div className="vacio"><p>Nadie con “{q}”.</p><span>Revisa cómo está escrito o regístralo con “Nuevo paciente”.</span></div>}
      <ul className="reparto">
        {lista.map((p) => (
          <li key={p.id} data-paciente={p.id}>
            <Enlace a={{ p: "ficha", id: p.id }}>
              <span className="lente" aria-hidden="true">{iniciales(p)}</span>
              <span className="quien"><strong>{p.nombre}</strong><small>{citaHoy(p) ? `Viene hoy a las ${citaHoy(p)!.hora}` : p.telefono}</small></span>
              {saldo(p) > 0 && <em className={saldoVencido(p) ? "alerta" : undefined}>{dinero(saldo(p))}<small>{saldoVencido(p) ? "Vencido" : "Por cobrar"}</small></em>}
            </Enlace>
          </li>
        ))}
      </ul>
    </>
  );
}

/** El eje se dibuja como en una montura de prueba: 0° a la derecha, en sentido antihorario. */
function Lente({ titulo, o }: { titulo: string; o: Ojo }) {
  return (
    <div className="cristal">
      <h3>{titulo}</h3>
      <div className="aro">
        <svg viewBox="0 0 100 100" aria-hidden="true">{o.cil !== "—" && <path d="M1 50h14M85 50h14" transform={`rotate(${-o.eje} 50 50)`} />}</svg>
        <dl><dt>Esfera</dt><dd>{o.esf}</dd></dl>
      </div>
      <dl className="resto">
        <div><dt>Cilindro</dt><dd>{o.cil}</dd></div>
        <div><dt>Eje</dt><dd>{o.eje}°</dd></div>
        <div><dt>Adición</dt><dd>{o.add}</dd></div>
        <div><dt>Agudeza</dt><dd>{o.av}</dd></div>
      </dl>
    </div>
  );
}

function Primer() {
  const { ruta } = useMaqueta();
  const p = porId(ruta.id) ?? PACIENTES[0]!;
  const x = p.examen;
  return (
    <>
      <div className="estelar ficha">
        <Enlace a={{ p: "pacientes" }} className="volver">Volver a pacientes</Enlace>
        <h1 data-nombre>{p.nombre}</h1>
        <p>{edad(p)} años. {p.correo ?? "Sin correo"}</p>
        <a className="boton claro" href={telHref(p.telefono)}>Llamar al {p.telefono}</a>
        {p.tutor && <p className="tutor">Tutora: {p.tutor.nombre}, {p.tutor.parentesco.toLowerCase()}. <a href={telHref(p.tutor.telefono)}>{p.tutor.telefono}</a></p>}
      </div>
      <div className="cobro">
        <div><h2>{saldoVencido(p) ? "Saldo vencido" : "Saldo"}</h2><p className={saldoVencido(p) ? "alerta" : undefined}>{dinero(saldo(p))}</p></div>
        {saldo(p) > 0 && <Accion className="boton">Registrar abono</Accion>}
      </div>
      <section className="vista">
        <h2>{x ? `Graduación del ${fechaLarga(x.fecha)}` : "Graduación"}</h2>
        {x ? (
          <>
            <div className="lentes"><Lente titulo="Ojo derecho" o={x.od} /><Lente titulo="Ojo izquierdo" o={x.oi} /></div>
            <p className="tenue">Distancia pupilar {x.dp}. {x.nota}</p>
          </>
        ) : <p className="tenue">Todavía no hay examen. Es su primera visita.</p>}
      </section>
      <div className="par">
        <section>
          <h2>Órdenes</h2>
          {!p.ordenes.length && <p className="tenue">Sin órdenes.</p>}
          <ul>{p.ordenes.map((o) => <li key={o.folio}><div><span>{o.detalle}<small>{o.folio}, {fechaCorta(o.fecha)}. {o.estado}. Total {dinero(o.total)}{saldoOrden(p, o) ? `, vence ${fechaCorta(o.vence)}` : ""}</small></span></div></li>)}</ul>
        </section>
        <section>
          <h2>Abonos</h2>
          {!p.abonos.length && <p className="tenue">Sin abonos.</p>}
          <ul>{p.abonos.map((a, i) => <li key={i}><div><span>{fechaCorta(a.fecha)}<small>{a.metodo}, orden {a.folio}</small></span><b>{dinero(a.monto)}</b></div></li>)}</ul>
        </section>
      </div>
    </>
  );
}

export default function Cine() {
  const { ruta } = useMaqueta();
  return (
    <div className="d-cine">
      <header><Logo oscuro /><p>{FUTURAS}</p></header>
      <main>{ruta.p === "tablero" ? <Funcion /> : ruta.p === "pacientes" ? <Reparto /> : <Primer />}</main>
      <nav aria-label="Secciones">
        <Enlace a={{ p: "tablero" }} aria-current={ruta.p === "tablero" ? "page" : undefined}>Hoy</Enlace>
        <Enlace a={{ p: "pacientes" }} aria-current={ruta.p !== "tablero" ? "page" : undefined}>Pacientes</Enlace>
      </nav>
    </div>
  );
}
