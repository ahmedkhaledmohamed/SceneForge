import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  // Package only the public site assets, never local configuration in site/.
  publicDir: false,
  plugins: [
    react(),
    {
      name: "studio-landing",
      apply: "build",
      generateBundle() {
        for (const file of [
          "index.html", "pricing.html", "features.html", "getting-started.html",
          "architecture.html", "style.css", "images/harbour.svg", "images/og-image.png", "images/screenshot.png",
        ]) {
          const source = readFileSync(new URL(`../site/${file}`, import.meta.url));
          this.emitFile({ type: "asset", fileName: `landing/${file}`, source });
        }
      },
    },
  ],
  build: {
    outDir: "../src/sceneforge/web_dist",
    emptyOutDir: true,
  },
  server: {
    proxy: { "/api": "http://127.0.0.1:8000", "/landing": "http://127.0.0.1:8000" },
  },
  test: {
    environment: "jsdom",
  },
});
