import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, NavLink, Outlet, Route, Routes, useLocation } from "react-router";
import { api, type Sesion } from "./api";
import "./estilos.css";
import { aplicarMarca, opticaRecordada } from "./marca";
import { Configuracion } from "./paginas/Configuracion";
import { Entrar } from "./paginas/Entrar";
import { Ficha } from "./paginas/Ficha";
import { Pacientes } from "./paginas/Pacientes";
import { Personal } from "./paginas/Personal";
import { Registro } from "./paginas/Registro";
import { ContextoSesion, useSesion } from "./sesion";
import { Button as Boton, Loading as Cargando, Logo, Message as Mensaje } from "./ui";
import { useData as useDatos } from "./hooks";

function Privado() {
  const { data: sesion, error, reload: recargar } = useDatos<Sesion>("/api/sesion");
  useEffect(() => { if (sesion) aplicarMarca(sesion.optica); }, [sesion]);
  if (error === "Inicia sesión") return <Navigate to="/entrar" replace />;
  if (error) return <div className="mx-auto max-w-md space-y-4 p-6"><Mensaje>{error}</Mensaje><Boton onClick={recargar}>Reintentar</Boton></div>;
  if (!sesion) return <Cargando />;
  return <ContextoSesion value={{ sesion, recargar }}><Marco /></ContextoSesion>;
}

function Marco() {
  const { sesion: { usuario, optica } } = useSesion();
  const { pathname } = useLocation();
  const admin = usuario.rol === "admin";
  const secciones = [["/pacientes", "Pacientes"], ...(admin ? [["/personal", "Personal"], ["/configuracion", "Configuración"]] : [])] as [string, string][];
  const salir = async () => {
    await api("/api/auth/sign-out", { cuerpo: {} });
    location.href = "/entrar";
  };
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[240px_1fr]">
      <aside className="flex items-center justify-between border-b border-linea bg-white px-5 py-4 md:sticky md:top-0 md:h-dvh md:flex-col md:items-stretch md:justify-start md:gap-8 md:border-r md:border-b-0 md:p-7">
        <Logo brand={optica} className="h-9 md:h-14" />
        <nav aria-label="Secciones" className="fixed inset-x-0 bottom-0 z-10 flex border-t border-linea bg-white pb-[env(safe-area-inset-bottom)] md:static md:flex-col md:gap-1 md:border-0">
          {secciones.map(([a, texto]) => (
            <NavLink key={a} to={a} className={({ isActive }) =>
              `flex min-h-14 flex-1 items-center justify-center px-3 text-sm md:min-h-11 md:flex-none md:justify-start md:rounded-lg ${isActive ? "font-semibold text-primario md:bg-fondo" : "text-suave hover:text-tinta"}`}>
              {texto}
            </NavLink>
          ))}
        </nav>
        <div className="text-right text-sm md:mt-auto md:text-left">
          <p className="hidden font-medium md:block">{usuario.nombre}</p>
          <button type="button" onClick={salir} className="min-h-11 text-suave underline-offset-4 hover:underline">Cerrar sesión</button>
        </div>
      </aside>
      <main className="mx-auto w-full max-w-5xl px-5 pt-7 pb-28 md:px-10 md:py-10">
        {!optica.configurada && admin && !pathname.startsWith("/configuracion")
          ? <Navigate to="/configuracion" replace /> : <Outlet />}
      </main>
    </div>
  );
}

opticaRecordada();

createRoot(document.getElementById("raiz")!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/registro" element={<Registro />} />
        <Route path="/entrar" element={<Entrar />} />
        <Route element={<Privado />}>
          <Route path="/pacientes" element={<Pacientes />} />
          <Route path="/pacientes/:id" element={<Ficha />} />
          <Route path="/personal" element={<Personal />} />
          <Route path="/configuracion" element={<Configuracion />} />
          <Route path="*" element={<Navigate to="/pacientes" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
