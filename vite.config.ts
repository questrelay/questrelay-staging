import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// The same build runs in the browser and inside Tauri. A relative base lets the
// static web build live in any folder, and lets Tauri load it from the app bundle.
export default defineConfig({
  base: "./",
  plugins: [react()],
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 1200,
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
