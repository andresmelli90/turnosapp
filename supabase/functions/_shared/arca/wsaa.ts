import forge from "npm:node-forge@1.3.1";
import type { ArcaEnvironment } from "./endpoints.ts";
import { WSAA_URL } from "./endpoints.ts";
import { assertNoSoapFault, escapeXml, postSoap, soapEnvelope, xmlTagText } from "./soap.ts";

export type TaCredentials = {
  token: string;
  sign: string;
  expiresAt: Date;
};

/** WSAA expects local AR time with offset, e.g. 2026-12-11T15:00:00-03:00 */
function toArcaDateTime(date: Date): string {
  const arMs = date.getTime() - 3 * 60 * 60 * 1000;
  const ar = new Date(arMs);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${ar.getUTCFullYear()}-` +
    `${pad(ar.getUTCMonth() + 1)}-` +
    `${pad(ar.getUTCDate())}T` +
    `${pad(ar.getUTCHours())}:` +
    `${pad(ar.getUTCMinutes())}:` +
    `${pad(ar.getUTCSeconds())}-03:00`
  );
}

function buildTra(service = "wsfe"): string {
  const uniqueId = Math.floor(Date.now() / 1000);
  // generation a few minutes in the past (clock skew)
  const generationTime = toArcaDateTime(new Date(Date.now() - 5 * 60_000));
  const expirationTime = toArcaDateTime(new Date(Date.now() + 10 * 60_000));

  return (
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<loginTicketRequest version="1.0">` +
    `<header>` +
    `<uniqueId>${uniqueId}</uniqueId>` +
    `<generationTime>${generationTime}</generationTime>` +
    `<expirationTime>${expirationTime}</expirationTime>` +
    `</header>` +
    `<service>${service}</service>` +
    `</loginTicketRequest>`
  );
}

/** CMS/PKCS#7 attached (content embedded) — required by WSAA. */
function signTraAttached(traXml: string, certPem: string, keyPem: string): string {
  const certificate = forge.pki.certificateFromPem(certPem);
  const privateKey = forge.pki.privateKeyFromPem(keyPem);
  const p7 = forge.pkcs7.createSignedData();

  // CRITICAL: set content BEFORE sign → attached signature
  p7.content = forge.util.createBuffer(traXml, "utf8");
  p7.addCertificate(certificate);
  p7.addSigner({
    key: privateKey,
    certificate,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime, value: new Date() },
    ],
  });
  // Do NOT pass { detached: true }
  p7.sign();

  const der = forge.asn1.toDer(p7.toAsn1()).getBytes();
  return forge.util.encode64(der);
}

function parseLoginTicket(credentialsXml: string): TaCredentials {
  const token = xmlTagText(credentialsXml, "token");
  const sign = xmlTagText(credentialsXml, "sign");
  const expirationTime = xmlTagText(credentialsXml, "expirationTime");
  if (!token || !sign) {
    throw new Error(`wsaa_invalid_ticket: ${credentialsXml.slice(0, 300)}`);
  }
  return {
    token,
    sign,
    expiresAt: expirationTime ? new Date(expirationTime) : new Date(Date.now() + 8 * 3600_000),
  };
}

export async function loginCms(opts: {
  environment: ArcaEnvironment;
  certPem: string;
  keyPem: string;
  service?: string;
}): Promise<TaCredentials> {
  const tra = buildTra(opts.service ?? "wsfe");
  const cms = signTraAttached(tra, opts.certPem, opts.keyPem);

  const body = soapEnvelope(
    `<loginCms xmlns="http://wsaa.view.sua.dvadac.cita">` +
      `<in0>${escapeXml(cms)}</in0>` +
      `</loginCms>`,
  );

  const { status, text } = await postSoap(WSAA_URL[opts.environment], body, '""');
  if (status >= 400) {
    assertNoSoapFault(text, `wsaa_http_${status}`);
    throw new Error(`wsaa_http_${status}: ${text.slice(0, 500)}`);
  }
  assertNoSoapFault(text, "wsaa_fault");

  // loginCmsReturn contains escaped XML of loginTicketResponse
  let ticketXml = xmlTagText(text, "loginCmsReturn");
  if (!ticketXml) {
    throw new Error(`wsaa_no_return: ${text.slice(0, 500)}`);
  }
  // Sometimes double-encoded
  if (ticketXml.includes("&lt;")) {
    ticketXml = ticketXml
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, "&");
  }

  return parseLoginTicket(ticketXml);
}

export function isTaValid(expiresAt: Date | string | null | undefined, skewMs = 10 * 60_000): boolean {
  if (!expiresAt) return false;
  const t = typeof expiresAt === "string" ? new Date(expiresAt) : expiresAt;
  if (Number.isNaN(t.getTime())) return false;
  return t.getTime() - skewMs > Date.now();
}
