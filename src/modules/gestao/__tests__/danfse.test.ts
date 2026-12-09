import { describe, expect, it } from 'vitest';
import { danfseData } from '../nfse/danfse';

const xml = `<?xml version="1.0" encoding="utf-8"?><NFSe versao="1.01" xmlns="http://www.sped.fazenda.gov.br/nfse"><infNFSe Id="NFS53001082211222333000181000000000000726120000000001">`
  + `<xLocEmi>Brasília</xLocEmi><xLocPrestacao>Brasília</xLocPrestacao><nNFSe>7</nNFSe><cLocIncid>5300108</cLocIncid><xLocIncid>Brasília</xLocIncid>`
  + `<xTribNac>Manutenção de equipamentos</xTribNac><ambGer>2</ambGer><cStat>100</cStat><dhProc>2026-12-04T15:18:13-03:00</dhProc>`
  + `<emit><CNPJ>11222333000181</CNPJ><xNome>EMPRESA TESTE LTDA</xNome><enderNac><xLgr>RUA A</xLgr><nro>10</nro><xBairro>CENTRO</xBairro><cMun>5300108</cMun><UF>DF</UF><CEP>70000000</CEP></enderNac><fone>6133334444</fone><email>a@b.com</email></emit>`
  + `<valores><vLiq>300.00</vLiq></valores><DPS versao="1.01"><infDPS Id="DPS1"><tpAmb>1</tpAmb><dhEmi>2026-12-04T15:18:12-03:00</dhEmi><serie>70000</serie><nDPS>49</nDPS><dCompet>2026-12-04</dCompet><tpEmit>1</tpEmit>`
  + `<prest><CNPJ>11222333000181</CNPJ><regTrib><opSimpNac>3</opSimpNac><regApTribSN>1</regApTribSN></regTrib></prest>`
  + `<toma><CPF>52998224725</CPF><xNome>FULANO</xNome><end><endNac><cMun>5300108</cMun><CEP>71225000</CEP></endNac><xLgr>RUA B</xLgr><nro>0</nro><xCpl>LOTE  14 A</xCpl><xBairro>GUARA</xBairro></end></toma>`
  + `<serv><locPrest><cLocPrestacao>5300108</cLocPrestacao></locPrest><cServ><cTribNac>140101</cTribNac><xDescServ>Serviço X</xDescServ><cNBS>120015000</cNBS></cServ><infoCompl><xInfComp>PIX</xInfComp></infoCompl></serv>`
  + `<valores><vServPrest><vServ>300.00</vServ></vServPrest><trib><tribMun><tribISSQN>1</tribISSQN><tpRetISSQN>1</tpRetISSQN></tribMun><tribFed><piscofins><CST>00</CST><tpRetPisCofins>0</tpRetPisCofins></piscofins></tribFed><totTrib><pTotTribSN>6.00</pTotTribSN></totTrib></trib></valores>`
  + `</infDPS></DPS></infNFSe></NFSe>`;

describe('DANFSe (leiaute do Emissor Nacional)', () => {
  it('formata os campos como o DANFSe oficial', () => {
    const d = danfseData(xml, 1);
    expect(d.chave).toBe('53001082211222333000181000000000000726120000000001');
    expect(d.emissaoNfse).toBe('04/12/2026 15:18:13');
    expect(d.competencia).toBe('04/12/2026');
    expect(d.municipioEmissor).toBe('Brasília - DF');
    expect(d.prest.ibgeCep).toBe('53.00108 / 70.000-000');
    expect(d.prest.fone).toBe('(61) 3333-4444');
    expect(d.prest.simples).toContain('ME/EPP');
    expect(d.toma?.doc).toBe('529.982.247-25');
    expect(d.toma?.endereco).toBe('RUA B, 0, LOTE 14 A, GUARA');
    expect(d.toma?.municipio).toBe('Brasília / DF');
    expect(d.serv.codigo).toBe('14.01.01 / -');
    expect(d.serv.nbs).toBe('1.2001.50.00');
    expect(d.iss).toMatchObject({ tipo: 'Operação Tributável', retencao: 'Não Retido', bc: '-' });
    expect(d.fed.descContrib).toBe('0 - PIS/COFINS/CSLL Não Retidos');
    expect(d.totais.servico.replace(/\s/g, ' ')).toBe('R$ 300,00');
    expect(d.totais.retencoes).toBe('-');
    expect(d.info[0]).toBe('Inf. Cont.: PIX');
    expect(d.situacao).toBe('NFS-e Gerada');
    expect(danfseData(xml, 1, true).situacao).toBe('NFS-e Cancelada');
  });
});
