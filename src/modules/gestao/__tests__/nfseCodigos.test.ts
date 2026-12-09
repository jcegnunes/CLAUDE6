import { describe, expect, it } from 'vitest';
import {
  buscarClassificacoes, buscarIndicadores, buscarNbs, buscarServicos, carregarCodigos, completar, cstDe, fmtNbs, fmtTribNac, opcoesIbsCbs
} from '../nfse/codigos';

describe('NFS-e: base de códigos oficial', () => {
  it('acha o serviço por número ou por palavra (sem acento)', async () => {
    const b = await carregarCodigos();
    expect(b.servicos.length).toBeGreaterThan(300);
    expect(buscarServicos(b, '1709')[0]).toMatchObject({ codigo: '170901' });
    expect(buscarServicos(b, '17.09.01')[0].codigo).toBe('170901');
    expect(buscarServicos(b, 'pericias laudos').map(s => s.codigo)).toContain('170901');
    expect(buscarServicos(b, 'manutencao conservacao maquinas').map(s => s.codigo)).toContain('140101');
    expect(fmtTribNac('170901')).toBe('17.09.01');
  });

  it('NBS ligados ao serviço vêm primeiro, marcados como indicados', async () => {
    const b = await carregarCodigos();
    const l = buscarNbs(b, '', '170901');
    expect(l[0].sugerido).toBe(true);
    expect(l.filter(n => n.sugerido).map(n => n.codigo)).toContain('114044300');
    expect(buscarNbs(b, 'sistemas', '170901')[0].codigo).toBe('114044300');
    expect(fmtNbs('114044300')).toBe('1.1404.43.00');
  });

  it('IBS/CBS pela tabela de correlação (Anexo VIII)', async () => {
    const b = await carregarCodigos();
    const o = opcoesIbsCbs(b, '170901', '114044300');
    expect(o.ind.map(i => i.codigo)).toEqual(['050101', '050102']);
    expect(o.cls.map(c => c.codigo)).toEqual(['000001']);
    expect(cstDe('200046')).toBe('200');
    // um só cClassTrib: preenche; dois cIndOp: deixa escolher
    expect(completar(b, { cTribNac: '170901', cNBS: '114044300' })).toEqual({ cClassTrib: '000001', cstIbsCbs: '000' });
    expect(buscarIndicadores(b, '', '170901', '114044300')[0]).toMatchObject({ codigo: '050101', sugerido: true });
    expect(buscarClassificacoes(b, 'imoveis', '070202').map(c => c.codigo)).toContain('200046');
  });
});
