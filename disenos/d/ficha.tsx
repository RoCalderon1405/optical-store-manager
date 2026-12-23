/** Lista y ficha: la lista nunca se va en computadora; las cifras son filtros de esa lista. */
import { useState } from "react";
import { Accion, Enlace, FUTURAS, Logo, useMaqueta } from "../comun";
import { buscar, citaHoy, dinero, edad, fechaCorta, fechaLarga, HOY, iniciales, INVENTARIO_BAJO, PACIENTES, porId, RESPALDO, RESUMEN, saldo, saldoOrden, saldoVencido, telHref, type Paciente } from "../datos";
import "./ficha.css";

const FILTROS = {
  todos: ["Todos", () => true],
  hoy: ["Cita hoy", (p: Paciente) => !!citaHoy(p)],
  entregar: ["Por entregar", (p: Paciente) => p.ordenes.some((o) => o.estado !== "Entregado")],
  saldo: ["Con saldo", (p: Paciente) => saldo(p) > 0],
  vencido: ["Vencidos", (p: Paciente) => saldoVencido(p) > 0],
} as const satisfies Record<string, readonly [string, (p: Paciente) => boolean]>;
type Filtro = keyof typeof FILTROS;

function Resumen({ filtrar }: { filtrar: (f: Filtro) => void }) {
  const r = RESUMEN;
  const Fila = ({ f, titulo, valor, nota, alerta }: { f: Filtro; titulo: string; valor: string; nota: string; alerta?: boolean }) => (
    <li><Enlace a={{ p: "pacientes" }} onClick={() => filtrar(f)}><span><b>{titulo}</b><small>{nota}</small></span><em className={alerta ? "alerta" : undefined}>{valor}</em></Enlace></li>
  );
  return (
    <div className="resumen">
      <h1>Resumen de hoy</h1>
      <p className="tenue">Miércoles 23 de diciembre</p>
      <h2>Cada renglón filtra la lista</h2>
      <ul className="grupo">
        <Fila f="hoy" titulo="Citas de hoy" valor={String(r.citas.length)} nota={r.citas.map((c) => `${c.hora} ${c.p.nombre.split(" ")[0]}`).join(", ")} />
        <Fila f="entregar" titulo="Trabajos por entregar" valor={String(r.trabajos.length)} nota={`${r.trabajos.filter(({ o }) => o.estado === "Listo").length} ya están listos`} />
        <Fila f="saldo" titulo="Saldos por cobrar" valor={dinero(r.porCobrar)} nota={`${r.deudores.length} personas`} />
        <Fila f="vencido" titulo="Saldos vencidos" valor={dinero(r.vencido)} nota={`${r.vencidos.length} personas`} alerta />
      </ul>
      <h2>Dinero</h2>
      <dl className="grupo">
        <div><dt>Cobrado hoy</dt><dd>{dinero(r.hoy)}</dd></div>
        <div><dt>Cobrado en la semana</dt><dd>{dinero(r.semana)}</dd></div>
        <div><dt>Resultado de diciembre<small>Ventas menos costo y gastos</small></dt><dd>{dinero(r.resultado)}</dd></div>
      </dl>
      <h2>Stock bajo</h2>
      <dl className="grupo">{INVENTARIO_BAJO.map((i) => <div key={i.nombre}><dt>{i.nombre}<small>Mínimo {i.minimo}</small></dt><dd>{i.quedan}</dd></div>)}</dl>
      <p className="tenue">Respaldo al día. {RESPALDO}</p>
      <p className="tenue">{FUTURAS}</p>
    </div>
  );
}

/** Panel derecho mientras no se elige a nadie: lo que suma la lista filtrada (solo computadora). */
function Seleccion({ lista, titulo }: { lista: Paciente[]; titulo: string }) {
  const debe = lista.reduce((n, p) => n + saldo(p), 0);
  return (
    <div className="detalle seleccion">
      <h1>Elige a un paciente</h1>
      <p className="tenue">La lista muestra “{titulo}”.</p>
      <dl className="grupo">
        <div><dt>Personas en la lista</dt><dd>{lista.length}</dd></div>
        <div><dt>Suman de saldo</dt><dd>{dinero(debe)}</dd></div>
        <div><dt>Vencido</dt><dd>{dinero(lista.reduce((n, p) => n + saldoVencido(p), 0))}</dd></div>
      </dl>
    </div>
  );
}

function Detalle() {
  const { ruta } = useMaqueta();
  const p = porId(ruta.id) ?? PACIENTES[0]!;
  const x = p.examen;
  return (
    <div className="detalle">
      <Enlace a={{ p: "pacientes" }} className="volver">‹ Pacientes</Enlace>
      <div className="quien">
        <span className="inicial" aria-hidden="true">{iniciales(p)}</span>
        <div>
          <h1 data-nombre>{p.nombre}</h1>
          <p className="tenue">{edad(p)} años, nació el {fechaLarga(p.nacimiento)}</p>
        </div>
      </div>
      <dl className="grupo contacto">
        <div><dt>Teléfono</dt><dd><a href={telHref(p.telefono)}>{p.telefono}</a></dd></div>
        <div><dt>Correo</dt><dd>{p.correo ? <a href={"mailto:" + p.correo}>{p.correo}</a> : "Sin correo"}</dd></div>
        {p.tutor && <div><dt>{p.tutor.parentesco} (tutora)</dt><dd>{p.tutor.nombre}<a href={telHref(p.tutor.telefono)}>{p.tutor.telefono}</a></dd></div>}
      </dl>
      <div className="saldo">
        <div><span>Saldo</span><b className={saldoVencido(p) ? "alerta" : undefined}>{dinero(saldo(p))}</b>{saldoVencido(p) > 0 && <strong className="alerta">Vencido desde el {fechaCorta(p.ordenes.find((o) => o.vence < HOY && saldoOrden(p, o))!.vence)}</strong>}</div>
        {saldo(p) > 0 && <Accion className="principal">Registrar abono</Accion>}
      </div>
      <h2>Último examen</h2>
      {x ? (
        <>
          <div className="grupo">
            <table>
              <thead><tr><th scope="col">Ojo</th><th scope="col">Esfera</th><th scope="col">Cilindro</th><th scope="col">Eje</th><th scope="col">Adición</th><th scope="col">A. visual</th></tr></thead>
              <tbody>{([["Derecho", x.od], ["Izquierdo", x.oi]] as const).map(([t, o]) => <tr key={t}><th scope="row">{t}</th><td data-t="Esfera">{o.esf}</td><td data-t="Cilindro">{o.cil}</td><td data-t="Eje">{o.eje}°</td><td data-t="Adición">{o.add}</td><td data-t="A. visual">{o.av}</td></tr>)}</tbody>
            </table>
          </div>
          <p className="tenue">{fechaLarga(x.fecha)}. Distancia pupilar {x.dp}. {x.nota}</p>
        </>
      ) : <p className="tenue">Sin examen. Se captura en la primera visita.</p>}
      <h2>Órdenes</h2>
      {p.ordenes.length ? (
        <ul className="grupo">{p.ordenes.map((o) => <li key={o.folio}><div><span><b>{o.detalle}</b><small>{o.folio}, {fechaCorta(o.fecha)}. {o.estado}. Entrega {fechaCorta(o.entrega)}.</small></span><em>{dinero(o.total)}<small>debe {dinero(saldoOrden(p, o))}</small></em></div></li>)}</ul>
      ) : <p className="tenue">Sin órdenes. <Accion className="liga">Crear la primera</Accion></p>}
      {p.abonos.length > 0 && (
        <>
          <h2>Abonos</h2>
          <ul className="grupo">{p.abonos.map((a, i) => <li key={i}><div><span>{fechaCorta(a.fecha)}<small>{a.metodo}, orden {a.folio}</small></span><em>{dinero(a.monto)}</em></div></li>)}</ul>
        </>
      )}
    </div>
  );
}

export default function ListaFicha() {
  const { ruta } = useMaqueta();
  const [q, setQ] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const lista = buscar(q, PACIENTES.filter(FILTROS[filtro][1])).sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  return (
    <div className="d-ficha" data-vista={ruta.p}>
      <nav aria-label="Secciones">
        <Logo />
        <Enlace a={{ p: "tablero" }} aria-current={ruta.p === "tablero" ? "page" : undefined}>Resumen</Enlace>
        <Enlace a={{ p: "pacientes" }} aria-current={ruta.p !== "tablero" ? "page" : undefined}>Pacientes</Enlace>
      </nav>
      <div className="lista">
        <div className="cabeza">
          <div><h2 className="titulo">Pacientes</h2><Accion className="principal">Nuevo paciente</Accion></div>
          <input type="search" spellCheck={false} name="buscar" autoComplete="off" aria-label="Buscar por nombre o teléfono" placeholder="Buscar…" value={q} onChange={(e) => setQ(e.target.value)} />
          <label>
            <span>Mostrar</span>
            <select name="filtro" value={filtro} onChange={(e) => setFiltro(e.target.value as Filtro)}>
              {Object.entries(FILTROS).map(([k, [t, f]]) => <option key={k} value={k}>{t} ({PACIENTES.filter(f).length})</option>)}
            </select>
          </label>
        </div>
        {lista.length ? (
          <ul>
            {lista.map((p) => (
              <li key={p.id} data-paciente={p.id}>
                <Enlace a={{ p: "ficha", id: p.id }} aria-current={ruta.p === "ficha" && ruta.id === p.id ? "true" : undefined}>
                  <span className="inicial" aria-hidden="true">{iniciales(p)}</span>
                  <span className="datos"><b>{p.nombre}</b><small>{citaHoy(p) ? `Cita hoy ${citaHoy(p)!.hora}` : p.telefono}</small></span>
                  {saldo(p) > 0 && <em className={saldoVencido(p) ? "alerta" : undefined}>{dinero(saldo(p))}{saldoVencido(p) > 0 && <small>Vencido</small>}</em>}
                </Enlace>
              </li>
            ))}
          </ul>
        ) : (
          <div className="vacio">
            <p><b>Sin resultados</b></p>
            <p className="tenue">Nadie coincide con “{q}” en “{FILTROS[filtro][0]}”.</p>
            <button type="button" className="liga" onClick={() => { setQ(""); setFiltro("todos"); }}>Ver a todos</button>
          </div>
        )}
      </div>
      <main>{ruta.p === "ficha" ? <Detalle /> : ruta.p === "pacientes" ? <Seleccion lista={lista} titulo={FILTROS[filtro][0]} /> : <Resumen filtrar={setFiltro} />}</main>
    </div>
  );
}
