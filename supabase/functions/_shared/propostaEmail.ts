/**
 * E-mail da proposta (assunto, HTML e texto): resumo, mensagem e o botão "Assinar e aprovar online".
 * Usado pelo servidor de envio (nfse-server, rota /api/email). Sem dependências: roda no Node e no Deno.
 */
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const money = (v: unknown) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dateBr = (iso: unknown) => String(iso || '').slice(0, 10).split('-').reverse().join('/');
export const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;

export interface Snapshot {
  empresa?: { nome?: string; telefone?: string; email?: string; cidade?: string; cnpj?: string };
  cliente?: string; numero?: string; titulo?: string; total?: number; validoAte?: string; pagamento?: string; prazoExecucao?: string;
}

export function buildProposalEmail(p: { numero: string; snapshot: Snapshot; mensagem: string; link: string }): { subject: string; html: string; text: string } {
  const { numero, mensagem, link } = p;
  const s = p.snapshot || {};
  const emp = s.empresa || {};
  const empresa = emp.nome || 'Empresa';
  const assunto = `Proposta ${numero}${s.titulo ? ` — ${s.titulo}` : ''} | ${empresa}`;
  const linha = (rot: string, val?: string) => (val ? `<tr><td style="padding:4px 12px 4px 0;color:#64748b;font-size:13px;white-space:nowrap">${esc(rot)}</td><td style="padding:4px 0;font-size:13px;color:#0f172a">${esc(val)}</td></tr>` : '');
  const html = `<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e2e8f0">
<tr><td style="background:#0A2540;color:#fff;padding:18px 22px;font-size:18px;font-weight:bold">${esc(empresa)}</td></tr>
<tr><td style="padding:22px">
<p style="margin:0 0 6px;font-size:12px;color:#64748b;text-transform:uppercase;letter-spacing:.5px;font-weight:bold">Proposta ${esc(numero)}</p>
${s.titulo ? `<p style="margin:0 0 14px;font-size:18px;font-weight:bold;color:#0f172a">${esc(s.titulo)}</p>` : ''}
${mensagem ? `<p style="margin:0 0 16px;font-size:14px;line-height:1.5;color:#1e293b;white-space:pre-line">${esc(mensagem)}</p>` : ''}
<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:10px;margin:0 0 14px"><tr><td style="padding:12px 14px">
<div style="font-size:12px;color:#065f46">Valor total</div><div style="font-size:24px;font-weight:bold;color:#064e3b">${esc(money(s.total))}</div></td></tr></table>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 18px">${linha('Cliente', s.cliente)}${linha('Pagamento', s.pagamento)}${linha('Prazo de execução', s.prazoExecucao)}${linha('Válida até', s.validoAte ? dateBr(s.validoAte) : '')}</table>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto 12px"><tr><td style="background:#059669;border-radius:10px">
<a href="${esc(link)}" style="display:inline-block;padding:14px 26px;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none">Assinar e aprovar online</a></td></tr></table>
<p style="margin:0 0 4px;font-size:12px;color:#64748b;text-align:center">A proposta completa está em PDF, anexa a este e-mail.</p>
<p style="margin:0;font-size:11px;color:#94a3b8;text-align:center;word-break:break-all">${esc(link)}</p>
</td></tr>
<tr><td style="padding:14px 22px;background:#f8fafc;font-size:12px;color:#64748b">${esc([empresa, emp.telefone, emp.email, emp.cidade].filter(Boolean).join(' · '))}</td></tr>
</table></td></tr></table></body></html>`;
  const text = [
    `Proposta ${numero}${s.titulo ? ` — ${s.titulo}` : ''}`, '', mensagem, mensagem ? '' : null,
    `Valor total: ${money(s.total)}`, s.pagamento ? `Pagamento: ${s.pagamento}` : null, s.validoAte ? `Válida até: ${dateBr(s.validoAte)}` : null, '',
    `Para assinar e aprovar online: ${link}`, '', 'A proposta completa está em PDF, anexa a este e-mail.', '', empresa
  ].filter(x => x !== null).join('\n');

  return { subject: assunto, html, text };
}
