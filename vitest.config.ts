import { defineConfig } from 'vitest/config';

// Birim testleri: hesaplama çekirdeği ve paylaşılan iş kuralları (shared/*)
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
