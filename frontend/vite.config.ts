import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// The backend (ADR 0002). Keep the port in step with APP_PORT in backend/app/settings.py.
const BACKEND = "http://127.0.0.1:8765";

export default defineConfig({
  plugins: [react()],
  server: {
    // Keep the browser's Host header (changeOrigin: false; the string shorthand would set it
    // to true). The backend then sees Host and Origin both as localhost:5173, which it treats
    // as same-origin. With the backend's own Host, every write would be refused as cross-origin.
    proxy: { "/api": { target: BACKEND, changeOrigin: false } },
  },
  build: {
    // Never inline assets as data: URLs: the CSP allows same-origin files only (ADR 0003).
    assetsInlineLimit: 0,
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test-setup.ts"],
  },
});
