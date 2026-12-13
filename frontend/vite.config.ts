import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  envDir: "..",
  server: {
    port: 5173,
    strictPort: true,
    // One port to reach from a phone or through a forwarded port.
    proxy: { "/api": `http://127.0.0.1:${loadEnv(mode, "..", "PORT").PORT || 4000}` }
  }
}));
