export type ArcaEnvironment = "dev" | "prod";

export const WSAA_URL: Record<ArcaEnvironment, string> = {
  dev: "https://wsaahomo.afip.gov.ar/ws/services/LoginCms",
  prod: "https://wsaa.afip.gov.ar/ws/services/LoginCms",
};

export const WSFE_URL: Record<ArcaEnvironment, string> = {
  dev: "https://wswhomo.afip.gov.ar/wsfev1/service.asmx",
  prod: "https://servicios1.afip.gov.ar/wsfev1/service.asmx",
};

export const WSFE_NS = "http://ar.gov.afip.dif.FEV1/";
export const WSAA_NS = "http://wsaa.view.sua.dvadac.cita";
