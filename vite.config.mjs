import { defineConfig } from "vite";

export default defineConfig({
  server: {
    host: "127.0.0.1",
    port: Number(process.env.PET_DEV_PORT ?? 5188),
    strictPort: true,
  },
  build: {
    target: "es2022",
    outDir: "dist",
  },
});
