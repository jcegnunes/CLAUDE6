/**
 * Guia dos subsistemas do SPDA (relatório técnico, capítulo "Os subsistemas do SPDA e os ensaios realizados"):
 * texto genérico e educativo — o que é cada subsistema, os principais materiais e as inspeções/ensaios
 * realizados em cada um. É o capítulo que antecede a descrição dos subsistemas evidenciados na inspeção.
 * Conteúdo fixo (não depende dos dados da inspeção), baseado na ABNT NBR 5419-3:2026 e NBR 15749.
 */
import type { SubsystemKey } from './systemDescriptions';

export interface SubsystemGuideEntry {
  key: SubsystemKey;
  title: string;
  /** o que é / qual a função do subsistema */
  funcao: string;
  /** principais materiais e componentes empregados */
  materiais: string[];
  /** inspeções e ensaios realizados neste subsistema (detalhados nos capítulos seguintes) */
  ensaios: string[];
}

const SUBSYSTEM_GUIDE_ALL: SubsystemGuideEntry[] = [
  {
    key: 'captacao',
    title: 'Captação',
    funcao: 'Conjunto de elementos instalados na cobertura, destinado a interceptar as descargas atmosféricas e conduzir a corrente elétrica ao subsistema de descidas, delimitando o volume de proteção da edificação (ABNT NBR 5419-3:2026, 5.3).',
    materiais: [
      'Captores tipo Franklin (hastes de pontas) em mastros elevados;',
      'Minicaptores verticais distribuídos nas bordas, cumeeiras e pontos salientes;',
      'Condutores horizontais em malha (método das malhas / gaiola de Faraday) e condutor em anel na platibanda;',
      'Telhas e estruturas metálicas utilizadas como captor natural;',
      'Condutores de cobre nu, alumínio ou aço inoxidável, com fixadores e conectores (seções mínimas da Tabela 7).'
    ],
    ensaios: [
      'Inspeção visual: integridade, fixação e estado dos captores e condutores; ausência de corrosão; método de proteção adotado (ângulo de proteção, esfera rolante ou malhas) e seções mínimas;',
      'Ensaio de continuidade elétrica entre os elementos de captação e as descidas (método de injeção de corrente a 4 fios, Anexo F; critério ≤ 200 mΩ).'
    ]
  },
  {
    key: 'descida',
    title: 'Descidas',
    funcao: 'Condutores responsáveis por conduzir a corrente elétrica captada até o subsistema de aterramento, distribuídos ao longo do perímetro da edificação para dividir a corrente e reduzir os campos eletromagnéticos (ABNT NBR 5419-3:2026, 5.4).',
    materiais: [
      'Condutores de descida externos de cobre ou alumínio, aparentes na fachada;',
      'Descidas naturais pelas armaduras dos pilares de concreto armado ou pelos pilares de estrutura metálica;',
      'Conectores de ensaio (medição) e caixas de inspeção próximas ao solo;',
      'Fixadores, tubos/perfis de proteção mecânica e conexões aparafusadas ou soldadas.'
    ],
    ensaios: [
      'Inspeção visual: quantidade de descidas × mínimo exigido, espaçamento médio, fixação, proteção mecânica e estado das conexões e caixas de inspeção;',
      'Ensaio de continuidade elétrica, por trecho, entre a captação e o aterramento (Anexo F; critério ≤ 200 mΩ).'
    ]
  },
  {
    key: 'aterramento',
    title: 'Aterramento',
    funcao: 'Conjunto de elementos enterrados no solo, destinado a dispersar com segurança a corrente da descarga atmosférica na terra, interligando todas as descidas (ABNT NBR 5419-3:2026, 5.5).',
    materiais: [
      'Eletrodo em anel de cobre nu contornando a edificação (arranjo B);',
      'Hastes de aterramento cravadas (cobreadas), em linha ou complementando o anel (arranjo A);',
      'Aterramento natural pelas armaduras das fundações (sapatas, blocos, estacas e vigas baldrame);',
      'Conectores, solda exotérmica e caixas de inspeção.'
    ],
    ensaios: [
      'Inspeção visual: arranjo do eletrodo, profundidade e afastamento, estado das conexões e das caixas de inspeção;',
      'Ensaio de continuidade elétrica do eletrodo de aterramento e das interligações (Anexo F; critério ≤ 200 mΩ);',
      'Medição da resistência de aterramento pelo método da queda de potencial (ABNT NBR 15749), de caráter informativo (7.1.4).'
    ]
  },
  {
    key: 'dps',
    title: 'Equipotencialização e DPS',
    funcao: 'Interligação dos elementos metálicos e dos sistemas da edificação ao SPDA, reduzindo as diferenças de potencial e o risco de centelhamentos perigosos; os DPS protegem as linhas de energia e sinal que entram na estrutura (ABNT NBR 5419-3:2026, 6.2; ABNT NBR 5419-4:2026).',
    materiais: [
      'Barra de equipotencialização principal (BEP) e barras secundárias;',
      'Condutores de equipotencialização e respectivos conectores;',
      'Dispositivos de proteção contra surtos (DPS) classe I/II;',
      'Ligações às massas metálicas, tubulações e ao condutor de proteção (PE) da instalação elétrica.'
    ],
    ensaios: [
      'Inspeção visual: existência e estado da BEP, das ligações equipotenciais às massas, tubulações e ao condutor de proteção, e dos DPS instalados;',
      'Ensaio de continuidade elétrica das ligações equipotenciais (Anexo F; critério ≤ 200 mΩ).'
    ]
  }
];

/** Entradas do guia; no modo "só aterramento" mostra apenas o subsistema de aterramento. */
export function subsystemGuide(onlyGrounding: boolean): SubsystemGuideEntry[] {
  return onlyGrounding ? SUBSYSTEM_GUIDE_ALL.filter(e => e.key === 'aterramento') : SUBSYSTEM_GUIDE_ALL;
}
