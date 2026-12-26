import { describe, expect, it } from 'vitest';
import { canUseModule, enabledModulesForAccount, getAssignableModules, getAvailableWorkspaces, licensableModuleIds } from '../workspaces';

const ids = (list: Array<{ id: string }>) => list.map(w => w.id);

describe('Módulos liberados por usuário', () => {
  it('sem restrição no cadastro: todos os módulos do perfil', () => {
    expect(ids(getAvailableWorkspaces({}, { role: 'tecnico', allowedModules: null }))).toEqual(['ensaios', 'treinamentos', 'spda']);
    expect(ids(getAvailableWorkspaces({}, { role: 'tecnico' }))).toEqual(['ensaios', 'treinamentos', 'spda']);
  });

  it('restrito: só os módulos marcados', () => {
    expect(ids(getAvailableWorkspaces({}, { role: 'tecnico', allowedModules: ['treinamentos'] }))).toEqual(['treinamentos']);
    expect(ids(getAvailableWorkspaces({}, { role: 'administrativo', allowedModules: ['ensaios'] }))).toEqual(['ensaios']);
    expect(getAvailableWorkspaces({}, { role: 'tecnico', allowedModules: [] })).toEqual([]);
  });

  it('administrador acessa todos, mesmo com restrição gravada', () => {
    expect(canUseModule({ role: 'admin', allowedModules: ['ensaios'] }, 'treinamentos')).toBe(true);
    expect(canUseModule({ role: 'tecnico', isMasterAdmin: true, allowedModules: [] }, 'ensaios')).toBe(true);
  });

  it('módulo desligado para a empresa não aparece nem pode ser liberado', () => {
    const info = { enabledModules: { treinamentos: false, spda: false, gestao: false } };
    expect(ids(getAssignableModules(info))).toEqual(['ensaios']);
    expect(ids(getAvailableWorkspaces(info, { role: 'tecnico', allowedModules: null }))).toEqual(['ensaios']);
  });

  it('Gestão (financeiro) só para administrador e administrativo', () => {
    expect(ids(getAvailableWorkspaces({}, { role: 'administrativo', allowedModules: null }))).toContain('gestao');
    expect(ids(getAvailableWorkspaces({}, { role: 'admin', allowedModules: null }))).toContain('gestao');
    expect(ids(getAvailableWorkspaces({}, { role: 'tecnico', allowedModules: null }))).not.toContain('gestao');
    expect(ids(getAvailableWorkspaces({}, { role: 'responsavel_tecnico', allowedModules: null }))).not.toContain('gestao');
  });

  it('Gestão: Clientes logo abaixo do Painel, sem Ordens de Serviço', () => {
    const w = getAvailableWorkspaces({}, { role: 'administrativo', allowedModules: null }).find(x => x.id === 'gestao')!;
    expect(w.groups).toEqual(['mod-gestao-inicio', 'clientes', 'mod-gestao', 'mod-gestao-comercial', 'mod-gestao-operacional', 'mod-gestao-rh', 'mod-gestao-financeiro', 'sistema']);
    expect(w.hiddenItems).toContain('service_orders');
    expect(w.home).toBe('gestao');
  });

  it('perfil cliente continua só com os ensaios', () => {
    expect(ids(getAvailableWorkspaces({}, { role: 'cliente', allowedModules: null }))).toEqual(['ensaios']);
  });
});

describe('Gestão de Acessos (só master)', () => {
  it('aparece só para o administrador master', () => {
    expect(ids(getAvailableWorkspaces({}, { role: 'admin', isMasterAdmin: true, allowedModules: null }))).toContain('acessos');
    expect(ids(getAvailableWorkspaces({}, { role: 'admin', isMasterAdmin: false, allowedModules: null }))).not.toContain('acessos');
    expect(ids(getAvailableWorkspaces({}, { role: 'tecnico', allowedModules: null }))).not.toContain('acessos');
  });

  it('não entra na lista de módulos liberáveis no cadastro de usuários', () => {
    expect(ids(getAssignableModules({}))).not.toContain('acessos');
  });

  it('Ensaios de EPI desligado para a empresa some da escolha de módulos', () => {
    expect(ids(getAvailableWorkspaces({ enabledModules: { ensaios: false } }, { role: 'tecnico', allowedModules: null }))).toEqual(['treinamentos', 'spda']);
  });
});

describe('Tela inicial de cada módulo', () => {
  it('o SPDA abre no Painel do SPDA (nunca no painel dos Ensaios de EPI)', () => {
    const ws = getAvailableWorkspaces({}, { role: 'tecnico', allowedModules: null });
    expect(ws.find(w => w.id === 'spda')?.home).toBe('spda_dashboard');
    expect(ws.find(w => w.id === 'treinamentos')?.home).toBe('treinamentos');
    expect(ws.find(w => w.id === 'ensaios')?.home).toBe('dashboard');
  });
});

describe('Empresa criada por conta com módulos definidos', () => {
  it('Gestão entra na lista de módulos liberáveis (o de Acessos, só do master, não)', () => {
    expect(licensableModuleIds()).toEqual(expect.arrayContaining(['ensaios', 'treinamentos', 'spda', 'gestao']));
    expect(licensableModuleIds()).not.toContain('acessos');
  });

  it('desliga a Gestão quando a conta não a pediu, mesmo para o administrador da empresa', () => {
    const info = { enabledModules: enabledModulesForAccount(['treinamentos']) };
    expect(info.enabledModules.gestao).toBe(false);
    expect(ids(getAvailableWorkspaces(info, { role: 'admin', allowedModules: ['treinamentos'] }))).toEqual(['treinamentos']);
  });

  it('liga a Gestão quando a conta a pediu', () => {
    const info = { enabledModules: enabledModulesForAccount(['gestao']) };
    expect(ids(getAvailableWorkspaces(info, { role: 'admin', allowedModules: ['gestao'] }))).toEqual(['gestao']);
  });
});
