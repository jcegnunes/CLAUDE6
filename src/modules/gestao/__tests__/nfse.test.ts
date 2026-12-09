import { describe, expect, it } from 'vitest';
import forge from 'node-forge';
import { mkdirSync, writeFileSync } from 'node:fs';
import {
  brasiliaDateTime, buildCancelXml, buildDpsXml, dpsId, isCnpj, isCpf, pedRegId, readNfse, validateDps, xmlEscape, type DpsInput
} from '../../../../supabase/functions/_shared/nfse/dps.ts';
import { canonicalSubset, gunzipB64, gzipB64, signXml } from '../../../../supabase/functions/_shared/nfse/xmldsig.ts';
import { openPfx } from '../../../../supabase/functions/_shared/nfse/pfx.ts';

const CNPJ = '11222333000181';

function testPfx(password: string): Uint8Array {
  const keys = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date('2026-01-01T00:00:00Z');
  cert.validity.notAfter = new Date('2027-01-01T00:00:00Z');
  const attrs = [{ name: 'commonName', value: `EMPRESA TESTE LTDA:${CNPJ}` }];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const p12 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], password, { algorithm: '3des' });
  const der = forge.asn1.toDer(p12).getBytes();
  return Uint8Array.from(der, c => c.charCodeAt(0));
}

const base = (over: Partial<DpsInput> = {}): DpsInput => ({
  layout: '20261124', tpAmb: 2, cLocEmi: '5300108', serie: '1', nDPS: 15, dhEmi: '2026-12-07T13:05:00Z', verAplic: 'JVM-Gestao-11.0',
  dCompet: '2026-12-07',
  prest: { doc: CNPJ, im: '0745960100', fone: '(61) 99999-0000', email: 'contato@empresa.com.br', opSimpNac: 3, regApTribSN: 1, regEspTrib: 0 },
  toma: { doc: '11.444.777/0001-61', nome: 'Cliente & Filhos <Ltda>', email: 'fin@cliente.com.br' },
  serv: { cLocPrestacao: '5300108', cTribNac: '070201', cNBS: '114052000', xDescServ: 'Inspeção de SPDA\nconforme NBR 5419', xInfComp: 'Pedido 123' },
  valores: { vServ: 1500, tribISSQN: 1, tpRetISSQN: 1, pTotTribSN: 6 },
  ...over
});

const IB = { cIndOp: '100301', cst: '000', cClassTrib: '000001' };
const VPC = { vServ: 1500, tribISSQN: 1 as const, tpRetISSQN: 1 as const, pTotTribSN: 6, pisCofins: { cst: '00', tpRet: 0 } };

describe('NFS-e Nacional: DPS', () => {
  it('monta o Id com município, tipo, inscrição, série e número', () => {
    const id = dpsId('5300108', CNPJ, '1', 15);
    expect(id).toBe(`DPS53001082${CNPJ}00001000000000000015`);
    expect(id).toMatch(/^DPS[0-9]{7}(1[0-9]{14}|2[0-9A-Z]{14})[0-9]{20}$/);
    expect(dpsId('5300108', '12345678909', '900', 1)).toBe('DPS530010810001234567890900900000000000000001');
  });

  it('horário de Brasília com fuso', () => {
    expect(brasiliaDateTime('2026-12-07T13:05:00Z')).toBe('2026-12-07T10:05:00-03:00');
    expect(brasiliaDateTime('2026-12-07T10:05:00-03:00')).toBe('2026-12-07T10:05:00-03:00');
  });

  it('layout de homologação tem finNFSe, indDest e cNBS antes da descrição', () => {
    const { xml } = buildDpsXml(base());
    expect(xml).toContain('<tpEmit>1</tpEmit><finNFSe>0</finNFSe><cLocEmi>5300108</cLocEmi>');
    expect(xml).toContain('</toma><indDest>0</indDest><serv>');
    expect(xml).toContain('<cTribNac>070201</cTribNac><cNBS>114052000</cNBS><xDescServ>');
    expect(xml).toContain('<xNome>Cliente &amp; Filhos &lt;Ltda&gt;</xNome>');
    expect(xml).toContain('<totTrib><pTotTribSN>6.00</pTotTribSN></totTrib>');
    expect(xml).not.toContain('<pAliq>');
    expect(xml).not.toMatch(/>\s+</);
  });

  it('layout de produção não tem finNFSe/indDest e põe a descrição antes do NBS', () => {
    const { xml } = buildDpsXml(base({ layout: '20260209', tpAmb: 1 }));
    expect(xml).not.toContain('finNFSe');
    expect(xml).not.toContain('indDest');
    expect(xml).toContain('<xDescServ>Inspeção de SPDA\nconforme NBR 5419</xDescServ><cNBS>');
  });

  it('ISS retido leva a alíquota', () => {
    const { xml } = buildDpsXml(base({ valores: { vServ: 1000, vDescIncond: 50, tribISSQN: 1, tpRetISSQN: 2, pAliq: 2.5, pTotTribSN: 6 } }));
    expect(xml).toContain('<vDescCondIncond><vDescIncond>50.00</vDescIncond></vDescCondIncond>');
    expect(xml).toContain('<tpRetISSQN>2</tpRetISSQN><pAliq>2.50</pAliq>');
  });

  it('valida os dados', () => {
    expect(validateDps(base())).toEqual([]);
    const errs = validateDps(base({ toma: { doc: '11444777000162', nome: '' }, valores: { vServ: 0, tribISSQN: 1, tpRetISSQN: 2 } }));
    expect(errs.join(' ')).toMatch(/dígito verificador/);
    expect(errs.join(' ')).toMatch(/nome do tomador/);
    expect(errs.join(' ')).toMatch(/maior que zero/);
    expect(errs.join(' ')).toMatch(/alíquota/);
    expect(isCnpj('11.444.777/0001-61')).toBe(true);
    expect(isCpf('123.456.789-09')).toBe(true);
    expect(isCpf('123.456.789-00')).toBe(false);
  });

  it('IBS/CBS e PIS/COFINS nos dois leiautes', () => {
    const ib = { cIndOp: '100301', cst: '000', cClassTrib: '000001' };
    const v = { vServ: 1500, tribISSQN: 1 as const, tpRetISSQN: 1 as const, pTotTribSN: 6, pisCofins: { cst: '00', tpRet: 0 } };
    const hom = buildDpsXml(base({ ibsCbs: ib, valores: v })).xml;
    expect(hom).toContain('</tribMun><tribFed><piscofins><CST>00</CST><tpRetPisCofins>0</tpRetPisCofins></piscofins></tribFed><totTrib>');
    expect(hom).toContain('</valores><IBSCBS><indFinal>0</indFinal><cIndOp>100301</cIndOp><valores><trib><CST>000</CST><cClassTrib>000001</cClassTrib></trib></valores></IBSCBS></infDPS>');
    const prod = buildDpsXml(base({ layout: '20260209', tpAmb: 1, ibsCbs: { ...ib, indFinal: 1 }, valores: v })).xml;
    expect(prod).toContain('<IBSCBS><finNFSe>0</finNFSe><indFinal>1</indFinal><cIndOp>100301</cIndOp><indDest>0</indDest><valores><trib><gIBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib></gIBSCBS></trib></valores></IBSCBS>');
  });

  it('regime do IBS/CBS no Simples (NT 009) só vai no XML quando ligado', () => {
    const prest = { ...base().prest, regApIBSCBSSN: 2 as const };
    expect(buildDpsXml(base({ prest })).xml).not.toContain('regApIBSCBSSN');
    expect(buildDpsXml(base({ prest, camposSnNt009: true })).xml).toContain('<regApTribSN>1</regApTribSN><regApIBSCBSSN>2</regApIBSCBSSN><regEspTrib>0</regEspTrib>');
    expect(buildDpsXml(base({ prest: { ...prest, opSimpNac: 1 }, camposSnNt009: true })).xml).not.toContain('regApIBSCBSSN');
  });

  it('IBS/CBS: obrigatório a partir de 2027 e com códigos válidos', () => {
    expect(validateDps(base({ dCompet: '2027-01-04' })).join(' ')).toMatch(/2027 a NFS-e exige IBS\/CBS/);
    expect(validateDps(base({ dCompet: '2027-01-04', ibsCbs: { cIndOp: '100301', cst: '000', cClassTrib: '000001' } }))).toEqual([]);
    expect(validateDps(base({ ibsCbs: { cIndOp: '1003', cst: '0', cClassTrib: 'x' } })).length).toBe(3);
  });

  it('escapa como a forma canônica', () => {
    expect(xmlEscape('a & b > c < d "e"')).toBe('a &amp; b &gt; c &lt; d "e"');
  });

  it('cancelamento: Id PRE + chave + evento + nº do pedido', () => {
    const ch = '53001082211222333000181000000000000126120000000157';
    expect(pedRegId(ch)).toBe(`PRE${ch}101101`);
    expect(pedRegId(ch)).toMatch(/^PRE[0-9]{8}(1[0-9]{14}|2[0-9A-Z]{14})[0-9]{33}$/);
    const { xml } = buildCancelXml({ tpAmb: 2, verAplic: 'x', dhEvento: '2026-12-07T13:00:00Z', autorDoc: CNPJ, chNFSe: ch, cMotivo: 1, xMotivo: 'Erro no valor do serviço' });
    expect(xml).toContain(`<CNPJAutor>${CNPJ}</CNPJAutor><chNFSe>${ch}</chNFSe><e101101><xDesc>Cancelamento de NFS-e</xDesc><cMotivo>1</cMotivo>`);
  });

  it('lê os dados da NFS-e autorizada', () => {
    const xml = '<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.01"><infNFSe Id="NFS53001082211222333000181000000000000126120000000157"><nNFSe>12</nNFSe><dhProc>2026-12-07T10:05:03-03:00</dhProc><valores><vLiq>1500.00</vLiq></valores></infNFSe></NFSe>';
    expect(readNfse(xml)).toEqual({ chave: '53001082211222333000181000000000000126120000000157', numero: '12', dataEmissao: '2026-12-07', codigoVerificacao: '', vLiq: 1500 });
  });
});

describe('NFS-e Nacional: certificado e assinatura', () => {
  const pfx = testPfx('senha-teste');

  it('abre o .pfx e acha o CNPJ do titular', () => {
    const m = openPfx(forge, pfx, 'senha-teste');
    expect(m.holderDoc).toBe(CNPJ);
    expect(m.holderName).toBe('EMPRESA TESTE LTDA');
    expect(m.keyPem).toContain('BEGIN PRIVATE KEY');
    expect(() => openPfx(forge, pfx, 'errada')).toThrow(/senha/);
  });

  it('assina a DPS (Signature no fim, digest do infDPS com namespace herdado)', async () => {
    const m = openPfx(forge, pfx, 'senha-teste');
    const { xml, id } = buildDpsXml(base());
    expect(canonicalSubset(xml, id).c14n.startsWith(`<infDPS xmlns="http://www.sped.fazenda.gov.br/nfse" Id="${id}">`)).toBe(true);
    for (const alg of ['sha1', 'sha256'] as const) {
      const signed = await signXml(xml, id, { pkcs8: m.pkcs8, certB64: m.certB64, alg });
      expect(signed).toMatch(/<\/infDPS><Signature xmlns="http:\/\/www\.w3\.org\/2000\/09\/xmldsig#"><SignedInfo>/);
      expect(signed.endsWith('</Signature></DPS>')).toBe(true);
      // Para conferir com Java (XSD + assinatura): NFSE_DUMP=<pasta> npx vitest run nfse
      const dump = process.env.NFSE_DUMP;
      if (dump) {
        mkdirSync(dump, { recursive: true });
        writeFileSync(`${dump}/dps-hom-${alg}.xml`, signed);
        const homIb = buildDpsXml(base({ ibsCbs: IB, valores: VPC }));
        writeFileSync(`${dump}/dps-homib-${alg}.xml`, await signXml(homIb.xml, homIb.id, { pkcs8: m.pkcs8, certB64: m.certB64, alg }));
        const prod = buildDpsXml(base({ layout: '20260209', tpAmb: 1, ibsCbs: IB, valores: VPC }));
        writeFileSync(`${dump}/dps-prod-${alg}.xml`, await signXml(prod.xml, prod.id, { pkcs8: m.pkcs8, certB64: m.certB64, alg }));
        const c = buildCancelXml({ tpAmb: 2, verAplic: 'JVM', dhEvento: '2026-12-07T13:00:00Z', autorDoc: CNPJ, chNFSe: '53001082211222333000181000000000000126120000000157', cMotivo: 1, xMotivo: 'Erro no valor do serviço' });
        writeFileSync(`${dump}/cancel-${alg}.xml`, await signXml(c.xml, c.id, { pkcs8: m.pkcs8, certB64: m.certB64, alg }));
      }
    }
  });

  it('gzip + base64 ida e volta', async () => {
    const b64 = await gzipB64('<DPS>ção</DPS>');
    expect(await gunzipB64(b64)).toBe('<DPS>ção</DPS>');
  });
});

describe('NFS-e Nacional: chave alfanumérica (NT 009)', () => {
  it('lê a chave com letras do XML autorizado', () => {
    const ch = '530010822298945000001040000000000001261200001DT3L5';
    const xml = `<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.02"><infNFSe Id="NFS${ch}"><nNFSe>1</nNFSe></infNFSe></NFSe>`;
    expect(readNfse(xml).chave).toBe(ch);
  });
});
