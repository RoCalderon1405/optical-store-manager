import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The database worker is an ES module.
  worker: { format: "es" },
  // Two pages: the app, and the public registration one, which never loads the database.
  build: { rolldownOptions: { input: ["index.html", "registro.html"] } },
});
