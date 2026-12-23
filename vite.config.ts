import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

// Tailwind scans the whole project for classes; the mockups in disenos/ must not reach production.
const excludeMockups: Plugin = {
  name: "exclude-mockups",
  enforce: "pre",
  transform: (css, id) => (id.endsWith("/src/app/estilos.css") ? `${css}\n@source not "../../disenos";\n` : null),
};

export default defineConfig({ plugins: [excludeMockups, react(), tailwindcss()] });
