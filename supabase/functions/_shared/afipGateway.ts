/**
 * Adapter ARCA: WSAA/WSFE directo por tenant (cert+key).
 * Sin certificado → mock local (solo demos UI).
 */

import { buildAfipQrUrl } from "./arca/qr.ts";
import { isTaValid, loginCms, type TaCredentials } from "./arca/wsaa.ts";
import { feCaeSolicitar, feCompUltimoAutorizado } from "./arca/wsfe.ts";

export type AfipEnvironment = "dev" | "prod";

export type CreateVoucherInput = {
  taxId: string;
  environment: AfipEnvironment;
  puntoVenta: number;
  voucherType: number;
  concept: number;
  docType: number;
  docNumber: string;
  net: number;
  iva: number;
  total: number;
  ivaDetails: Array<{ Id: number; BaseImp: number; Importe: number }>;
  /** Condición IVA del receptor (ARCA). CF=5, Monotributo=6, RI=1, etc. */
  condicionIvaReceptorId?: number;
  related?: { tipo: number; ptoVta: number; nro: number } | null;
  certPem?: string | null;
  keyPem?: string | null;
  /** Cached WSAA ticket */
  cachedTa?: { token: string; sign: string; expiresAt: string } | null;
  /** Persist refreshed TA */
  onTaRefresh?: (ta: TaCredentials) => Promise<void>;
};

export type CreateVoucherResult = {
  cae: string;
  caeDue: string;
  voucherNumber: number;
  raw: unknown;
  pdfBase64?: string | null;
  qrData?: string | null;
  mock?: boolean;
  mode?: "direct" | "mock";
};

function receptorIvaFromDoc(docType: number, fallback?: number) {
  if (fallback) return fallback;
  if (docType === 99) return 5;
  return 5;
}

async function resolveTa(input: CreateVoucherInput): Promise<TaCredentials> {
  if (
    input.cachedTa?.token &&
    input.cachedTa?.sign &&
    isTaValid(input.cachedTa.expiresAt)
  ) {
    return {
      token: input.cachedTa.token,
      sign: input.cachedTa.sign,
      expiresAt: new Date(input.cachedTa.expiresAt),
    };
  }

  const ta = await loginCms({
    environment: input.environment === "prod" ? "prod" : "dev",
    certPem: input.certPem!,
    keyPem: input.keyPem!,
    service: "wsfe",
  });
  if (input.onTaRefresh) {
    await input.onTaRefresh(ta);
  }
  return ta;
}

async function createVoucherDirect(input: CreateVoucherInput): Promise<CreateVoucherResult> {
  const taxId = input.taxId.replace(/\D/g, "");
  const env = input.environment === "prod" ? "prod" : "dev";
  const ta = await resolveTa(input);
  const auth = { token: ta.token, sign: ta.sign, cuit: taxId };

  let last = 0;
  try {
    last = await feCompUltimoAutorizado(env, auth, input.puntoVenta, input.voucherType);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/wsaa|token|sign|auth|cms/i.test(msg)) throw err;
    last = 0;
  }
  const nextNumber = last + 1;

  const today = new Date();
  const cbteFch = Number(
    `${today.getFullYear()}${String(today.getMonth() + 1).padStart(2, "0")}${String(today.getDate()).padStart(2, "0")}`,
  );
  const docNro = input.docType === 99 ? 0 : Number(String(input.docNumber).replace(/\D/g, "") || "0");

  const result = await feCaeSolicitar(env, auth, input.puntoVenta, input.voucherType, {
    concept: input.concept,
    docType: input.docType,
    docNumber: docNro,
    cbteDesde: nextNumber,
    cbteHasta: nextNumber,
    cbteFch,
    impTotal: input.total,
    impNeto: input.net,
    impIva: input.iva,
    condicionIvaReceptorId: receptorIvaFromDoc(input.docType, input.condicionIvaReceptorId),
    ivaDetails: input.iva > 0 ? input.ivaDetails : undefined,
    related: input.related,
  });

  const issuedAt = new Date().toISOString();
  const qrData = buildAfipQrUrl({
    issuedAt,
    cuit: taxId,
    puntoVenta: input.puntoVenta,
    voucherType: input.voucherType,
    number: result.voucherNumber,
    total: input.total,
    docType: input.docType,
    docNumber: input.docNumber,
    cae: result.cae,
  });

  return {
    cae: result.cae,
    caeDue: result.caeDue,
    voucherNumber: result.voucherNumber,
    raw: {
      mode: "direct",
      resultado: result.resultado,
      xml: result.rawXml.slice(0, 8000),
    },
    pdfBase64: null,
    qrData,
    mock: false,
    mode: "direct",
  };
}

export function createAfipGateway() {
  async function createVoucher(input: CreateVoucherInput): Promise<CreateVoucherResult> {
    const hasCert = Boolean(input.certPem?.trim() && input.keyPem?.trim());

    if (hasCert) {
      return createVoucherDirect(input);
    }

    const n = Math.floor(1000 + Math.random() * 9000);
    return {
      cae: String(71000000000000 + n),
      caeDue: new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10),
      voucherNumber: n,
      raw: { mock: true, reason: "missing_arca_certificate" },
      pdfBase64: null,
      qrData: null,
      mock: true,
      mode: "mock",
    };
  }

  return { createVoucher };
}
