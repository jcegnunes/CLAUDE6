/**
 * Cobrança de uma parcela a receber: PIX copia e cola + QR Code (estático, com
 * valor, gerado aqui a partir da chave PIX da conta) e mensagem pronta para o
 * WhatsApp do cliente. Não passa por banco: a baixa continua manual/conciliação.
 */
import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, MessageCircle } from 'lucide-react';
import { active, clientName, defaultProposalAccount, getSettings, host } from '../repository';
import { whatsappLink } from '../crm';
import { pixPayload } from '../erpRules';
import { dateBr, money } from '../rules';
import type { FinanceEntry } from '../types';
import { btnPrimary, btnSecondary, Field, inputCls, Modal, notify } from './ui';

export const ChargeDialog: React.FC<{ entry: FinanceEntry; onClose: () => void }> = ({ entry, onClose }) => {
  const contas = active('accounts').filter(a => a.ativo !== false && a.pix);
  const [contaId, setContaId] = useState(
    (entry.contaId && contas.some(c => c.id === entry.contaId) ? entry.contaId : undefined) || defaultProposalAccount()?.pix && defaultProposalAccount()?.id || contas[0]?.id || ''
  );
  const conta = contas.find(c => c.id === contaId);
  const st = getSettings();
  const client = entry.clientId ? host.findClient(entry.clientId) : undefined;
  const [qr, setQr] = useState('');

  let code = '';
  let erro = '';
  try {
    if (conta?.pix) {
      code = pixPayload({
        chave: conta.pix,
        nome: conta.favorecido?.split(/[-–(]/)[0] || st.empresa.razaoSocial || st.empresa.nome,
        cidade: st.empresa.cidade || 'Brasilia',
        valor: entry.valor,
        txid: (entry.documento || entry.parcela || entry.id).replace(/[^A-Za-z0-9]/g, '').slice(0, 25)
      });
    }
  } catch (e) { erro = (e as Error).message; }

  useEffect(() => {
    if (!code) { setQr(''); return; }
    QRCode.toDataURL(code, { margin: 1, width: 240 }).then(setQr).catch(() => setQr(''));
  }, [code]);

  const msgPadrao = st.cobranca?.mensagem
    || 'Olá! Segue a cobrança de {descricao}, no valor de {valor}, com vencimento em {vencimento}.\nPIX copia e cola:\n{pix}\nQualquer dúvida, estamos à disposição. {empresa}';
  const texto = msgPadrao
    .replace('{descricao}', entry.descricao)
    .replace('{valor}', money(entry.valor))
    .replace('{vencimento}', dateBr(entry.vencimento))
    .replace('{pix}', code || '(sem chave PIX)')
    .replace('{empresa}', st.empresa.nome || st.empresa.razaoSocial || '');
  const wa = whatsappLink(client?.telefone, texto);

  const copy = async (t: string, what: string) => {
    try { await navigator.clipboard.writeText(t); notify(`${what} copiado.`); } catch { notify('Não foi possível copiar: selecione e copie manualmente.', 'error'); }
  };

  return (
    <Modal title={`Cobrar — ${entry.descricao}`} onClose={onClose}
      footer={<><button type="button" className={btnSecondary} onClick={onClose}>Fechar</button>{wa && <a className={btnPrimary} href={wa} target="_blank" rel="noreferrer"><MessageCircle className="w-4 h-4" /> Enviar pelo WhatsApp</a>}</>}>
      <p className="text-xs text-slate-600 mb-3">{clientName(entry.clientId)} · <b>{money(entry.valor)}</b> · vence {dateBr(entry.vencimento)}</p>
      {contas.length === 0 ? (
        <p className="text-xs text-amber-700">Nenhuma conta tem chave PIX. Cadastre a chave em Parâmetros da Gestão → Contas.</p>
      ) : (
        <>
          <Field label="Conta que recebe">
            <select className={inputCls} value={contaId} onChange={e => setContaId(e.target.value)}>
              {contas.map(c => <option key={c.id} value={c.id}>{c.nome} — PIX {c.pix}</option>)}
            </select>
          </Field>
          {erro && <p className="text-xs text-red-600 mt-2">{erro}</p>}
          {code && (
            <div className="flex flex-col sm:flex-row gap-4 mt-3 items-start">
              {qr && <img src={qr} alt="QR Code PIX" className="w-48 h-48 border border-slate-200 rounded-xl" />}
              <div className="flex-1 min-w-0">
                <span className="block font-bold text-slate-700 mb-1 text-xs">PIX copia e cola</span>
                <textarea readOnly rows={5} className={`${inputCls} font-mono text-[10px] break-all`} value={code} onFocus={e => e.target.select()} />
                <button type="button" className={`${btnSecondary} mt-2`} onClick={() => copy(code, 'Código PIX')}><Copy className="w-4 h-4" /> Copiar código</button>
              </div>
            </div>
          )}
        </>
      )}
      <span className="block font-bold text-slate-700 mt-4 mb-1 text-xs">Mensagem</span>
      <textarea readOnly rows={5} className={inputCls} value={texto} />
      <div className="flex flex-wrap gap-2 mt-2">
        <button type="button" className={btnSecondary} onClick={() => copy(texto, 'Mensagem')}><Copy className="w-4 h-4" /> Copiar mensagem</button>
        {!wa && <span className="text-[11px] text-slate-400 self-center">Cliente sem telefone cadastrado: copie a mensagem e envie por outro canal.</span>}
      </div>
      <p className="text-[10px] text-slate-400 mt-3">QR Code estático com valor (padrão do Banco Central). Quando o pagamento cair, dê baixa aqui ou pela conciliação bancária.</p>
    </Modal>
  );
};
