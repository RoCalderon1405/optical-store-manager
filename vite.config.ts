import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The database worker is an ES module.
export default defineConfig({ plugins: [react(), tailwindcss()], worker: { format: "es" } });
