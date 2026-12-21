/**
 * Helpers de formatação e validação de pacotes .3105 (Missão 17.9).
 *
 * A validação de magic bytes/tamanho no frontend é APENAS para feedback
 * imediato ao operador — o backend continua sendo a autoridade (mesmas
 * regras: header `3105PATCH\0`, limite MAX_UPLOAD_SIZE). O frontend NUNCA
 * contorna as validações do servidor: se as regras divergirem, o backend
 * rejeita e o erro é exibido.
 */

/** Espelho do default do backend (`admin.controller.ts`): 10MB. */
export const MAX_UPLOAD_SIZE = 10 * 1024 * 1024;

/** Header mágico exigido pelo backend nos primeiros 10 bytes do arquivo. */
export const PATCH_MAGIC = '3105PATCH\0';

export function formatBytes(bytes?: number): string {
  if (bytes === undefined || bytes === null || Number.isNaN(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** SHA-256 truncado para exibição em tabelas (título mostra o completo). */
export function shortSha(sha?: string): string {
  if (!sha) return '—';
  return sha.length > 16 ? `${sha.slice(0, 12)}…` : sha;
}

/** Lê os primeiros bytes do arquivo (FileReader: compatível com jsdom e navegadores). */
function readHead(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error || new Error('read failed'));
    reader.readAsArrayBuffer(blob);
  });
}

/**
 * Valida um arquivo .3105 no cliente com as MESMAS regras do backend.
 * Retorna null quando o arquivo é válido, ou uma mensagem de erro.
 */
export async function validatePatchFile(file: File): Promise<string | null> {
  if (!file) return 'Selecione um arquivo .3105.';
  if (file.size === 0) return 'O arquivo está vazio.';
  if (file.size > MAX_UPLOAD_SIZE) {
    return `Arquivo maior que ${formatBytes(MAX_UPLOAD_SIZE)} (limite do servidor).`;
  }
  if (!file.name.toLowerCase().endsWith('.3105')) {
    return 'Extensão inválida: o pacote deve terminar em .3105.';
  }
  try {
    const head = await readHead(file.slice(0, 10));
    const expected = new TextEncoder().encode(PATCH_MAGIC);
    if (head.length < expected.length) {
      return 'Arquivo muito pequeno para conter o header 3105PATCH\\0.';
    }
    for (let i = 0; i < expected.length; i++) {
      if (head[i] !== expected[i]) {
        return 'Magic bytes inválidos: o arquivo não começa com 3105PATCH\\0.';
      }
    }
  } catch {
    return 'Não foi possível ler o arquivo para verificar os magic bytes.';
  }
  return null;
}
