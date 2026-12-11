/** Minimal SOAP helpers for WSAA / WSFE (no WSDL client). */

export function soapEnvelope(bodyInner: string, soapNs = "http://schemas.xmlsoap.org/soap/envelope/"): string {
  return `<?xml version="1.0" encoding="UTF-8"?>` +
    `<soapenv:Envelope xmlns:soapenv="${soapNs}">` +
    `<soapenv:Header/><soapenv:Body>${bodyInner}</soapenv:Body>` +
    `</soapenv:Envelope>`;
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** First text content of a tag, tolerant of namespaces (foo:Bar or Bar). */
export function xmlTagText(xml: string, localName: string): string | null {
  const re = new RegExp(
    `<(?:[\\w.-]+:)?${localName}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w.-]+:)?${localName}>`,
    "i",
  );
  const m = xml.match(re);
  if (!m) return null;
  return decodeXml(m[1].trim());
}

export function xmlTagAll(xml: string, localName: string): string[] {
  const re = new RegExp(
    `<(?:[\\w.-]+:)?${localName}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w.-]+:)?${localName}>`,
    "gi",
  );
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    out.push(decodeXml(m[1].trim()));
  }
  return out;
}

function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

export async function postSoap(
  url: string,
  body: string,
  soapAction?: string,
): Promise<{ status: number; text: string }> {
  const headers: Record<string, string> = {
    "Content-Type": 'text/xml; charset="utf-8"',
  };
  if (soapAction) headers["SOAPAction"] = soapAction;

  const res = await fetch(url, { method: "POST", headers, body });
  const text = await res.text();
  return { status: res.status, text };
}

export function assertNoSoapFault(xml: string, context: string) {
  const fault = xmlTagText(xml, "faultstring") ?? xmlTagText(xml, "Fault");
  if (xml.includes("faultstring") || xml.includes(":Fault")) {
    const code = xmlTagText(xml, "faultcode") ?? "";
    throw new Error(`${context}: ${code} ${fault ?? xml.slice(0, 400)}`);
  }
}
