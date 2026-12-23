import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { api, type Marca } from "../api";
import { aplicarMarca, opticaRecordada } from "../marca";
import { Button as Boton, Field as Campo, Logo, Message as Mensaje } from "../ui";
import { useSubmit as useEnvio } from "../hooks";

export function Entrar() {
  const ir = useNavigate();
  const [marca, setMarca] = useState<Marca>();
  const [correo, setCorreo] = useState("");
  const [codigo, setCodigo] = useState("");
  const [paso, setPaso] = useState<"correo" | "codigo">("correo");
  const { submitting: enviando, error, submit: enviar } = useEnvio();

  useEffect(() => {
    const slug = opticaRecordada();
    if (slug) api<Marca>(`/marca/${slug}/datos`).then((m) => { aplicarMarca(m); setMarca(m); }, () => {});
  }, []);

  const pedir = () => enviar(async () => {
    await api("/api/auth/email-otp/send-verification-otp", { cuerpo: { email: correo.trim(), type: "sign-in" } })
      .catch((e) => { throw e.estado === 429 ? new Error("Pediste muchos códigos. Espera un minuto.") : e; });
    setPaso("codigo");
  });
  const entrar = () => enviar(async () => {
    await api("/api/auth/sign-in/email-otp", { cuerpo: { email: correo.trim(), otp: codigo } })
      .catch((e) => { throw e.estado === 0 ? e : new Error("El código no es correcto o ya venció. Pide uno nuevo."); });
    ir("/pacientes", { replace: true });
  });

  return (
    <main className="grid min-h-dvh place-items-center p-5">
      <form className="panel w-full max-w-sm space-y-5" onSubmit={(e) => { e.preventDefault(); if (paso === "correo") pedir(); else entrar(); }}>
        {marca && <Logo brand={marca} className="h-14" />}
        <h1 className="text-2xl font-semibold tracking-tight">Entrar al gestor</h1>
        {paso === "correo" ? (
          <Campo label="Correo" type="email" autoComplete="email" required autoFocus value={correo} onChange={(e) => setCorreo(e.target.value)} />
        ) : (
          <>
            <p className="text-sm text-suave">Si {correo} tiene acceso, recibirá un código de 6 dígitos. Vence en 10 minutos.</p>
            <Campo label="Código" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus
              value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ""))} />
          </>
        )}
        <Mensaje>{error}</Mensaje>
        <Boton type="submit" disabled={enviando} className="w-full">{paso === "correo" ? "Enviar código" : "Entrar"}</Boton>
        {paso === "codigo" && (
          <button type="button" className="min-h-11 w-full text-sm text-suave underline" onClick={() => { setPaso("correo"); setCodigo(""); }}>
            Usar otro correo o pedir otro código
          </button>
        )}
      </form>
    </main>
  );
}
