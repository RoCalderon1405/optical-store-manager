import type { Env } from "./entorno";

export const escapar = (t: string) =>
  t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

type Marca = { nombre: string; slug: string; colorPrimario: string; logoVersion: number; correo: string };
type Mensaje = { para: string; asunto: string; texto: string; boton?: { texto: string; url: string }; codigo?: string };

/** Los correos no llevan datos de salud. */
export async function enviarCorreo(env: Env, marca: Marca, m: Mensaje) {
  if (!env.RESEND_API_KEY) {
    if (env.ENTORNO !== "local") throw new Error("Falta RESEND_API_KEY");
    console.log(`[correo local] ${m.para} | ${m.asunto} | ${m.codigo ?? m.boton?.url ?? ""}`);
    return;
  }
  const logo = marca.logoVersion
    ? `<img src="${env.URL_GESTOR}/marca/${marca.slug}/logo?v=${marca.logoVersion}" alt="${escapar(marca.nombre)}" style="max-height:56px;max-width:220px">`
    : `<strong style="font-size:20px">${escapar(marca.nombre)}</strong>`;
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:32px 24px;color:#1f2937">
${logo}<p style="font-size:16px;line-height:1.6;margin:28px 0">${escapar(m.texto)}</p>
${m.codigo ? `<p style="font-size:32px;letter-spacing:8px;font-weight:bold;color:${marca.colorPrimario}">${m.codigo}</p>` : ""}
${m.boton ? `<a href="${m.boton.url}" style="display:inline-block;background:${marca.colorPrimario};color:#fff;padding:14px 24px;border-radius:8px;text-decoration:none">${escapar(m.boton.texto)}</a>` : ""}
</div>`;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({
      from: `${marca.nombre.replace(/[<>",\r\n]/g, "")} <${env.CORREO_REMITENTE}>`,
      to: [m.para], subject: m.asunto, html,
      text: [m.texto, m.codigo, m.boton?.url].filter(Boolean).join("\n\n"),
      ...(marca.correo ? { reply_to: marca.correo } : {}),
    }),
  });
  if (!r.ok) throw new Error(`Resend respondió ${r.status}`);
}
