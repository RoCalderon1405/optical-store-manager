/** Maquetas de diseño: servidor aparte; la compilación de producción no las incluye. */
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";

/** The app's own theme script, which lives in the app's public folder. */
const theme: Plugin = {
  name: "theme-script",
  configureServer: (server) => void server.middlewares.use("/theme.js", (_request, response) => {
    response.setHeader("Content-Type", "text/javascript");
    response.end(readFileSync(path.join(import.meta.dirname, "..", "public", "theme.js")));
  }),
};

export default defineConfig({
  root: import.meta.dirname,
  plugins: [theme, react(), tailwindcss()],
  // host: true permitiría abrirlas desde un celular en la misma red; no se activa sin pedirlo.
  server: { port: 5196, strictPort: true },
});
