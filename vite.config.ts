import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// target es2019: computadores da Central com Windows 7 / Chrome 109
export default defineConfig({ plugins: [react()], build: { target: "es2019" } });
