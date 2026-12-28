import { describe, expect, it, vi } from 'vitest';

const state = { on: false };
vi.mock('../syncEngine', () => ({
  DielectricStorageService: {
    getCompanyInfo: () => ({ clientLogoInReports: state.on }),
    getClients: () => [
      { id: 'a', razaoSocial: 'ACME LTDA', nomeFantasia: 'Acme', logoUrl: 'data:image/png;base64,AAAA' },
      { id: 'b', razaoSocial: 'SEM LOGO SA', nomeFantasia: '' },
      { id: 'c', razaoSocial: 'EXCLUIDA', logoUrl: 'data:image/png;base64,BBBB', deletedAt: '2026-01-01' }
    ]
  }
}));

import { clientLogoOf, reportClientLogo } from '../clientLogo';

describe('logo do cliente nos relatórios', () => {
  it('desligada por padrão; ligada usa a logo do cadastro (por id ou nome)', () => {
    state.on = false;
    expect(reportClientLogo('a')).toBeUndefined();
    state.on = true;
    expect(reportClientLogo('a')).toBe('data:image/png;base64,AAAA');
    expect(reportClientLogo(undefined, ' acme ')).toBe('data:image/png;base64,AAAA');
    expect(reportClientLogo('b')).toBeUndefined();
    expect(clientLogoOf('c')).toBeUndefined();
  });
});
