import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

/** Exclude oversized onnxruntime-web WASM binaries from dist/ — loaded via jsDelivr CDN in whisperWorker.ts. */
const skipOrtWasmPlugin = (): Plugin => ({
  name: "skip-ort-wasm",
  generateBundle(_opts, bundle) {
    for (const fileName of Object.keys(bundle)) {
      if (fileName.includes("ort-wasm") && fileName.endsWith(".wasm")) {
        delete bundle[fileName];
      }
    }
  },
});

export default defineConfig({
  plugins: [react(), tailwindcss(), skipOrtWasmPlugin()],
  worker: { format: "es" },
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  server: { port: 5173, host: true },
  build: { target: "es2020" },
});
