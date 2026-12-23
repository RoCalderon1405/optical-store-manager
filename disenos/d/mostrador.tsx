/** Mostrador: buscar es lo primero; acciones grandes que llevan a la persona en dos toques. */
import { useState } from "react";
import { Accion, Enlace, FUTURAS, Logo, useMaqueta } from "../comun";
import { buscar, citaHoy, dinero, edad, fechaCorta, HOY, iniciales, INVENTARIO_BAJO, PACIENTES, porId, RESPALDO, RESUMEN, saldo, saldoOrden, saldoVencido, telHref, type Paciente } from "../datos";
import "./mostrador.css";

const MODOS = {
  cobrar: { tecla: "Cobrar abono", titulo: "¿A quién le cobras?", filtro: (p: Paciente) => saldo(p) > 0 },
  entregar: { tecla: "Entregar lentes", titulo: "Lentes listos para entregar", filtro: (p: Paciente) => p.ordenes.some((o) => o.estado === "Listo") },
  citas: { tecla: "Citas de hoy", titulo: "Vienen hoy", filtro: (p: Paciente) => !!citaHoy(p) },
} as const;
type Modo = keyof typeof MODOS;

function Estado({ p }: { p: Paciente }) {
  const cita = citaHoy(p);
  return (
    <>
      {cita && <span className="chip">Cita {cita.hora}</span>}
      {p.ordenes.some((o) => o.estado === "Listo") && <span className="chip listo">Lentes listos</span>}
      {saldoVencido(p) > 0 ? <span className="chip vencido">Vencido {dinero(saldoVencido(p))}</span> : saldo(p) > 0 && <span className="chip">Debe {dinero(saldo(p))}</span>}
    </>
  );
}

function Teclas({ lista }: { lista: Paciente[] }) {
  return (
    <ul className="personas">
      {lista.map((p) => (
        <li key={p.id} data-paciente={p.id}>
          <Enlace a={{ p: "ficha", id: p.id }}>
            <span className="inicial" aria-hidden="true">{iniciales(p)}</span>
            <span className="datos"><b>{p.nombre}</b><span>{p.telefono}</span><span className="chips"><Estado p={p} /></span></span>
          </Enlace>
        </li>
      ))}
    </ul>
  );
}

function Turno() {
  const r = RESUMEN;
  return (
    <aside aria-label="Resumen del día">
      <section className="caja">
        <h2>Caja</h2>
        <dl>
          <div><dt>Cobrado hoy</dt><dd className="grande">{dinero(r.hoy)}</dd></div>
          <div><dt>En la semana</dt><dd>{dinero(r.semana)}</dd></div>
          <div><dt>Por cobrar</dt><dd>{dinero(r.porCobrar)}</dd></div>
          <div className="vencido"><dt>Vencido</dt><dd>{dinero(r.vencido)}</dd></div>
          <div><dt>Resultado de diciembre</dt><dd>{dinero(r.resultado)}</dd></div>
        </dl>
      </section>
      <section>
        <h2>Citas de hoy</h2>
        <ul className="compacta">{r.citas.map((c) => <li key={c.id}><Enlace a={{ p: "ficha", id: c.id }}><b>{c.hora}</b><span>{c.p.nombre}</span></Enlace></li>)}</ul>
      </section>
      <section>
        <h2>Por entregar ({r.trabajos.length})</h2>
        <ul className="compacta">{r.trabajos.map(({ p, o }) => <li key={o.folio}><Enlace a={{ p: "ficha", id: p.id }}><b>{o.entrega === HOY ? "Hoy" : fechaCorta(o.entrega)}</b><span>{p.nombre}<small>{o.estado}</small></span></Enlace></li>)}</ul>
      </section>
      <section>
        <h2>Stock bajo</h2>
        <ul className="stock">{INVENTARIO_BAJO.map((i) => <li key={i.nombre}><span>{i.nombre}</span><b>{i.quedan} de {i.minimo}</b></li>)}</ul>
      </section>
      <p className="respaldo">Respaldo al día. {RESPALDO}</p>
    </aside>
  );
}

function Inicio({ soloLista }: { soloLista: boolean }) {
  const { ir } = useMaqueta();
  const [q, setQ] = useState("");
  const [modo, setModo] = useState<Modo>();
  const lista = buscar(q, modo ? PACIENTES.filter(MODOS[modo].filtro) : PACIENTES);
  const mostrar = soloLista || q || modo;
  return (
    <div className={"puesto" + (soloLista ? " solo" : "")}>
      <div className="trabajo">
        <h1>{modo ? MODOS[modo].titulo : soloLista ? "Pacientes" : "¿Quién está enfrente?"}</h1>
        <form role="search" onSubmit={(e) => { e.preventDefault(); if (lista[0]) ir({ p: "ficha", id: lista[0].id }); }}>
          <input type="search" spellCheck={false} name="buscar" autoComplete="off" enterKeyHint="go" aria-label="Buscar por nombre o teléfono" placeholder="Nombre o teléfono…" value={q} onChange={(e) => setQ(e.target.value)} />
        </form>
        <div className="teclas">
          {(Object.keys(MODOS) as Modo[]).map((m) => (
            <button key={m} type="button" aria-pressed={modo === m} onClick={() => setModo(modo === m ? undefined : m)}>
              <b>{MODOS[m].tecla}</b>
              <span>{PACIENTES.filter(MODOS[m].filtro).length} personas</span>
            </button>
          ))}
          <Accion className="nuevo"><b>Nuevo paciente</b><span>Nombre y teléfono</span></Accion>
        </div>
        {mostrar ? (
          lista.length ? <Teclas lista={lista} /> : (
            <div className="vacio">
              <p><b>Nadie coincide con “{q}”.</b> Revisa cómo lo escribiste o regístralo.</p>
              <Accion className="principal">Registrar paciente nuevo</Accion>
            </div>
          )
        ) : (
          <>
            <h2>Siguientes en llegar</h2>
            <Teclas lista={RESUMEN.citas.filter((c) => c.hora >= "11:20").map((c) => c.p)} />
          </>
        )}
      </div>
      {!soloLista && <Turno />}
    </div>
  );
}

function Cliente() {
  const { ruta } = useMaqueta();
  const p = porId(ruta.id) ?? PACIENTES[0]!;
  const x = p.examen;
  return (
    <>
      <div className="quien">
        <div>
          <Enlace a={{ p: "pacientes" }} className="volver">Volver</Enlace>
          <h1 data-nombre>{p.nombre}</h1>
          <p>{edad(p)} años · {p.correo ?? "Sin correo"}</p>
          {p.tutor && <p className="tutor">Menor de edad. {p.tutor.parentesco}: {p.tutor.nombre}, {p.tutor.telefono}</p>}
        </div>
        <div className={"deuda" + (saldoVencido(p) ? " vencido" : "")}>
          <span>{saldoVencido(p) ? "Saldo vencido" : "Saldo"}</span>
          <b>{dinero(saldo(p))}</b>
        </div>
      </div>
      <div className="barra">
        {saldo(p) > 0 && <Accion className="principal">Registrar abono</Accion>}
        <a href={telHref(p.tutor?.telefono ?? p.telefono)}>Llamar <span>{p.tutor?.telefono ?? p.telefono}</span></a>
        <Accion>Nueva orden</Accion>
      </div>
      <div className="expediente">
        <section>
          <h2>Órdenes</h2>
          {!p.ordenes.length && <p className="nada">Sin órdenes todavía.</p>}
          {p.ordenes.map((o) => (
            <div key={o.folio} className="orden">
              <p><span className={"chip" + (o.estado === "Listo" ? " listo" : "")}>{o.estado}</span> {o.folio} · {fechaCorta(o.fecha)}</p>
              <h3>{o.detalle}</h3>
              <p>Total {dinero(o.total)} · Debe {dinero(saldoOrden(p, o))}{saldoOrden(p, o) ? ` · Vence ${fechaCorta(o.vence)}` : ""}</p>
            </div>
          ))}
          {p.abonos.length > 0 && <h2>Abonos</h2>}
          <ul className="stock">{p.abonos.map((a, i) => <li key={i}><span>{fechaCorta(a.fecha)} · {a.metodo} · {a.folio}</span><b>{dinero(a.monto)}</b></li>)}</ul>
        </section>
        <section>
          <h2>Graduación</h2>
          {!x && <p className="nada">Sin examen. Captúralo en esta visita.</p>}
          {x && (
            <>
              {([["Ojo derecho", x.od], ["Ojo izquierdo", x.oi]] as const).map(([t, o]) => (
                <div key={t} className="ojo">
                  <h3>{t}</h3>
                  <dl>
                    {([["Esfera", o.esf], ["Cilindro", o.cil], ["Eje", o.eje + "°"], ["Adición", o.add], ["Agudeza", o.av]] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
                  </dl>
                </div>
              ))}
              <p>Distancia pupilar <b>{x.dp}</b>. Examen del {fechaCorta(x.fecha)}. {x.nota}</p>
            </>
          )}
        </section>
      </div>
    </>
  );
}

export default function Mostrador() {
  const { ruta } = useMaqueta();
  return (
    <div className="d-mostrador">
      <header>
        <Logo oscuro />
        <nav aria-label="Secciones">
          <Enlace a={{ p: "tablero" }} aria-current={ruta.p === "tablero" ? "page" : undefined}>Mostrador</Enlace>
          <Enlace a={{ p: "pacientes" }} aria-current={ruta.p !== "tablero" ? "page" : undefined}>Pacientes</Enlace>
        </nav>
      </header>
      <main>
        {ruta.p === "ficha" ? <Cliente /> : <Inicio key={ruta.p} soloLista={ruta.p === "pacientes"} />}
        <p className="futuras">{FUTURAS}</p>
      </main>
    </div>
  );
}
