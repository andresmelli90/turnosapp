import type { ArcaEnvironment } from "./endpoints.ts";
import { WSFE_NS, WSFE_URL } from "./endpoints.ts";
import { assertNoSoapFault, escapeXml, postSoap, soapEnvelope, xmlTagText } from "./soap.ts";

export type WsfeAuth = { token: string; sign: string; cuit: string };

function authXml(auth: WsfeAuth): string {
  return (
    `<Auth>` +
    `<Token>${escapeXml(auth.token)}</Token>` +
    `<Sign>${escapeXml(auth.sign)}</Sign>` +
    `<Cuit>${escapeXml(auth.cuit.replace(/\D/g, ""))}</Cuit>` +
    `</Auth>`
  );
}

async function wsfeCall(
  environment: ArcaEnvironment,
  method: string,
  inner: string,
): Promise<string> {
  const body = soapEnvelope(
    `<${method} xmlns="${WSFE_NS}">${inner}</${method}>`,
  );
  const { status, text } = await postSoap(
    WSFE_URL[environment],
    body,
    `"${WSFE_NS}${method}"`,
  );
  if (status >= 400) {
    assertNoSoapFault(text, `wsfe_${method}_http_${status}`);
    throw new Error(`wsfe_${method}_http_${status}: ${text.slice(0, 500)}`);
  }
  assertNoSoapFault(text, `wsfe_${method}_fault`);

  const errMsg = xmlTagText(text, "Msg");
  const errCode = xmlTagText(text, "Code");
  // Errors block from WSFE (not always a SOAP fault)
  if (text.includes("<Errors>") && errMsg) {
    throw new Error(`wsfe_${method}_errors: [${errCode}] ${errMsg}`);
  }
  return text;
}

export async function feCompUltimoAutorizado(
  environment: ArcaEnvironment,
  auth: WsfeAuth,
  puntoVenta: number,
  voucherType: number,
): Promise<number> {
  const xml = await wsfeCall(
    environment,
    "FECompUltimoAutorizado",
    `${authXml(auth)}<PtoVta>${puntoVenta}</PtoVta><CbteTipo>${voucherType}</CbteTipo>`,
  );
  const n = xmlTagText(xml, "CbteNro");
  return Number(n || 0);
}

export type FeCaeDetInput = {
  concept: number;
  docType: number;
  docNumber: number;
  cbteDesde: number;
  cbteHasta: number;
  cbteFch: number;
  impTotal: number;
  impNeto: number;
  impIva: number;
  condicionIvaReceptorId: number;
  ivaDetails?: Array<{ Id: number; BaseImp: number; Importe: number }>;
  related?: { tipo: number; ptoVta: number; nro: number } | null;
};

export type FeCaeResult = {
  cae: string;
  caeDue: string;
  voucherNumber: number;
  resultado: string;
  rawXml: string;
};

function buildDetXml(det: FeCaeDetInput): string {
  let ivaXml = "";
  if (det.impIva > 0 && det.ivaDetails?.length) {
    ivaXml = `<Iva>${
      det.ivaDetails
        .map(
          (a) =>
            `<AlicIva><Id>${a.Id}</Id><BaseImp>${a.BaseImp}</BaseImp><Importe>${a.Importe}</Importe></AlicIva>`,
        )
        .join("")
    }</Iva>`;
  }

  let relatedXml = "";
  if (det.related) {
    relatedXml =
      `<CbtesAsoc><CbteAsoc>` +
      `<Tipo>${det.related.tipo}</Tipo>` +
      `<PtoVta>${det.related.ptoVta}</PtoVta>` +
      `<Nro>${det.related.nro}</Nro>` +
      `</CbteAsoc></CbtesAsoc>`;
  }

  return (
    `<FECAEDetRequest>` +
    `<Concepto>${det.concept}</Concepto>` +
    `<DocTipo>${det.docType}</DocTipo>` +
    `<DocNro>${det.docNumber}</DocNro>` +
    `<CbteDesde>${det.cbteDesde}</CbteDesde>` +
    `<CbteHasta>${det.cbteHasta}</CbteHasta>` +
    `<CbteFch>${det.cbteFch}</CbteFch>` +
    `<ImpTotal>${det.impTotal}</ImpTotal>` +
    `<ImpTotConc>0</ImpTotConc>` +
    `<ImpNeto>${det.impNeto}</ImpNeto>` +
    `<ImpOpEx>0</ImpOpEx>` +
    `<ImpTrib>0</ImpTrib>` +
    `<ImpIVA>${det.impIva}</ImpIVA>` +
    `<MonId>PES</MonId>` +
    `<MonCotiz>1</MonCotiz>` +
    `<CondicionIVAReceptorId>${det.condicionIvaReceptorId}</CondicionIVAReceptorId>` +
    ivaXml +
    relatedXml +
    `</FECAEDetRequest>`
  );
}

export async function feCaeSolicitar(
  environment: ArcaEnvironment,
  auth: WsfeAuth,
  puntoVenta: number,
  voucherType: number,
  det: FeCaeDetInput,
): Promise<FeCaeResult> {
  const inner =
    `${authXml(auth)}` +
    `<FeCAEReq>` +
    `<FeCabReq>` +
    `<CantReg>1</CantReg>` +
    `<PtoVta>${puntoVenta}</PtoVta>` +
    `<CbteTipo>${voucherType}</CbteTipo>` +
    `</FeCabReq>` +
    `<FeDetReq>${buildDetXml(det)}</FeDetReq>` +
    `</FeCAEReq>`;

  const xml = await wsfeCall(environment, "FECAESolicitar", inner);

  const cae = xmlTagText(xml, "CAE") ?? "";
  const caeDueRaw = xmlTagText(xml, "CAEFchVto") ?? "";
  const resultado = xmlTagText(xml, "Resultado") ?? "";
  const cbteDesde = Number(xmlTagText(xml, "CbteDesde") ?? det.cbteDesde);

  if (!cae || resultado === "R") {
    const obs = xmlTagText(xml, "Msg") ?? "";
    throw new Error(`wsfe_rejected: Resultado=${resultado} CAE=${cae} ${obs} ${xml.slice(0, 800)}`);
  }

  let caeDue = caeDueRaw;
  if (/^\d{8}$/.test(caeDueRaw)) {
    caeDue = `${caeDueRaw.slice(0, 4)}-${caeDueRaw.slice(4, 6)}-${caeDueRaw.slice(6, 8)}`;
  }

  return {
    cae,
    caeDue,
    voucherNumber: cbteDesde,
    resultado,
    rawXml: xml,
  };
}
