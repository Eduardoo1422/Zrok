// Setup dos testes do painel web (Missão 17).
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

// O auto-cleanup do Testing Library só é registrado quando há globals;
// aqui fazemos explicitamente para isolar cada teste.
afterEach(() => {
  cleanup();
  localStorage.clear();
});
