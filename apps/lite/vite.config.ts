import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Relative base + hash routing: the build is a folder of static files that
// works from any path, any static host, or an IPFS gateway.
export default defineConfig({
  base: "./",
  plugins: [react()],
  server: { port: 5180 },
});
