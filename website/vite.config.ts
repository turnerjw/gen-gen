import {defineConfig} from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import {tanstackRouter} from "@tanstack/router-plugin/vite";

export default defineConfig({
  plugins: [
    tanstackRouter({
      target: "react",
      autoCodeSplitting: true,
    }),
    react(),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      // The playground runs the library's own source, not a published build.
      "@gen-gen": path.resolve(__dirname, "../packages/gen-gen/src"),
    },
  },
  build: {
    outDir: "dist",
  },
  worker: {
    format: "es",
  },
});
