import {defineConfig} from "vite";
import react from "@vitejs/plugin-react";
import {createRequire} from "node:module";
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
      // Some installs put TypeScript in this folder's node_modules, and others, such as Vercel's, in the root's.
      "@typescript-lib": path.dirname(createRequire(import.meta.url).resolve("typescript")),
    },
  },
  build: {
    outDir: "dist",
  },
  worker: {
    format: "es",
  },
});
