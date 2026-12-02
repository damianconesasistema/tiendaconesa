// Que sucursal de Punto factura por ARCA, con que CUIT y que punto de venta.
// Aparte de punto-arca.ts para poder probarlo sin la base
// (scripts/pruebas/punto-arca-cnc.test.ts).
//
// V.0.99.98: Traslasierra (tsl), con el CUIT de Carlos Daniel Conesa y el
// punto de venta 6.
//
// V.0.12.02. Damian, 1/12/2026: "necesitamos crear en carlos nicolas conesa
// el punto ... para que facture la sucursal sanitarios cnc". SANITARIOS CNC
// (cnc) factura con el CUIT de Carlos Nicolas Conesa como persona y el punto
// de venta 12 "SANITARIOS CNC" (dado de alta ese dia; el 6 de su CUIT es de
// Factuweb y el 11 es de GBP). Recien cuando su certificado esta cargado en
// el servidor (AFIP_CERT_CNC, deploy/arca-cargar-certificado.sh ... cnc):
// hasta entonces sigue con comprobantes internos, como antes.
//
// La S.R.L. (srl) no factura por ARCA desde Punto.

export type ConfArca = {
  /** El sufijo de las variables del servidor (AFIP_CERT_CNC...). */
  slug: string;
  cuit: string;
  pv: number;
  /** Para los mensajes de la pantalla. */
  nombre: string;
  /** Solo factura por ARCA si tiene SU certificado cargado. Sin eso, las
   *  variables generales son las de otro contribuyente (Traslasierra) y el
   *  freno de punto-arca.ts no dejaria facturar nada. */
  soloConClavePropia?: boolean;
};

export const ARCA_DE: Record<string, ConfArca> = {
  tsl: { slug: "traslasierra", cuit: "20275870685", pv: 6, nombre: "Traslasierra" },
  cnc: { slug: "cnc", cuit: "20102997752", pv: 12, nombre: "Sanitarios CNC", soloConClavePropia: true },
};

/** Como factura esa sucursal por ARCA, o null si no factura por ARCA.
 *  clavePropia dice si el servidor tiene el certificado de ese slug. */
export function confArcaDe(sucursal: string, clavePropia: (slug: string) => boolean): ConfArca | null {
  const c = Object.prototype.hasOwnProperty.call(ARCA_DE, sucursal) ? ARCA_DE[sucursal] : undefined;
  if (!c) return null;
  if (c.soloConClavePropia && !clavePropia(c.slug)) return null;
  return c;
}
