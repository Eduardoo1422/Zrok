/**
 * Missão 17.2 (Etapa 3) — Ordem publicada.
 *
 * O painel já tem controles "Mover ↑/↓" que reindexam `order`
 * (`web/src/components/views/AppEditorView.tsx: moveTab/moveElement`).
 * O backend garante que a API `/config/published` devolve tabs e elementos
 * na ordem declarada pelo campo `order` (fallback 0, empate por id),
 * mesmo que o JSON armazenado tenha a ordem da matriz.
 *
 * Teste: salva um draft com tabs/elementos fora de ordem e verifica que
 * `ConfigService.getConfig()` retorna na ordem correta.
 * Integração REAL: PostgreSQL local + serviços reais (sem mocks).
 */
import { ConfigService } from '../services/data.service';

describe('Ordem publicada (Missão 17.2)', () => {
  let originalDraft: any;

  beforeAll(async () => {
    const cfg = await ConfigService.getConfig();
    originalDraft = JSON.parse(JSON.stringify(cfg.draft));
  });

  afterAll(async () => {
    // Restaura o draft original para não afetar outras suítes.
    await ConfigService.saveDraft(originalDraft);
  });

  test('getConfig ordena tabs e elementos por `order` (mesmo que o array esteja fora de ordem)', async () => {
    const draft = {
      tabs: [
        // Tab "B" declarada primeiro, mas com order=1
        { id: 'tab-b', name: 'B', icon: 'x', order: 1, elements: [] },
        // Tab "A" declarada segunda, mas com order=0
        {
          id: 'tab-a',
          name: 'A',
          icon: 'x',
          order: 0,
          elements: [
            // Elemento "E2" primeiro no array, mas order=1
            { id: 'e2', name: 'E2', icon: 'x', type: 'info', enabled: true, order: 1 },
            // Elemento "E1" segundo no array, mas order=0
            { id: 'e1', name: 'E1', icon: 'x', type: 'info', enabled: true, order: 0 },
          ],
        },
      ],
    };

    await ConfigService.saveDraft(draft);

    const cfg = await ConfigService.getConfig();
    // A ordem de tabs deve seguir `order`: tab-a (0) antes de tab-b (1)
    expect(cfg.draft.tabs.map((t: any) => t.id)).toEqual(['tab-a', 'tab-b']);
    // A ordem dos elementos deve seguir `order`: e1 (0) antes de e2 (1)
    expect(cfg.draft.tabs[0].elements.map((e: any) => e.id)).toEqual(['e1', 'e2']);
  });

  test('empate de order é resolvido por id (determinístico)', async () => {
    const draft = {
      tabs: [
        { id: 'z-t', name: 'Z', icon: 'x', order: 0, elements: [] },
        { id: 'a-t', name: 'A', icon: 'x', order: 0, elements: [] },
      ],
    };
    await ConfigService.saveDraft(draft);
    const cfg = await ConfigService.getConfig();
    expect(cfg.draft.tabs.map((t: any) => t.id)).toEqual(['a-t', 'z-t']);
  });
});
