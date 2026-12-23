/** Maquetas de diseño: servidor aparte; la compilación de producción no las incluye. */
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react(), tailwindcss()],
  // host: true permitiría abrirlas desde un celular en la misma red; no se activa sin pedirlo.
  server: { port: 5196, strictPort: true },
});
