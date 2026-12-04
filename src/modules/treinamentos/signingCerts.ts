/**
 * Certificados digitais A1 dos instrutores e do Responsável Técnico.
 * Arquivo e senha ficam criptografados no banco (supabase/modules/treinamentos.sql)
 * e só são buscados na hora de assinar (exige internet). Neste aparelho fica
 * apenas a lista (titular e validade) e, durante a sessão, o material em memória.
 */
import { SupabaseService } from '../../services/supabaseService';
import { currentCompanyId, currentUser, getInstructors } from './repository';
import { base64ToBytes, bytesToBase64, inspectCertificatePem, inspectP12, isCertExpired, type CertDetails, type PdfSigner, type SigningCertInfo } from './digitalSignature';
import { pickCertificate, signHashInCloud, type CloudAuthorization } from './cloudSigning';
import type { TrainingCertificate } from './types';

export type SigningOwnerType = 'instructor' | 'rt';

export interface SigningCertSummary {
  ownerType: SigningOwnerType;
  ownerId: string;
  holderName: string;
  holderDoc: string;
  issuer: string;
  serial: string;
  validFrom: string;
  validTo: string;
  updatedAt?: string;
  lastUsedAt?: string;
  /** Dados do certificado ligados à assinatura (lidos no cadastro) */
  details?: CertDetails | null;
  /** "a1" (arquivo .pfx) ou "cloud" (certificado em nuvem, no PSC) */
  kind?: 'a1' | 'cloud';
  /** Certificado em nuvem: PSC (birdid, vidaas...) e fim da sessão de assinatura autorizada */
  provider?: string;
  tokenExpiresAt?: string;
}

type SigningMaterial =
  | { kind: 'a1'; p12: Uint8Array; password: string; holderName: string; validTo: string }
  | { kind: 'cloud'; provider: string; alias: string; certPem: string; token: string; tokenExpiresAt: string; holderName: string; validTo: string };

const LIST_KEY = 'jvm_training_signing_list';
const listeners = new Set<() => void>();
const material = new Map<string, SigningMaterial | null>();

const keyOf = (type: SigningOwnerType, id: string) => `${type}:${type === 'rt' ? 'rt' : id}`;

function readCache(): SigningCertSummary[] {
  try {
    const all = JSON.parse(localStorage.getItem(LIST_KEY) || '{}');
    return Array.isArray(all[currentCompanyId()]) ? all[currentCompanyId()] : [];
  } catch {
    return [];
  }
}

function writeCache(list: SigningCertSummary[]) {
  try {
    const all = JSON.parse(localStorage.getItem(LIST_KEY) || '{}');
    all[currentCompanyId()] = list;
    localStorage.setItem(LIST_KEY, JSON.stringify(all));
  } catch { /* só nesta sessão */ }
  listeners.forEach(l => l());
}

export function subscribeSigningCerts(l: () => void): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

export function getCachedSigningCerts(): SigningCertSummary[] {
  return readCache();
}

export function findSigningCert(type: SigningOwnerType, id: string): SigningCertSummary | undefined {
  return readCache().find(c => keyOf(c.ownerType, c.ownerId) === keyOf(type, id));
}

/** Administrador ou Responsável Técnico cadastram/trocam/removem. */
export function canManageSigningCerts(): boolean {
  const u = currentUser();
  return !!u && (u.role === 'admin' || u.role === 'responsavel_tecnico' || !!u.isMasterAdmin);
}

const online = () => typeof navigator === 'undefined' || navigator.onLine !== false;

function rpcError(error: { message?: string } | null): Error {
  const msg = error?.message || 'Falha no servidor';
  if (/function .*jvm_training_.*signing|does not exist|schema cache/i.test(msg)) {
    return new Error('O banco ainda não tem o recurso de certificado digital: execute de novo supabase/modules/treinamentos.sql no Supabase.');
  }
  return new Error(msg);
}

/** Atualiza a lista a partir do servidor (sem internet: usa a última lista). */
export async function loadSigningCerts(): Promise<SigningCertSummary[]> {
  if (!online()) return readCache();
  try {
    const { data, error } = await SupabaseService.getClient().rpc('jvm_training_signing_certs');
    if (error) return readCache();
    const list = (typeof data === 'string' ? JSON.parse(data) : data) as SigningCertSummary[] || [];
    writeCache(list);
    return list;
  } catch {
    return readCache();
  }
}

/** Confere o arquivo com a senha e grava no servidor (criptografado). */
export async function saveSigningCert(type: SigningOwnerType, ownerId: string, file: File, password: string): Promise<SigningCertSummary> {
  if (!online()) throw new Error('Cadastrar certificado digital exige internet.');
  if (!/\.(pfx|p12)$/i.test(file.name)) throw new Error('Escolha o arquivo do certificado A1 (.pfx ou .p12).');
  if (file.size > 100_000) throw new Error('Arquivo grande demais para um certificado A1.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const info = inspectP12(bytes, password);
  if (isCertExpired(info)) throw new Error(`Este certificado venceu em ${new Date(info.validTo).toLocaleDateString('pt-BR')}.`);
  const { error } = await SupabaseService.getClient().rpc('jvm_training_save_signing_cert', {
    p_owner_type: type,
    p_owner_id: type === 'rt' ? 'rt' : ownerId,
    p_pfx_base64: bytesToBase64(bytes),
    p_password: password,
    p_holder_name: info.holderName,
    p_holder_doc: info.holderDoc,
    p_issuer: info.issuer,
    p_serial: info.serial,
    p_valid_from: info.validFrom,
    p_valid_to: info.validTo,
    p_details: info.details
  });
  if (error) throw rpcError(error);
  material.delete(keyOf(type, ownerId));
  await loadSigningCerts();
  return { ownerType: type, ownerId: type === 'rt' ? 'rt' : ownerId, ...info };
}

/** Sessão de assinatura do certificado em nuvem vencida (ou sem data)? */
export function isCloudSessionExpired(c: Pick<SigningCertSummary, 'tokenExpiresAt'>, now = Date.now()): boolean {
  return !c.tokenExpiresAt || new Date(c.tokenExpiresAt).getTime() <= now;
}

/**
 * Grava o certificado em nuvem autorizado pelo titular no PSC (certificado
 * público + token da sessão de assinatura, criptografado no servidor).
 */
export async function saveCloudSigningCert(type: SigningOwnerType, ownerId: string, provider: string, cpf: string, auth: CloudAuthorization): Promise<SigningCertSummary> {
  if (!online()) throw new Error('Cadastrar certificado digital exige internet.');
  const chosen = pickCertificate(auth.certificates, cpf, inspectCertificatePem);
  if (!chosen) throw new Error('Nenhum certificado encontrado nesta conta do provedor.');
  const info: SigningCertInfo = inspectCertificatePem(chosen.certificate);
  if (isCertExpired(info)) throw new Error(`Este certificado venceu em ${new Date(info.validTo).toLocaleDateString('pt-BR')}.`);
  const { error } = await SupabaseService.getClient().rpc('jvm_training_save_cloud_cert', {
    p_owner_type: type,
    p_owner_id: type === 'rt' ? 'rt' : ownerId,
    p_provider: provider,
    p_alias: chosen.alias,
    p_cert_pem: chosen.certificate,
    p_token: auth.token,
    p_token_expires_at: auth.expiresAt,
    p_holder_name: info.holderName,
    p_holder_doc: info.holderDoc,
    p_issuer: info.issuer,
    p_serial: info.serial,
    p_valid_from: info.validFrom,
    p_valid_to: info.validTo,
    p_details: info.details
  });
  if (error) throw rpcError(error);
  material.delete(keyOf(type, ownerId));
  await loadSigningCerts();
  return { ownerType: type, ownerId: type === 'rt' ? 'rt' : ownerId, ...info, kind: 'cloud', provider, tokenExpiresAt: auth.expiresAt };
}

export async function deleteSigningCert(type: SigningOwnerType, ownerId: string): Promise<void> {
  if (!online()) throw new Error('Remover certificado digital exige internet.');
  const { error } = await SupabaseService.getClient().rpc('jvm_training_delete_signing_cert', { p_owner_type: type, p_owner_id: ownerId });
  if (error) throw rpcError(error);
  material.delete(keyOf(type, ownerId));
  await loadSigningCerts();
}

async function getMaterial(type: SigningOwnerType, ownerId: string) {
  const key = keyOf(type, ownerId);
  if (material.has(key)) return material.get(key)!;
  const { data, error } = await SupabaseService.getClient().rpc('jvm_training_signing_material', { p_owner_type: type, p_owner_id: ownerId });
  if (error) throw rpcError(error);
  const m: any = typeof data === 'string' ? JSON.parse(data) : data;
  let value: SigningMaterial | null = null;
  if (m && m.kind === 'cloud' && m.token && m.certPem) {
    value = { kind: 'cloud', provider: m.provider || '', alias: m.alias || '', certPem: m.certPem, token: m.token, tokenExpiresAt: m.tokenExpiresAt || '', holderName: m.holderName || '', validTo: m.validTo || '' };
  } else if (m && m.pfx) {
    value = { kind: 'a1', p12: base64ToBytes(m.pfx), password: m.password, holderName: m.holderName || '', validTo: m.validTo || '' };
  }
  material.set(key, value);
  return value;
}

/** Bloco de assinatura montado com os dados lidos no cadastro do certificado */
export interface SignatureStamp {
  /** Nome comum completo do certificado (carimbo) */
  cn: string;
  /** ND do titular (carimbo) */
  dn: string;
  reason: string;
  /** Pessoa que assina (e-CPF: titular; e-CNPJ: responsável pelo certificado) */
  person: string;
  /** Documento do certificado para a linha abaixo do nome */
  docLine: string;
}

const maskCpf = (cpf: string) => {
  const d = cpf.replace(/\D/g, '');
  return d.length === 11 ? `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**` : cpf;
};

/** Monta o bloco de assinatura a partir dos dados gravados no cadastro do certificado. */
export function stampFromDetails(d: CertDetails, reason: string, fallbackName: string): SignatureStamp {
  const holder = (d.commonName.split(':')[0] || d.commonName || fallbackName).trim();
  const isCompany = d.kind === 'e-CNPJ';
  return {
    cn: d.commonName || fallbackName,
    dn: d.subjectDn,
    reason,
    // e-CNPJ: quem assina é a pessoa cadastrada (instrutor/RT), não o responsável legal da empresa
    person: (isCompany ? fallbackName : holder) || fallbackName,
    docLine: isCompany
      ? [`e-CNPJ ${holder}`, d.cnpj ? `CNPJ ${d.cnpj}` : ''].filter(Boolean).join(' · ')
      : (d.cpf ? `e-CPF · CPF ${maskCpf(d.cpf)}` : 'Certificado ICP-Brasil')
  };
}

export interface SignaturePlan {
  signers: PdfSigner[];
  /** Nomes impressos com "Assinado digitalmente" */
  names: string[];
  /**
   * Carimbo visível acima do nome de cada assinante (dados lidos do certificado),
   * por papel: "rt" ou "ins:<id do instrutor>" (nunca pelo nome: o participante
   * pode ter o mesmo nome de um instrutor).
   */
  stamps: Record<string, SignatureStamp>;
  /** Avisos (certificado vencido, sem internet...) */
  warnings: string[];
}

/** Um assinante desejado para um PDF (RT, instrutor ou outro papel reusável). */
export interface WantedSigner {
  type: SigningOwnerType;
  id: string;
  /** Nome exibido nos avisos e como fallback do carimbo. */
  label: string;
  /** Motivo gravado na assinatura PAdES. */
  reason: string;
  /** Chave do carimbo em `plan.stamps` ("rt" ou "ins:<id>"). */
  stampKey: string;
  /** Rótulo mostrado ao titular no app do provedor (certificado em nuvem). */
  signLabel?: string;
}

/**
 * Monta o plano de assinatura (signers + carimbos + avisos) para a lista de
 * papéis desejados que tenham certificado digital cadastrado e válido.
 * Base comum do Treinamentos (planSignatures) e dos laudos de SPDA/EPI (planRtSignature).
 */
export async function planOwnerSignatures(wanted: WantedSigner[]): Promise<SignaturePlan> {
  const plan: SignaturePlan = { signers: [], names: [], stamps: {}, warnings: [] };
  if (!wanted.length) return plan;
  if (!online()) {
    plan.warnings.push('Sem internet: o PDF sai sem assinatura digital.');
    return plan;
  }
  for (const w of wanted) {
    const m = await getMaterial(w.type, w.id);
    if (!m) continue;
    if (m.validTo && new Date(m.validTo).getTime() < Date.now()) {
      plan.warnings.push(`Certificado digital de ${w.label} vencido: não assinado.`);
      continue;
    }
    if (m.kind === 'cloud' && isCloudSessionExpired(m)) {
      plan.warnings.push(`Autorização do certificado em nuvem de ${w.label} venceu${m.tokenExpiresAt ? ` em ${new Date(m.tokenExpiresAt).toLocaleString('pt-BR')}` : ''}: renove o certificado. Não assinado.`);
      continue;
    }
    const reason = w.reason;
    // dados lidos no cadastro do certificado; cadastros antigos: lê do arquivo agora
    let details = findSigningCert(w.type, w.id)?.details || null;
    if (!details) {
      try { details = m.kind === 'cloud' ? inspectCertificatePem(m.certPem).details : inspectP12(m.p12, m.password).details; } catch { details = null; }
    }
    const stamp = details
      ? stampFromDetails(details, reason, w.label)
      : { cn: m.holderName || w.label, dn: '', reason, person: w.label, docLine: '' };
    if (m.kind === 'cloud') {
      const { provider, token, alias, certPem } = m;
      const label = (w.signLabel || reason).trim();
      plan.signers.push({
        p12: new Uint8Array(), password: '', name: stamp.cn, reason,
        remote: { certPem, signHash: digest => signHashInCloud(provider, token, alias, digest, label) }
      });
    } else {
      plan.signers.push({ p12: m.p12, password: m.password, name: stamp.cn, reason });
    }
    plan.names.push(w.label);
    plan.stamps[w.stampKey] = stamp;
  }
  return plan;
}

/** Quem assina este certificado: Responsável Técnico e instrutores com certificado digital. */
export async function planSignatures(
  cert: TrainingCertificate,
  options: { includeTechnicalResponsible?: boolean; maxInstructors?: number } = {}
): Promise<SignaturePlan> {
  const wanted: WantedSigner[] = [];
  const signLabel = `Certificado de treinamento ${cert.certificateNumber || ''}`.trim();
  const includeRt = options.includeTechnicalResponsible !== false;
  if (includeRt && cert.technicalResponsibleName && findSigningCert('rt', 'rt')) {
    wanted.push({ type: 'rt', id: 'rt', label: cert.technicalResponsibleName, reason: 'Responsável Técnico – certificado de treinamento', stampKey: 'rt', signLabel });
  }
  const instructors = getInstructors();
  cert.instructorIds.slice(0, options.maxInstructors ?? cert.instructorIds.length).forEach((id, i) => {
    if (findSigningCert('instructor', id)) {
      wanted.push({ type: 'instructor', id, label: cert.instructorNames[i] || instructors.find(x => x.id === id)?.name || 'Instrutor', reason: 'Instrutor – certificado de treinamento', stampKey: `ins:${id}`, signLabel });
    }
  });
  return planOwnerSignatures(wanted);
}

/**
 * Plano de assinatura do Responsável Técnico para laudos/relatórios (SPDA e EPI).
 * Usa o mesmo certificado 'rt' company-wide do Treinamentos. Sem cert cadastrado,
 * devolve um plano vazio (o PDF sai só com a assinatura em imagem).
 */
export async function planRtSignature(reason: string, signLabel = reason): Promise<SignaturePlan> {
  const cert = findSigningCert('rt', 'rt');
  if (!cert) return { signers: [], names: [], stamps: {}, warnings: [] };
  return planOwnerSignatures([{ type: 'rt', id: 'rt', label: cert.holderName || 'Responsável Técnico', reason, stampKey: 'rt', signLabel }]);
}

/** Algum certificado digital cadastrado para a empresa? */
export function hasAnySigningCert(): boolean {
  return readCache().length > 0;
}
