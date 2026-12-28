/**
 * Logo do cliente nos relatórios (opcional: Configurações e Backup →
 * "Exibir a logo do cliente nos relatórios"). Só imagens já gravadas no
 * cadastro do cliente (data URL), sem buscar nada na rede.
 */
import type { jsPDF } from 'jspdf';
import { DielectricStorageService } from './syncEngine';

const norm = (t?: string) => (t || '').trim().toLowerCase();

/** logo do cadastro do cliente (por id ou, sem id, pelo nome) */
export function clientLogoOf(clientId?: string, clientName?: string): string | undefined {
  try {
    const all = DielectricStorageService.getClients().filter(c => !c.deletedAt);
    const c = (clientId && all.find(x => x.id === clientId))
      || (clientName ? all.find(x => norm(x.razaoSocial) === norm(clientName) || norm(x.nomeFantasia) === norm(clientName)) : undefined);
    return c?.logoUrl && /^data:image\//.test(c.logoUrl) ? c.logoUrl : undefined;
  } catch { return undefined; }
}

/** logo do cliente para os relatórios, se a opção estiver ligada */
export function reportClientLogo(clientId?: string, clientName?: string): string | undefined {
  try {
    if (!DielectricStorageService.getCompanyInfo().clientLogoInReports) return undefined;
  } catch { return undefined; }
  return clientLogoOf(clientId, clientName);
}

/** desenha a imagem centralizada na caixa, mantendo a proporção; false se não deu */
export function drawLogoFit(doc: jsPDF, dataUrl: string, x: number, y: number, w: number, h: number): boolean {
  try {
    const p = doc.getImageProperties(dataUrl);
    const k = Math.min(w / p.width, h / p.height);
    const iw = p.width * k, ih = p.height * k;
    doc.addImage(dataUrl, /^data:image\/png/i.test(dataUrl) ? 'PNG' : 'JPEG', x + (w - iw) / 2, y + (h - ih) / 2, iw, ih, undefined, 'FAST');
    return true;
  } catch { return false; }
}
