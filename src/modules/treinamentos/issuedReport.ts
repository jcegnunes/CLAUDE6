/**
 * Relatório dos certificados de treinamento emitidos: filtro por colaborador,
 * empresa e mês/ano de emissão, totais por agrupamento e planilha CSV.
 * Só lógica (sem tela), para os testes.
 */
import { certificateSituation, displayCompany, formatCpf, formatDateBr, onlyDigits, SITUATION_LABEL, todayIso } from './rules';
import type { TrainingCertificate } from './types';
import { matchRegisteredCompany, type RegisteredCompany } from './companies';

export const NO_COMPANY_LABEL = 'Sem empresa';
export const MONTH_NAMES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

export interface IssuedReportFilter {
  /** Nome (parte) ou CPF (3+ dígitos) do colaborador; vazio = todos */
  participant?: string;
  /** Empresa exata (como em companyOptions); vazio = todas */
  company?: string;
  /** "2026"; vazio = todos os anos */
  year?: string;
  /** "1" a "12"; só vale com o ano */
  month?: string;
  /** Incluir os cancelados (padrão: não) */
  includeCancelled?: boolean;
}

export type IssuedGroupBy = 'empresa' | 'curso' | 'mes' | 'colaborador';

export interface IssuedGroup {
  key: string;
  label: string;
  total: number;
  /** Colaboradores distintos (por CPF, senão nome) */
  participants: number;
  cancelled: number;
}

export interface IssuedSummary {
  total: number;
  cancelled: number;
  participants: number;
  companies: number;
  courses: number;
}

const fold = (v: string) => (v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Empresa do colaborador como aparece no relatório. */
export function certificateCompany(c: Pick<TrainingCertificate, 'participantCompany'>): string {
  return displayCompany(c.participantCompany) || NO_COMPANY_LABEL;
}

/** Chave do colaborador: CPF quando válido no tamanho, senão o nome. */
export function participantKey(c: Pick<TrainingCertificate, 'participantCpf' | 'participantName'>): string {
  const cpf = onlyDigits(c.participantCpf || '');
  return cpf.length === 11 ? cpf : `n:${fold(c.participantName)}`;
}

/** "2026-03" da data de emissão ('' se faltar). */
export function issueMonthKey(c: Pick<TrainingCertificate, 'issueDate'>): string {
  const m = /^(\d{4})-(\d{2})/.exec(c.issueDate || '');
  return m ? `${m[1]}-${m[2]}` : '';
}

/** "Março/2026" a partir de "2026-03". */
export function monthLabel(key: string): string {
  const [y, m] = key.split('-');
  const name = MONTH_NAMES[Number(m) - 1];
  return y && name ? `${name}/${y}` : 'Sem data';
}

/**
 * @param clients empresas cadastradas no módulo: a empresa escolhida no filtro
 * também encontra os certificados com o nome fantasia ou outra grafia dela.
 */
export function filterIssuedCertificates(certs: TrainingCertificate[], f: IssuedReportFilter, clients: RegisteredCompany[] = []): TrainingCertificate[] {
  const q = fold(f.participant || '');
  const digits = (f.participant || '').replace(/\D/g, '');
  const company = fold(f.company || '');
  const registered = f.company ? matchRegisteredCompany(f.company, clients) : undefined;
  const sameCompany = (c: TrainingCertificate) => fold(certificateCompany(c)) === company
    || (!!registered && !!matchRegisteredCompany(c.participantCompany || '', [registered]));
  const year = (f.year || '').trim();
  const month = year && f.month ? String(Number(f.month)).padStart(2, '0') : '';
  return certs.filter(c => {
    if (!f.includeCancelled && c.status === 'cancelado') return false;
    if (q) {
      const byName = fold(c.participantName).includes(q);
      const byCpf = digits.length >= 3 && onlyDigits(c.participantCpf || '').includes(digits);
      if (!byName && !byCpf) return false;
    }
    if (company && !sameCompany(c)) return false;
    const issue = issueMonthKey(c);
    if (year && issue.slice(0, 4) !== year) return false;
    if (month && issue.slice(5, 7) !== month) return false;
    return true;
  }).sort((a, b) => (b.issueDate || '').localeCompare(a.issueDate || '')
    || a.participantName.localeCompare(b.participantName, 'pt-BR')
    || (a.certificateNumber || '').localeCompare(b.certificateNumber || ''));
}

export function groupIssuedCertificates(certs: TrainingCertificate[], by: IssuedGroupBy): IssuedGroup[] {
  const map = new Map<string, { label: string; total: number; cancelled: number; people: Set<string> }>();
  certs.forEach(c => {
    let key: string; let label: string;
    if (by === 'empresa') { label = certificateCompany(c); key = fold(label); }
    else if (by === 'curso') { label = c.courseName || 'Sem curso'; key = fold(label); }
    else if (by === 'mes') { key = issueMonthKey(c); label = monthLabel(key); }
    else { key = participantKey(c); label = c.participantName || 'Sem nome'; }
    const g = map.get(key) || { label, total: 0, cancelled: 0, people: new Set<string>() };
    g.total++;
    if (c.status === 'cancelado') g.cancelled++;
    g.people.add(participantKey(c));
    map.set(key, g);
  });
  const groups = Array.from(map, ([key, g]) => ({ key, label: g.label, total: g.total, participants: g.people.size, cancelled: g.cancelled }));
  // mês: em ordem cronológica; demais: mais certificados primeiro, depois nome
  return by === 'mes'
    ? groups.sort((a, b) => a.key.localeCompare(b.key))
    : groups.sort((a, b) => b.total - a.total || a.label.localeCompare(b.label, 'pt-BR'));
}

export function summarizeIssued(certs: TrainingCertificate[]): IssuedSummary {
  return {
    total: certs.length,
    cancelled: certs.filter(c => c.status === 'cancelado').length,
    participants: new Set(certs.map(participantKey)).size,
    companies: new Set(certs.map(c => fold(certificateCompany(c)))).size,
    courses: new Set(certs.map(c => fold(c.courseName))).size
  };
}

/** Empresas existentes nos certificados (para o filtro), em ordem alfabética. */
export function companyOptions(certs: TrainingCertificate[]): string[] {
  const map = new Map<string, string>();
  certs.forEach(c => { const label = certificateCompany(c); if (!map.has(fold(label))) map.set(fold(label), label); });
  return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

/** Anos de emissão (mais recente primeiro). */
export function yearOptions(certs: TrainingCertificate[]): string[] {
  return Array.from(new Set(certs.map(c => issueMonthKey(c).slice(0, 4)).filter(Boolean))).sort().reverse();
}

/** Colaboradores (nomes) para sugerir no filtro. */
export function participantOptions(certs: TrainingCertificate[]): string[] {
  const map = new Map<string, string>();
  certs.forEach(c => { if (c.participantName && !map.has(participantKey(c))) map.set(participantKey(c), c.participantName); });
  return Array.from(new Set(map.values())).sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

/** Descrição dos filtros (subtítulo do PDF e nome do arquivo). */
export function describeFilter(f: IssuedReportFilter): string {
  const parts: string[] = [];
  if (f.year) parts.push(f.month ? `${MONTH_NAMES[Number(f.month) - 1]}/${f.year}` : `Ano ${f.year}`);
  else parts.push('Todo o período');
  if (f.company) parts.push(`Empresa: ${f.company}`);
  if (f.participant?.trim()) parts.push(`Colaborador: ${f.participant.trim()}`);
  if (f.includeCancelled) parts.push('inclui cancelados');
  return parts.join('   ·   ');
}

export function issuedReportFileName(f: IssuedReportFilter, ext: 'pdf' | 'csv'): string {
  const period = f.year ? (f.month ? `${f.year}-${String(Number(f.month)).padStart(2, '0')}` : f.year) : 'todos';
  return `Certificados_emitidos_${period}.${ext}`;
}

export const ISSUED_COLUMNS = ['Colaborador', 'CPF', 'Empresa', 'Treinamento', 'Nº do certificado', 'Emissão', 'Validade', 'Situação'];

/** Linhas da tabela (tela, PDF e CSV), na ordem de ISSUED_COLUMNS. */
export function issuedRow(c: TrainingCertificate, today: string = todayIso()): string[] {
  return [
    c.participantName,
    formatCpf(c.participantCpf || ''),
    certificateCompany(c),
    c.courseName,
    c.certificateNumber || '',
    formatDateBr(c.issueDate),
    c.expiryDate ? formatDateBr(c.expiryDate) : 'Sem vencimento',
    SITUATION_LABEL[certificateSituation(c, today)]
  ];
}

/** CSV para Excel (separador ";", BOM UTF-8). */
export function issuedCsv(certs: TrainingCertificate[], today: string = todayIso()): string {
  const cell = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [ISSUED_COLUMNS, ...certs.map(c => issuedRow(c, today))];
  return '﻿' + lines.map(l => l.map(cell).join(';')).join('\r\n');
}
