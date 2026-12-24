import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The database worker is an ES module.
  worker: { format: "es" },
  // Three pages: the app, the public registration one and the return from Google; neither of the last two loads the database.
  build: { rolldownOptions: { input: ["index.html", "registro.html", "google.html"] } },
});
