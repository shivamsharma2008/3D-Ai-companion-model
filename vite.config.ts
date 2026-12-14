import { defineConfig } from "vite";
export default defineConfig({
  build: {
    assetsDir: "build",
    rollupOptions: {
      output: {
        manualChunks: {
          three: ["three", "three/addons/loaders/GLTFLoader.js"],
          react: ["react", "react-dom/client"],
        },
      },
    },
  },
});
