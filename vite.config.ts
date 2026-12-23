import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

// Tailwind busca clases en todo el proyecto; las maquetas de disenos/ no deben llegar a producción.
const sinDisenos: Plugin = {
  name: "sin-disenos",
  enforce: "pre",
  transform: (css, id) => (id.endsWith("/src/app/estilos.css") ? `${css}\n@source not "../../disenos";\n` : null),
};

export default defineConfig({ plugins: [sinDisenos, react(), tailwindcss()] });
