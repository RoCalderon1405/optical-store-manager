/** Tablero: cifras, antigüedad de saldos y taller por etapa a la vista; tablas densas. */
import { useState } from "react";
import { Accion, Enlace, FUTURAS, Logo, useMaqueta } from "../comun";
import { buscar, citaHoy, dinero, diaSemana, edad, fechaCorta, fechaLarga, HOY, INVENTARIO_BAJO, PACIENTES, porId, RESPALDO, RESUMEN, saldo, saldoOrden, saldoVencido, telHref, type Estado } from "../datos";
import "./tablero.css";

const Persona = ({ id, children }: { id: string; children: React.ReactNode }) => <Enlace a={{ p: "ficha", id }}>{children}</Enlace>;

function Panel() {
  const r = RESUMEN;
  const max = Math.max(...r.porDia.map((d) => d.monto));
  const etapas: Estado[] = ["Solicitado", "En proceso", "Listo"];
  return (
    <>
      <div className="titulo"><h1>Miércoles 23 de diciembre</h1><p>Respaldo al día. {RESPALDO}</p></div>
      <dl className="cifras">
        <div><dt>Cobrado hoy</dt><dd>{dinero(r.hoy)}</dd></div>
        <div><dt>Cobrado en la semana</dt><dd>{dinero(r.semana)}</dd></div>
        <div><dt>Por cobrar</dt><dd>{dinero(r.porCobrar)}</dd></div>
        <div className="mal"><dt>Vencido</dt><dd>{dinero(r.vencido)}</dd></div>
        <div><dt>Resultado de diciembre</dt><dd>{dinero(r.resultado)}</dd></div>
      </dl>
      <div className="rejilla">
        <section className="saldos">
          <h2>Saldos por cobrar y vencidos</h2>
          <table>
            <thead><tr><th scope="col">Paciente</th><th scope="col">Vence</th><th scope="col">Saldo</th></tr></thead>
            <tbody>
              {r.deudores.map((p) => {
                const o = p.ordenes.find((x) => saldoOrden(p, x) > 0)!;
                return (
                  <tr key={p.id}>
                    <td><Persona id={p.id}>{p.nombre}</Persona></td>
                    <td className={o.vence < HOY ? "mal" : undefined}>{fechaCorta(o.vence)}{o.vence < HOY && <small>Vencido</small>}</td>
                    <td>{dinero(saldo(p))}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
        <section className="taller">
          <h2>Trabajos por entregar ({r.trabajos.length})</h2>
          <div className="etapas">
            {etapas.map((e) => {
              const l = r.trabajos.filter(({ o }) => o.estado === e);
              return (
                <div key={e}>
                  <h3>{e} ({l.length})</h3>
                  <ul>{l.map(({ p, o }) => <li key={o.folio}><Persona id={p.id}><span>{p.nombre}</span><small>{o.folio}, {o.entrega === HOY ? "hoy" : fechaCorta(o.entrega)}</small></Persona></li>)}</ul>
                </div>
              );
            })}
          </div>
        </section>
        <section>
          <h2>Citas de hoy ({r.citas.length})</h2>
          <table>
            <thead><tr><th scope="col">Hora</th><th scope="col">Paciente</th><th scope="col">Motivo</th></tr></thead>
            <tbody>{r.citas.map((c) => <tr key={c.id}><td>{c.hora}</td><td><Persona id={c.id}>{c.p.nombre}</Persona></td><td>{c.motivo}</td></tr>)}</tbody>
          </table>
        </section>
        <section>
          <h2>Cobros por día de la semana</h2>
          <ul className="barras">
            {r.porDia.slice(0, 3).map((d) => (
              <li key={d.dia}>
                <span>{diaSemana(d.dia)} {Number(d.dia.slice(8))}</span>
                <span className="pista" aria-hidden="true"><i style={{ width: `${(d.monto / max) * 100}%` }} /></span>
                <b>{dinero(d.monto)}</b>
              </li>
            ))}
          </ul>
          <p className="nota">De jueves a domingo aún no hay cobros.</p>
        </section>
        <section>
          <h2>Resultado de diciembre</h2>
          <table className="cuenta">
            <tbody>
              <tr><th scope="row">Ventas</th><td>{dinero(r.ventas)}</td></tr>
              <tr><th scope="row">Costo de lentes</th><td>−{dinero(r.costos)}</td></tr>
              <tr><th scope="row">Gastos</th><td>−{dinero(r.gastos)}</td></tr>
              <tr className="total"><th scope="row">Resultado</th><td>{dinero(r.resultado)}</td></tr>
            </tbody>
          </table>
        </section>
        <section>
          <h2>Stock bajo</h2>
          <table>
            <thead><tr><th scope="col">Artículo</th><th scope="col">Hay</th><th scope="col">Mínimo</th></tr></thead>
            <tbody>{INVENTARIO_BAJO.map((i) => <tr key={i.nombre}><td>{i.nombre}</td><td>{i.quedan}</td><td>{i.minimo}</td></tr>)}</tbody>
          </table>
        </section>
      </div>
    </>
  );
}

const ORDEN = { nombre: "Nombre", saldo: "Mayor saldo", examen: "Examen reciente" } as const;

function Registro() {
  const [q, setQ] = useState("");
  const [orden, setOrden] = useState<keyof typeof ORDEN>("nombre");
  const lista = buscar(q).sort((a, b) =>
    orden === "saldo" ? saldo(b) - saldo(a) : orden === "examen" ? (b.examen?.fecha ?? "").localeCompare(a.examen?.fecha ?? "") : a.nombre.localeCompare(b.nombre, "es"));
  return (
    <>
      <div className="titulo"><h1>Pacientes</h1><Accion className="principal">Nuevo paciente</Accion></div>
      <div className="filtros">
        <input type="search" spellCheck={false} name="buscar" autoComplete="off" aria-label="Buscar por nombre o teléfono" placeholder="Buscar por nombre o teléfono…" value={q} onChange={(e) => setQ(e.target.value)} />
        <label>Ordenar por <select name="orden" value={orden} onChange={(e) => setOrden(e.target.value as keyof typeof ORDEN)}>{Object.entries(ORDEN).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      </div>
      <section>
        {lista.length ? (
          <table className="registro">
            <thead><tr><th scope="col">Nombre</th><th scope="col">Teléfono</th><th scope="col">Edad</th><th scope="col">Último examen</th><th scope="col">Situación</th><th scope="col">Saldo</th></tr></thead>
            <tbody>
              {lista.map((p) => (
                <tr key={p.id} data-paciente={p.id}>
                  <td><Persona id={p.id}>{p.nombre}</Persona></td>
                  <td>{p.telefono}</td>
                  <td>{edad(p)} años</td>
                  <td>{p.examen ? fechaCorta(p.examen.fecha) : "Sin examen"}</td>
                  <td>{citaHoy(p) ? `Cita ${citaHoy(p)!.hora}` : p.ordenes.find((o) => o.estado !== "Entregado")?.estado ?? (saldo(p) > 0 ? "Debe saldo" : "Al corriente")}</td>
                  <td className={saldoVencido(p) ? "mal" : undefined}>{dinero(saldo(p))}{saldoVencido(p) > 0 && <small>Vencido</small>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="vacio"><p><b>Ningún paciente coincide con “{q}”.</b></p><p>Prueba con parte del apellido o con el teléfono.</p><Accion className="principal">Nuevo paciente</Accion></div>
        )}
      </section>
    </>
  );
}

function Hoja() {
  const { ruta } = useMaqueta();
  const p = porId(ruta.id) ?? PACIENTES[0]!;
  const x = p.examen;
  const cargos = p.ordenes.reduce((n, o) => n + o.total, 0);
  const movimientos = [...p.ordenes.map((o) => ({ fecha: o.fecha, concepto: `Orden ${o.folio}`, cargo: o.total, pago: 0 })), ...p.abonos.map((a) => ({ fecha: a.fecha, concepto: `${a.metodo}, ${a.folio}`, cargo: 0, pago: a.monto }))]
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || b.cargo - a.cargo);
  let corre = 0;
  return (
    <>
      <div className="titulo">
        <div><Enlace a={{ p: "pacientes" }} className="volver">Pacientes</Enlace><h1 data-nombre>{p.nombre}</h1></div>
        <div className="acciones">{saldo(p) > 0 && <Accion className="principal">Registrar abono</Accion>}<Accion>Nueva orden</Accion></div>
      </div>
      <dl className="cifras tres">
        <div><dt>Comprado</dt><dd>{dinero(cargos)}</dd></div>
        <div><dt>Abonado</dt><dd>{dinero(cargos - saldo(p))}</dd></div>
        <div className={saldoVencido(p) ? "mal" : undefined}><dt>{saldoVencido(p) ? "Saldo vencido" : "Saldo"}</dt><dd>{dinero(saldo(p))}</dd></div>
      </dl>
      <div className="rejilla ficha">
        <section>
          <h2>Contacto</h2>
          <dl className="datos">
            <div><dt>Teléfono</dt><dd><a href={telHref(p.telefono)}>{p.telefono}</a></dd></div>
            <div><dt>Correo</dt><dd>{p.correo ?? "Sin correo"}</dd></div>
            <div><dt>Nacimiento</dt><dd>{fechaLarga(p.nacimiento)} ({edad(p)} años)</dd></div>
            {p.tutor && <div><dt>Tutor</dt><dd>{p.tutor.nombre}, {p.tutor.parentesco.toLowerCase()}<a href={telHref(p.tutor.telefono)}>{p.tutor.telefono}</a></dd></div>}
          </dl>
        </section>
        <section className="ancha">
          <h2>Último examen{x && `, ${fechaLarga(x.fecha)}`}</h2>
          {x ? (
            <>
              <table className="rx">
                <thead><tr><th scope="col">Ojo</th><th scope="col">Esfera</th><th scope="col">Cilindro</th><th scope="col">Eje</th><th scope="col">Adición</th><th scope="col">AV</th></tr></thead>
                <tbody>{([["OD", x.od], ["OI", x.oi]] as const).map(([t, o]) => <tr key={t}><th scope="row">{t}</th><td>{o.esf}</td><td>{o.cil}</td><td>{o.eje}°</td><td>{o.add}</td><td>{o.av}</td></tr>)}</tbody>
              </table>
              <p className="nota">Distancia pupilar {x.dp}. {x.nota}</p>
            </>
          ) : <p className="nota">Sin examen registrado.</p>}
        </section>
        <section className="ancha">
          <h2>Órdenes</h2>
          {p.ordenes.length ? (
            <ul className="ordenes">{p.ordenes.map((o) => <li key={o.folio}><b>{o.detalle}</b><span>{o.folio}. {o.estado}. Entrega {fechaCorta(o.entrega)}, vence {fechaCorta(o.vence)}.</span></li>)}</ul>
          ) : <p className="nota">Sin órdenes.</p>}
        </section>
        <section>
          <h2>Cargos y abonos</h2>
          {movimientos.length ? (
            <table>
              <thead><tr><th scope="col">Movimiento</th><th scope="col">Importe</th><th scope="col">Saldo</th></tr></thead>
              <tbody>{movimientos.map((m, i) => { corre += m.cargo - m.pago; return <tr key={i}><td>{m.concepto}<small>{fechaCorta(m.fecha)}</small></td><td>{m.pago ? "−" + dinero(m.pago) : dinero(m.cargo)}</td><td>{dinero(corre)}</td></tr>; })}</tbody>
            </table>
          ) : <p className="nota">Sin movimientos.</p>}
        </section>
      </div>
    </>
  );
}

export default function Tablero() {
  const { ruta } = useMaqueta();
  return (
    <div className="d-tablero">
      <header>
        <Logo />
        <nav aria-label="Secciones">
          <Enlace a={{ p: "tablero" }} aria-current={ruta.p === "tablero" ? "page" : undefined}>Tablero</Enlace>
          <Enlace a={{ p: "pacientes" }} aria-current={ruta.p !== "tablero" ? "page" : undefined}>Pacientes</Enlace>
        </nav>
        <p>{FUTURAS}</p>
      </header>
      <main>{ruta.p === "tablero" ? <Panel /> : ruta.p === "pacientes" ? <Registro /> : <Hoja />}</main>
    </div>
  );
}
