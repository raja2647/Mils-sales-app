import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  base: "/Mils-sales-app/",
  server: {
    port: 5173,
    strictPort: true,
  },
  plugins: [react()],
})
