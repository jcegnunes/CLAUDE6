import { describe, expect, it } from 'vitest';
import { companyChoices, companyLabel, companyOptionText, matchRegisteredCompany, normalizeCompanyName } from '../companies';
import { buildImportRows } from '../spreadsheetImport';
import type { TrainingCourse } from '../types';

const ESCAMAX = { id: 'cli-1', razaoSocial: 'ESCAMAX MANUTENCAO DE EQUIPAMENTOS DE MOBILIDADE LTDA', nomeFantasia: 'ESCAMAX', cnpj: '24.845.692/0001-37' };
const BETA = { id: 'cli-2', razaoSocial: '', nomeFantasia: 'Beta Serviços', cnpj: '' };
const DUP = { id: 'cli-3', razaoSocial: 'escamax manutenção de equipamentos de mobilidade ltda', nomeFantasia: '', cnpj: '' };
const CLIENTS = [ESCAMAX, BETA, DUP];

describe('Empresas cadastradas no módulo Treinamentos', () => {
  it('nome impresso é a razão social (senão o nome fantasia)', () => {
    expect(companyLabel(ESCAMAX)).toBe('ESCAMAX MANUTENCAO DE EQUIPAMENTOS DE MOBILIDADE LTDA');
    expect(companyLabel(BETA)).toBe('Beta Serviços');
    expect(companyOptionText(ESCAMAX)).toBe('ESCAMAX MANUTENCAO DE EQUIPAMENTOS DE MOBILIDADE LTDA (ESCAMAX)');
    expect(companyOptionText(BETA)).toBe('Beta Serviços');
  });

  it('lista sem repetir o mesmo nome, em ordem alfabética', () => {
    expect(companyChoices(CLIENTS).map(c => c.id)).toEqual(['cli-2', 'cli-1']);
    expect(companyChoices([{ id: 'x', razaoSocial: '', nomeFantasia: '', cnpj: '' }])).toEqual([]);
  });

  it('reconhece pela razão social, nome fantasia (sem acento/maiúscula/pontuação) ou CNPJ', () => {
    expect(matchRegisteredCompany('Escamax', CLIENTS)?.id).toBe('cli-1');
    expect(matchRegisteredCompany('Escamax Manutenção de Equipamentos de Mobilidade Ltda.', CLIENTS)?.id).toBe('cli-1');
    expect(matchRegisteredCompany('24845692000137', CLIENTS)?.id).toBe('cli-1');
    expect(matchRegisteredCompany('beta servicos', CLIENTS)?.id).toBe('cli-2');
    expect(matchRegisteredCompany('Escamas', CLIENTS)).toBeUndefined();
    expect(matchRegisteredCompany('', CLIENTS)).toBeUndefined();
  });

  it('padroniza o nome quando reconhece; senão mantém o texto', () => {
    expect(normalizeCompanyName('escamax', CLIENTS)).toBe('ESCAMAX MANUTENCAO DE EQUIPAMENTOS DE MOBILIDADE LTDA');
    expect(normalizeCompanyName('  Outra   Ltda ', CLIENTS)).toBe('Outra Ltda');
  });
});

describe('Planilha de certificados — empresa do cadastro', () => {
  const course: TrainingCourse = { id: 'k', companyId: 'c', createdAt: '', updatedAt: '', code: 'NR-35', name: 'NR-35', normReference: '', workloadHours: 8, validityMonths: 24, modality: 'presencial', minAttendance: 100, topics: [], active: true };
  const raw = [
    { Nome: 'Maria', 'Colaborador da Empresa': 'Escamax' },
    { Nome: 'João', 'Colaborador da Empresa': 'Empresa Nova' },
    { Nome: 'Pedro' }
  ];
  const base = { courses: [course], instructors: [], existing: [], clients: CLIENTS };
  const defaults = { courseId: 'k', startDate: '2026-12-01', instructorIds: [] };

  it('sem empresa escolhida: usa a da planilha trocada pelo nome do cadastro e avisa as não cadastradas', () => {
    const rows = buildImportRows(raw, { ...base, defaults });
    expect(rows.map(r => r.company)).toEqual(['ESCAMAX MANUTENCAO DE EQUIPAMENTOS DE MOBILIDADE LTDA', 'Empresa Nova', '']);
    expect(rows[1].warnings).toContain('Empresa não cadastrada: Empresa Nova');
    expect(rows[0].warnings.some(w => w.startsWith('Empresa'))).toBe(false);
  });

  it('empresa escolhida vale para todas as linhas', () => {
    const rows = buildImportRows(raw, { ...base, defaults: { ...defaults, company: 'Beta Serviços' } });
    expect(rows.map(r => r.company)).toEqual(['Beta Serviços', 'Beta Serviços', 'Beta Serviços']);
    expect(rows.some(r => r.warnings.some(w => w.startsWith('Empresa')))).toBe(false);
  });

  it('sem cadastro informado: mantém a coluna como veio (comportamento anterior)', () => {
    const rows = buildImportRows(raw, { courses: [course], instructors: [], existing: [], defaults });
    expect(rows.map(r => r.company)).toEqual(['Escamax', 'Empresa Nova', '']);
  });
});
