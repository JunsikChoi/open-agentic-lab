import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// Standalone test config: no Tailwind plugin and no build output, so `vitest run`
// never writes the built dashboard bundle.
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: false,
    restoreMocks: true,
  },
})
