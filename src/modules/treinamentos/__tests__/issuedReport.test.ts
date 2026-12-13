import { describe, expect, it } from 'vitest';
import {
  companyOptions, describeFilter, filterIssuedCertificates, groupIssuedCertificates, issuedCsv, issuedReportFileName,
  issuedRow, monthLabel, NO_COMPANY_LABEL, participantOptions, summarizeIssued, yearOptions
} from '../issuedReport';
import type { TrainingCertificate } from '../types';

let seq = 0;
function cert(p: Partial<TrainingCertificate>): TrainingCertificate {
  seq++;
  return {
    id: `c${seq}`, companyId: 'co', createdAt: '', updatedAt: '',
    certificateNumber: `TRE-${String(seq).padStart(4, '0')}`, validationCode: `VAL-${seq}`,
    courseId: 'k', courseName: 'NR-10 Básico', normReference: '', workloadHours: 40, modality: 'presencial', topics: [],
    participantName: 'Fulano', participantCpf: '', startDate: '2026-01-01', endDate: '2026-01-01', location: '',
    issueDate: '2026-01-10', instructorIds: [], instructorNames: [], instructors: [], status: 'valido',
    ...p
  };
}

const CERTS = [
  cert({ participantName: 'Maria da Silva', participantCpf: '529.982.247-25', participantCompany: 'Acme Ltda', courseName: 'NR-10 Básico', issueDate: '2026-03-05', expiryDate: '2028-03-05' }),
  cert({ participantName: 'Maria da Silva', participantCpf: '52998224725', participantCompany: 'ACME LTDA', courseName: 'NR-35', issueDate: '2026-03-20', expiryDate: '2028-03-20' }),
  cert({ participantName: 'João Souza', participantCpf: '111.444.777-35', participantCompany: 'Beta S.A.', courseName: 'NR-35', issueDate: '2026-04-02' }),
  cert({ participantName: 'Pedro Lima', participantCpf: '', participantCompany: '-', courseName: 'NR-06', issueDate: '2025-12-15' }),
  cert({ participantName: 'Ana Paula', participantCpf: '935.411.347-80', participantCompany: 'Beta S.A.', courseName: 'NR-10 Básico', issueDate: '2026-03-07', status: 'cancelado' })
];

describe('Relatório de certificados emitidos — filtros', () => {
  it('sem filtro: todos menos os cancelados, do mais recente para o mais antigo', () => {
    const r = filterIssuedCertificates(CERTS, {});
    expect(r.map(c => c.issueDate)).toEqual(['2026-04-02', '2026-03-20', '2026-03-05', '2025-12-15']);
    expect(filterIssuedCertificates(CERTS, { includeCancelled: true })).toHaveLength(5);
  });

  it('filtra pelo colaborador (nome sem acento/maiúscula ou CPF)', () => {
    expect(filterIssuedCertificates(CERTS, { participant: 'joao' }).map(c => c.participantName)).toEqual(['João Souza']);
    expect(filterIssuedCertificates(CERTS, { participant: 'MARIA' })).toHaveLength(2);
    expect(filterIssuedCertificates(CERTS, { participant: '529.982' })).toHaveLength(2);
    expect(filterIssuedCertificates(CERTS, { participant: 'ninguém' })).toHaveLength(0);
  });

  it('filtra pela empresa (sem diferenciar maiúsculas) e reconhece "sem empresa"', () => {
    expect(filterIssuedCertificates(CERTS, { company: 'Acme Ltda' })).toHaveLength(2);
    expect(filterIssuedCertificates(CERTS, { company: NO_COMPANY_LABEL }).map(c => c.participantName)).toEqual(['Pedro Lima']);
    expect(filterIssuedCertificates(CERTS, { company: 'Beta S.A.', includeCancelled: true })).toHaveLength(2);
  });

  it('empresa do cadastro: encontra também o nome fantasia e outras grafias dela', () => {
    const acme = { id: 'cli-a', razaoSocial: 'ACME COMERCIO LTDA', nomeFantasia: 'Acme Ltda', cnpj: '' };
    const extra = [...CERTS, cert({ participantName: 'Rita', participantCompany: 'ACME COMERCIO LTDA', issueDate: '2026-05-01' })];
    expect(filterIssuedCertificates(extra, { company: 'ACME COMERCIO LTDA' }, [acme]).map(c => c.participantName))
      .toEqual(['Rita', 'Maria da Silva', 'Maria da Silva']);
    // sem o cadastro: só o mesmo nome
    expect(filterIssuedCertificates(extra, { company: 'ACME COMERCIO LTDA' })).toHaveLength(1);
  });

  it('filtra só pelo ano ou por mês e ano; mês sem ano é ignorado', () => {
    expect(filterIssuedCertificates(CERTS, { year: '2026' })).toHaveLength(3);
    expect(filterIssuedCertificates(CERTS, { year: '2025' })).toHaveLength(1);
    expect(filterIssuedCertificates(CERTS, { year: '2026', month: '3' })).toHaveLength(2);
    expect(filterIssuedCertificates(CERTS, { year: '2026', month: '03', includeCancelled: true })).toHaveLength(3);
    expect(filterIssuedCertificates(CERTS, { month: '3' })).toHaveLength(4);
  });

  it('combina os filtros', () => {
    expect(filterIssuedCertificates(CERTS, { participant: 'maria', company: 'acme ltda', year: '2026', month: '3' })).toHaveLength(2);
    expect(filterIssuedCertificates(CERTS, { participant: 'maria', year: '2026', month: '4' })).toHaveLength(0);
  });
});

describe('Relatório de certificados emitidos — agrupamentos e totais', () => {
  const all = filterIssuedCertificates(CERTS, { includeCancelled: true });

  it('agrupa por empresa (mais certificados primeiro)', () => {
    const g = groupIssuedCertificates(all, 'empresa');
    // grafias diferentes da mesma empresa ficam juntas (vale a do certificado mais recente)
    expect(g.map(x => [x.label, x.total, x.participants, x.cancelled])).toEqual([
      ['ACME LTDA', 2, 1, 0],
      ['Beta S.A.', 2, 2, 1],
      [NO_COMPANY_LABEL, 1, 1, 0]
    ]);
  });

  it('agrupa por curso e por colaborador (CPF com ou sem máscara é a mesma pessoa)', () => {
    expect(groupIssuedCertificates(all, 'curso').map(x => [x.label, x.total])).toEqual([['NR-10 Básico', 2], ['NR-35', 2], ['NR-06', 1]]);
    const people = groupIssuedCertificates(all, 'colaborador');
    expect(people[0]).toMatchObject({ label: 'Maria da Silva', total: 2, participants: 1 });
    expect(people).toHaveLength(4);
  });

  it('agrupa por mês em ordem cronológica', () => {
    expect(groupIssuedCertificates(all, 'mes').map(x => [x.label, x.total])).toEqual([
      ['Dezembro/2025', 1], ['Março/2026', 3], ['Abril/2026', 1]
    ]);
    expect(monthLabel('')).toBe('Sem data');
  });

  it('resume os totais', () => {
    expect(summarizeIssued(all)).toEqual({ total: 5, cancelled: 1, participants: 4, companies: 3, courses: 3 });
    expect(summarizeIssued([])).toEqual({ total: 0, cancelled: 0, participants: 0, companies: 0, courses: 0 });
  });

  it('opções dos filtros', () => {
    expect(companyOptions(CERTS)).toEqual(['Acme Ltda', 'Beta S.A.', NO_COMPANY_LABEL]);
    expect(yearOptions(CERTS)).toEqual(['2026', '2025']);
    expect(participantOptions(CERTS)).toEqual(['Ana Paula', 'João Souza', 'Maria da Silva', 'Pedro Lima']);
  });
});

describe('Relatório de certificados emitidos — saída', () => {
  it('linha da tabela com validade e situação', () => {
    expect(issuedRow(CERTS[0], '2026-12-13')).toEqual(['Maria da Silva', '529.982.247-25', 'Acme Ltda', 'NR-10 Básico', CERTS[0].certificateNumber, '05/03/2026', '05/03/2028', 'Válido']);
    expect(issuedRow(CERTS[2], '2026-12-13')[6]).toBe('Sem vencimento');
    expect(issuedRow(CERTS[4], '2026-12-13')[7]).toBe('Cancelado');
  });

  it('CSV com BOM, ";" e aspas escapadas', () => {
    const csv = issuedCsv([cert({ participantName: 'Zé "Bigode"', participantCompany: 'X; Y', issueDate: '2026-05-01' })], '2026-12-13');
    expect(csv.startsWith('﻿"Colaborador";"CPF"')).toBe(true);
    const line = csv.split('\r\n')[1];
    expect(line).toContain('"Zé ""Bigode"""');
    expect(line).toContain('"X; Y"');
  });

  it('descrição dos filtros e nome do arquivo', () => {
    expect(describeFilter({ year: '2026', month: '3', company: 'Acme' })).toBe('Março/2026   ·   Empresa: Acme');
    expect(describeFilter({})).toBe('Todo o período');
    expect(issuedReportFileName({ year: '2026', month: '3' }, 'pdf')).toBe('Certificados_emitidos_2026-03.pdf');
    expect(issuedReportFileName({}, 'csv')).toBe('Certificados_emitidos_todos.csv');
  });
});
