/**
 * Figura-resumo dos subsistemas que compõem um SPDA (desenho próprio do app, em SVG), no estilo do
 * infográfico: edificação com captação (cobertura), descidas (perímetro), equipotencialização (BEP) e
 * aterramento (eletrodo enterrado), com a descarga atmosférica e os rótulos de cada subsistema.
 * Usada no relatório técnico, ao final do capítulo "Os subsistemas do SPDA e os ensaios realizados".
 */
import React from 'react';

const NAVY = '#0A2540';
const RED = '#dc2626';
const WALL = '#eef2f7';
const WALL_SIDE = '#dbe3ec';
const EDGE = '#64748b';
const WIN = '#bfdbfe';
const SOIL = '#8b5e34';
const SOIL_DK = '#6b4423';
const CLOUD = '#9aa3af';

/** Rótulo: faixa azul com o título + caixa branca com a descrição e uma linha de chamada até o ponto. */
const Callout: React.FC<{ x: number; y: number; w: number; title: string; lines: string[] }> = ({ x, y, w, title, lines }) => (
  <g>
    <rect x={x} y={y} width={w} height="26" rx="5" fill={NAVY} />
    <text x={x + 12} y={y + 18} fill="#ffffff" fontSize="13.5" fontWeight="700" letterSpacing="0.3">{title}</text>
    <rect x={x} y={y + 28} width={w} height={lines.length * 15 + 12} rx="5" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1" />
    {lines.map((ln, i) => (
      <text key={i} x={x + 12} y={y + 46 + i * 15} fill="#1f2937" fontSize="11">{ln}</text>
    ))}
  </g>
);

export const SpdaOverviewDiagram: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 960 620" className={className} xmlns="http://www.w3.org/2000/svg" role="img"
    aria-label="Figura-resumo dos subsistemas que compõem um SPDA: captação, descidas, equipotencialização e aterramento">
    {/* título */}
    <rect x="220" y="8" width="520" height="34" rx="6" fill={NAVY} />
    <text x="480" y="31" textAnchor="middle" fill="#ffffff" fontSize="17" fontWeight="800" letterSpacing="0.5">SUBSISTEMAS QUE COMPÕEM UM SPDA</text>

    {/* nuvem + descarga atmosférica */}
    <g>
      <ellipse cx="455" cy="92" rx="48" ry="22" fill={CLOUD} />
      <ellipse cx="500" cy="84" rx="38" ry="24" fill={CLOUD} />
      <ellipse cx="520" cy="100" rx="34" ry="18" fill="#b6bcc6" />
      <path d="M498,108 L486,138 L500,138 L482,172 L516,132 L502,132 L514,108 Z" fill="#f59e0b" stroke="#b45309" strokeWidth="1" />
    </g>

    {/* solo */}
    <rect x="285" y="498" width="390" height="118" fill={SOIL} />
    <rect x="285" y="498" width="390" height="10" fill="#7aa84a" />
    <rect x="285" y="560" width="390" height="56" fill={SOIL_DK} opacity="0.5" />

    {/* edificação (frente + lateral simples) */}
    <path d="M360,210 L600,210 L636,188 L396,188 Z" fill={WALL_SIDE} stroke={EDGE} strokeWidth="1.2" />
    <path d="M600,210 L636,188 L636,476 L600,498 Z" fill={WALL_SIDE} stroke={EDGE} strokeWidth="1.2" />
    <rect x="360" y="210" width="240" height="288" fill={WALL} stroke={EDGE} strokeWidth="1.2" />
    {/* janelas */}
    {[0, 1, 2, 3, 4].map(r => [0, 1, 2, 3].map(c => (
      <rect key={`${r}-${c}`} x={374 + c * 56} y={224 + r * 52} width="40" height="36" fill={WIN} stroke="#9fb4cc" strokeWidth="0.8" />
    )))}
    {/* porta */}
    <rect x="462" y="454" width="36" height="44" fill="#9fb4cc" stroke={EDGE} strokeWidth="0.8" />

    {/* CAPTAÇÃO — malha na cobertura + captores + captor principal */}
    <g stroke={RED} strokeWidth="3" fill="none" strokeLinecap="round">
      <path d="M360,210 L600,210 L636,188 L396,188 Z" />
      <line x1="440" y1="188" x2="404" y2="210" />
      <line x1="520" y1="188" x2="484" y2="210" />
      <line x1="596" y1="188" x2="560" y2="210" />
    </g>
    {[400, 480, 560].map((cx, i) => (
      <line key={i} x1={cx} y1="199" x2={cx} y2="176" stroke={RED} strokeWidth="3" strokeLinecap="round" />
    ))}
    {/* captor principal (recebe a descarga) */}
    <line x1="480" y1="199" x2="480" y2="150" stroke={RED} strokeWidth="3.5" strokeLinecap="round" />
    <circle cx="480" cy="150" r="4" fill="#f59e0b" stroke="#b45309" strokeWidth="1" />

    {/* DESCIDAS — condutores verticais no perímetro, até o solo */}
    <g stroke={RED} strokeWidth="3.2" fill="none" strokeLinecap="round">
      <path d="M363,210 L363,498 L363,540" />
      <path d="M597,210 L597,498 L597,540" />
    </g>

    {/* EQUIPOTENCIALIZAÇÃO — barra (BEP) interligando massas, no térreo */}
    <g>
      <rect x="402" y="430" width="116" height="12" rx="2" fill="#facc15" stroke="#a16207" strokeWidth="1" />
      {[414, 444, 474, 504].map((cx, i) => (
        <line key={i} x1={cx} y1="430" x2={cx} y2="414" stroke="#16a34a" strokeWidth="2.4" strokeLinecap="round" />
      ))}
      <line x1="460" y1="442" x2="460" y2="470" stroke="#16a34a" strokeWidth="2.4" strokeLinecap="round" />
    </g>

    {/* ATERRAMENTO — anel enterrado (tracejado) + hastes */}
    <path d="M320,548 L640,548" stroke={RED} strokeWidth="3" strokeDasharray="10 6" fill="none" strokeLinecap="round" />
    {[360, 480, 600].map((cx, i) => (
      <line key={i} x1={cx} y1="540" x2={cx} y2="592" stroke="#b45309" strokeWidth="4" strokeLinecap="round" />
    ))}

    {/* linhas de chamada */}
    <g stroke={NAVY} strokeWidth="1.3" fill="none">
      <path d="M300,208 L360,214" />
      <path d="M300,452 L402,438" />
      <path d="M660,250 L597,262" />
      <path d="M660,520 L600,548" />
      <circle cx="360" cy="214" r="3.5" fill={NAVY} stroke="none" />
      <circle cx="402" cy="438" r="3.5" fill={NAVY} stroke="none" />
      <circle cx="597" cy="262" r="3.5" fill={NAVY} stroke="none" />
      <circle cx="600" cy="548" r="3.5" fill={NAVY} stroke="none" />
    </g>

    {/* rótulos */}
    <Callout x={16} y={150} w={284} title="CAPTAÇÃO" lines={['Elementos na cobertura que', 'interceptam a descarga e a', 'conduzem às descidas.']} />
    <Callout x={16} y={408} w={284} title="EQUIPOTENCIALIZAÇÃO" lines={['Interliga massas e sistemas', 'ao SPDA, reduzindo as', 'diferenças de potencial.']} />
    <Callout x={660} y={196} w={284} title="DESCIDAS" lines={['Conduzem a corrente da', 'captação ao aterramento,', 'no perímetro da edificação.']} />
    <Callout x={660} y={470} w={284} title="ATERRAMENTO" lines={['Elementos enterrados que', 'dispersam a corrente no', 'solo, com segurança.']} />
  </svg>
);
