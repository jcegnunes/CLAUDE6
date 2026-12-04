/**
 * Marca de assinatura do Responsável Técnico no bloco de assinatura dos laudos de SPDA.
 * - Com certificado digital ICP-Brasil válido do RT: desenha a APARÊNCIA da assinatura digital
 *   (igual ao certificado de treinamento) — selo + nome do titular à esquerda e os dados do
 *   certificado à direita (Assinado digitalmente por… / ND / Razão / Localização / Data).
 *   A assinatura PAdES é aplicada ao compartilhar/exportar o PDF (ver documentActions.sharePdf).
 * - Sem certificado: cai na assinatura em imagem (signatureUrl), como antes.
 */
import React from 'react';
import { findSigningCert, stampFromDetails } from '../../treinamentos/signingCerts';

/** Data no formato dos leitores de PDF: 2026.12.04 18:25:27-03'00' */
function stampDate(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const m = -d.getTimezoneOffset();
  const a = Math.abs(m);
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
    + `${m >= 0 ? '+' : '-'}${p(Math.floor(a / 60))}'${p(a % 60)}'`;
}

const SealWatermark: React.FC = () => (
  <svg viewBox="0 0 48 48" className="absolute inset-0 m-auto w-10 h-10 opacity-15" aria-hidden>
    <circle cx="24" cy="24" r="16" fill="none" stroke="#059669" strokeWidth="3" />
    <path d="M15 25 l6 6 l12 -14" fill="none" stroke="#059669" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** Caixa com a aparência da assinatura digital (padrão dos leitores de PDF). */
const DigitalStampBox: React.FC<{ cn: string; dn?: string; reason: string; location?: string }> = ({ cn, dn, reason, location }) => (
  <div className="w-full max-w-[82mm] mx-auto flex items-stretch rounded-[2px] border border-slate-300 bg-white/90 overflow-hidden text-left">
    <div className="relative w-[40%] flex items-center justify-center px-1 py-1 border-r border-slate-200">
      <SealWatermark />
      <span className="relative z-10 text-[7.5px] leading-[1.15] font-semibold text-slate-800 text-center break-words">{cn}</span>
    </div>
    <div className="w-[60%] px-1.5 py-1 text-[5.4px] leading-[1.32] text-slate-700 break-words">
      <div>Assinado digitalmente por {cn}</div>
      {dn && <div className="break-all">ND: {dn}</div>}
      <div>Razão: {reason}</div>
      {location && <div>Localização: {location}</div>}
      <div>Data: {stampDate()}</div>
    </div>
  </div>
);

/**
 * Conteúdo da área de assinatura do RT (vai dentro do espaço reservado acima da linha).
 * Decide entre a aparência digital (com certificado) e a imagem de assinatura.
 */
export const RtSignatureMark: React.FC<{ signatureUrl?: string; reason?: string; location?: string }> = ({
  signatureUrl, reason = 'Responsável Técnico – laudo SPDA', location
}) => {
  const cert = findSigningCert('rt', 'rt');
  const valid = !!cert && new Date(cert.validTo).getTime() >= Date.now();
  if (valid && cert) {
    const stamp = cert.details
      ? stampFromDetails(cert.details, reason, cert.holderName || 'Responsável Técnico')
      : { cn: cert.holderName || 'Responsável Técnico', dn: '', reason, person: cert.holderName || '', docLine: '' };
    return <DigitalStampBox cn={stamp.cn} dn={stamp.dn} reason={reason} location={location} />;
  }
  return signatureUrl ? <img src={signatureUrl} alt="Assinatura do responsável técnico" className="max-h-[20mm] object-contain -mb-1" /> : null;
};
