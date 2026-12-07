/**
 * Navegação entre telas do módulo: mesmo evento da plataforma ('jvm-navigate',
 * ver navigateTo em src/modules/registry.ts), então funciona igual nos dois lugares.
 */
export function go(view: string): void {
  window.dispatchEvent(new CustomEvent<string>('jvm-navigate', { detail: view }));
}
