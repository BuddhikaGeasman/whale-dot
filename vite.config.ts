import { defineConfig } from "vite";

// Relative base so the build works at https://<user>.github.io/whale-dot/ and on any other path.
export default defineConfig({
  base: "./",
  server: { allowedHosts: true },
  build: { target: "es2022" },
});
