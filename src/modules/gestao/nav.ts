/**
 * Navegação entre telas do módulo: mesmo evento da plataforma ('jvm-navigate',
 * ver navigateTo em src/modules/registry.ts), então funciona igual nos dois lugares.
 */
export function go(view: string): void {
  window.dispatchEvent(new CustomEvent<string>('jvm-navigate', { detail: view }));
}

const OPEN_QUOTE_KEY = 'gestao_open_quote';

/** Abre o orçamento na tela de Orçamentos (vindo do funil, do cliente ou das tarefas). */
export function openQuote(id: string): void {
  try { sessionStorage.setItem(OPEN_QUOTE_KEY, id); } catch { /* sem sessionStorage */ }
  go('gestao_orcamentos');
  // já estava na tela de orçamentos: avisa para abrir
  window.dispatchEvent(new CustomEvent('gestao-open-quote'));
}

/** marcador de "novo orçamento" no lugar do id */
export const NEW_QUOTE = '__novo__';

/** Abre a tela de Orçamentos já com um orçamento novo (ex.: do funil comercial). */
export function openNewQuote(): void { openQuote(NEW_QUOTE); }

/** Pega (e limpa) o orçamento pedido por openQuote. */
export function takeOpenQuote(): string | null {
  try {
    const id = sessionStorage.getItem(OPEN_QUOTE_KEY);
    if (id) sessionStorage.removeItem(OPEN_QUOTE_KEY);
    return id;
  } catch { return null; }
}
