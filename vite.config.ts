import { type Plugin, defineConfig } from "vite";
import federation from "@originjs/vite-plugin-federation";
import path from "path";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { typstCompilerWasm } from "./plugins/typstCompilerWasm.ts";

// Vite 8's minifier backticks the CSS placeholder that the federation plugin only
// replaces when quoted: https://github.com/originjs/vite-plugin-federation/issues/740
const quoteFederationCssPlaceholders = (): Plugin => ({
  name: "quote-federation-css-placeholders",
  generateBundle(_options, bundle) {
    for (const chunk of Object.values(bundle)) {
      if (chunk.type === "chunk" && chunk.fileName.endsWith("remoteEntry.js")) {
        chunk.code = chunk.code.replace(
          /`(__v__css__[^`$]*)`/g,
          (_match, placeholder: string) => JSON.stringify(placeholder),
        );
      }
    }
  },
});

export default defineConfig({
  plugins: [
    quoteFederationCssPlaceholders(),
    federation({
      name: "care_dvdms",
      filename: "remoteEntry.js",
      exposes: {
        "./manifest": "./src/manifest.tsx",
      },
      shared: [
        "react",
        "react-dom",
        "react-i18next",
        "@tanstack/react-query",
        "@tanstack/react-router",
        "sonner",
      ],
    }),
    tailwindcss(),
    react(),
    typstCompilerWasm(),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
      "use-sync-external-store/shim/with-selector": path.resolve(
        import.meta.dirname,
        "./src/lib/shims/use-sync-external-store.ts",
      ),
      "use-sync-external-store/shim": path.resolve(
        import.meta.dirname,
        "./src/lib/shims/use-sync-external-store.ts",
      ),
    },
  },
  worker: {
    format: "es",
  },
  build: {
    target: "esnext",
    minify: true,
    cssCodeSplit: false,
    // The print chunk bundles the Typst compiler client and pdf.js.
    chunkSizeWarningLimit: 1500,
    modulePreload: { polyfill: false },
    rollupOptions: {
      external: [],
      input: { main: "./src/index.tsx" },
      output: {
        format: "esm",
        entryFileNames: "assets/[name].js",
        chunkFileNames: "assets/[name].js",
      },
    },
  },
  server: {
    port: 5177,
    host: "0.0.0.0",
    cors: true,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS",
      "Access-Control-Allow-Headers": "*",
    },
  },
  preview: {
    port: 5177,
    allowedHosts: true,
    host: "0.0.0.0",
    cors: true,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS",
      "Access-Control-Allow-Headers": "*",
    },
  },
});
