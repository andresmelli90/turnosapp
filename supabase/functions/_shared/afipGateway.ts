/**
 * Adapter AFIP: hoy habla con Afip SDK.
 * Mañana puede reemplazarse por WSAA/WSFE directo sin tocar el producto.
 */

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
  useSdkSandbox?: boolean;
};

export type CreateVoucherResult = {
  cae: string;
  caeDue: string;
  voucherNumber: number;
  raw: unknown;
  pdfBase64?: string | null;
  qrData?: string | null;
  mock?: boolean;
};

const SANDBOX_CUIT = "20409378472";

function receptorIvaFromDoc(docType: number, fallback?: number) {
  if (fallback) return fallback;
  // 99 Consumidor Final → 5
  if (docType === 99) return 5;
  return 5;
}

function pickDetResponse(emitJson: Record<string, unknown>) {
  const root = emitJson as Record<string, any>;
  const candidates = [
    root?.data?.FECAESolicitarResult?.FeDetResp?.FECAEDetResponse,
    root?.FECAESolicitarResult?.FeDetResp?.FECAEDetResponse,
    root?.data?.FeDetResp?.FECAEDetResponse,
    root?.data?.FeDetResp?.[0],
    root?.FeDetResp?.[0],
    root?.result?.FeDetResp?.[0],
    root?.data?.FeCAESolicitarResult?.FeDetResp?.FECAEDetResponse,
  ];
  for (const c of candidates) {
    if (c == null) continue;
    return Array.isArray(c) ? c[0] : c;
  }
  return null;
}

export function createAfipGateway() {
  const token = Deno.env.get("AFIP_SDK_ACCESS_TOKEN") ?? "";
  const base = (Deno.env.get("AFIP_SDK_BASE_URL") ?? "https://app.afipsdk.com/api").replace(/\/$/, "");

  async function createVoucher(input: CreateVoucherInput): Promise<CreateVoucherResult> {
    const taxId = input.useSdkSandbox !== false && input.environment === "dev"
      ? SANDBOX_CUIT
      : input.taxId.replace(/\D/g, "");

    // Sin token: modo mock para desarrollo local / demos
    if (!token) {
      const n = Math.floor(1000 + Math.random() * 9000);
      return {
        cae: String(71000000000000 + n),
        caeDue: new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10),
        voucherNumber: n,
        raw: { mock: true, reason: "missing_AFIP_SDK_ACCESS_TOKEN" },
        pdfBase64: null,
        qrData: null,
        mock: true,
      };
    }

    const today = new Date();
    const cbteFch = Number(
      `${today.getFullYear()}${String(today.getMonth() + 1).padStart(2, "0")}${String(today.getDate()).padStart(2, "0")}`,
    );

    // 1) Auth TA
    const authBody: Record<string, unknown> = {
      environment: input.environment === "prod" ? "prod" : "dev",
      tax_id: taxId,
      wsid: "wsfe",
    };
    if (input.useSdkSandbox === false && input.certPem && input.keyPem) {
      authBody.cert = input.certPem;
      authBody.key = input.keyPem;
    }

    const authRes = await fetch(`${base}/v1/afip/auth`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(authBody),
    });
    if (!authRes.ok) {
      const errText = await authRes.text();
      throw new Error(`afip_auth_failed: ${authRes.status} ${errText}`);
    }
    const auth = await authRes.json();

    // 2) Last voucher number
    const lastRes = await fetch(`${base}/v1/afip/requests`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        environment: input.environment === "prod" ? "prod" : "dev",
        method: "FECompUltimoAutorizado",
        params: {
          Auth: { Token: auth.token, Sign: auth.sign, Cuit: taxId },
          PtoVta: input.puntoVenta,
          CbteTipo: input.voucherType,
        },
        wsid: "wsfe",
      }),
    });

    let nextNumber = 1;
    if (lastRes.ok) {
      const lastJson = await lastRes.json() as Record<string, any>;
      const last =
        lastJson?.data?.FECompUltimoAutorizadoResult?.CbteNro ??
        lastJson?.FECompUltimoAutorizadoResult?.CbteNro ??
        lastJson?.data?.CbteNro ??
        lastJson?.CbteNro ??
        lastJson?.result?.CbteNro ??
        0;
      nextNumber = Number(last || 0) + 1;
    }

    const docNro = input.docType === 99 ? 0 : Number(String(input.docNumber).replace(/\D/g, "") || "0");

    const feDetReq: Record<string, unknown> = {
      Concepto: input.concept,
      DocTipo: input.docType,
      DocNro: docNro,
      CbteDesde: nextNumber,
      CbteHasta: nextNumber,
      CbteFch: cbteFch,
      ImpTotal: input.total,
      ImpTotConc: 0,
      ImpNeto: input.net,
      ImpOpEx: 0,
      ImpIVA: input.iva,
      ImpTrib: 0,
      MonId: "PES",
      MonCotiz: 1,
      CondicionIVAReceptorId: receptorIvaFromDoc(input.docType, input.condicionIvaReceptorId),
    };

    if (input.iva > 0 && input.ivaDetails.length) {
      feDetReq.Iva = { AlicIva: input.ivaDetails };
    }

    if (input.related) {
      feDetReq.CbtesAsoc = {
        CbteAsoc: [
          {
            Tipo: input.related.tipo,
            PtoVta: input.related.ptoVta,
            Nro: input.related.nro,
          },
        ],
      };
    }

    const emitRes = await fetch(`${base}/v1/afip/requests`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        environment: input.environment === "prod" ? "prod" : "dev",
        method: "FECAESolicitar",
        wsid: "wsfe",
        params: {
          Auth: { Token: auth.token, Sign: auth.sign, Cuit: taxId },
          FeCAEReq: {
            FeCabReq: {
              CantReg: 1,
              PtoVta: input.puntoVenta,
              CbteTipo: input.voucherType,
            },
            // Formato SOAP/JSON de Afip SDK (no array plano)
            FeDetReq: { FECAEDetRequest: feDetReq },
          },
        },
      }),
    });

    const emitJson = await emitRes.json() as Record<string, unknown>;
    if (!emitRes.ok) {
      throw new Error(`afip_emit_failed: ${emitRes.status} ${JSON.stringify(emitJson)}`);
    }

    const detObj = pickDetResponse(emitJson);
    const cae = String(detObj?.CAE ?? detObj?.Cae ?? "");
    const caeDue = String(detObj?.CAEFchVto ?? detObj?.CaeFchVto ?? "");
    const result = String(detObj?.Resultado ?? "");

    if (!cae || result === "R") {
      throw new Error(`afip_rejected: ${JSON.stringify(detObj ?? emitJson)}`);
    }

    let caeDueIso = caeDue;
    if (/^\d{8}$/.test(caeDue)) {
      caeDueIso = `${caeDue.slice(0, 4)}-${caeDue.slice(4, 6)}-${caeDue.slice(6, 8)}`;
    }

    return {
      cae,
      caeDue: caeDueIso,
      voucherNumber: Number(detObj?.CbteDesde ?? nextNumber),
      raw: emitJson,
      pdfBase64: null,
      qrData: null,
      mock: false,
    };
  }

  return { createVoucher };
}
