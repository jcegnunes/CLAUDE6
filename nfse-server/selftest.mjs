// Teste local: transporte com certificado (de teste) até a Sefin e resposta do handler sem variáveis.
import forge from 'node-forge';
const mod = await import('./api/nfse.mjs');
const keys = forge.pki.rsa.generateKeyPair(2048);
const cert = forge.pki.createCertificate();
cert.publicKey = keys.publicKey; cert.serialNumber = '01';
cert.validity.notBefore = new Date(Date.now() - 86400000); cert.validity.notAfter = new Date(Date.now() + 86400000);
cert.setSubject([{ name: 'commonName', value: 'TESTE' }]); cert.setIssuer([{ name: 'commonName', value: 'TESTE' }]);
cert.sign(keys.privateKey, forge.md.sha256.create());
const r = await mod.nodeTransport({ url: 'https://sefin.producaorestrita.nfse.gov.br/SefinNacional/dps/DPS0', method: 'GET', headers: { Accept: 'application/json' },
  certPem: forge.pki.certificateToPem(cert), keyPem: forge.pki.privateKeyToPem(keys.privateKey) }).catch(e => ({ erro: e.message }));
console.log('Sefin com certificado de teste:', r.status ?? r.erro, (String(r.text || '').match(/<h[23]>[^<]*<\/h[23]>/g) || []).join(' '));
const g = await mod.GET(); console.log('GET:', await g.text());
const p = await mod.POST(new Request('http://x/api/nfse', { method: 'POST', body: '{"action":"testar"}' })); console.log('POST sem variáveis:', await p.text());
