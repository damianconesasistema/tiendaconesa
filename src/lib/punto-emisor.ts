import { prisma } from "@/lib/db";
import type { Emisor } from "@/lib/punto-pdf";
import { legales } from "@/lib/legales";
import { iibbVigente } from "@/lib/transparencia-fiscal";
import { leerIibbCaba } from "@/lib/transparencia-guardar";

// De quien es el comprobante, para el encabezado del PDF: el nombre que usa
// Punto y la direccion y el telefono del local (tabla Branch). Lo usan el
// PDF de adentro (/sistema/documentos/pdf) y el link del cliente
// (/comprobante/<id>).

// La sucursal de Punto -> el local del panel (Branch) de donde sale la
// direccion. CONESA SRL y SANITARIOS CNC estan en Buenos Aires.
const LOCAL: Record<string, string> = { srl: "bsas", cnc: "bsas", tsl: "traslasierra" };
const NOMBRE: Record<string, string> = {
  srl: "CONESA SRL",
  cnc: "SANITARIOS CNC",
  tsl: "SANITARIOS CONESA TRASLASIERRA",
};

/** Lo fiscal de SANITARIOS CNC, tal cual figura en ARCA (1/12/2026).
 *  V.0.12.08: Ingresos Brutos de la constancia de inscripcion de AGIP que paso
 *  Damian (2/12/2026): inscripcion 648323-2, regimen general (ISIB-RG),
 *  vigente desde el 22/04/1985, que va como inicio de actividades. */
const CNC = {
  razonSocial: "CONESA CARLOS NICOLAS",
  cuit: "20-10299775-2",
  direccion: "Rincón 43, Ciudad Autónoma de Buenos Aires",
  iibb: "648323-2",
  inicioAct: "22/04/1985",
};

/** El encabezado del papel y, en CABA, la alicuota de Ingresos Brutos que va
 *  en la Factura B (V.0.12.158). */
export async function emisorDe(sucursal: string): Promise<Emisor> {
  const [e, iibb] = await Promise.all([datosDelEmisor(sucursal), leerIibbCaba().catch(() => null)]);
  const lista = iibb?.[sucursal];
  return lista ? { ...e, iibbEn: (dia) => iibbVigente(lista, dia) } : e;
}

async function datosDelEmisor(sucursal: string): Promise<Emisor> {
  const nombre = NOMBRE[sucursal] ?? "SANITARIOS CONESA";
  try {
    const b = await prisma.branch.findUnique({
      where: { slug: LOCAL[sucursal] ?? "" },
      select: {
        address: true,
        city: true,
        province: true,
        phone: true,
        email: true,
        razonSocial: true,
        cuit: true,
        iibb: true,
        inicioAct: true,
      },
    });
    // V.0.12.02: SANITARIOS CNC factura con el CUIT de Carlos Nicolas Conesa
    // (punto de venta 12, domicilio fiscal Rincon 43), no con el de la S.R.L.,
    // que es la del local de Buenos Aires (Branch bsas). Del local, solo el
    // telefono y el mail.
    if (sucursal === "cnc") {
      return {
        nombre,
        direccion: CNC.direccion,
        telefono: b?.phone || undefined,
        email: b?.email || undefined,
        razonSocial: CNC.razonSocial,
        cuit: CNC.cuit,
        iibb: CNC.iibb || undefined,
        inicioAct: CNC.inicioAct || undefined,
      };
    }
    if (!b) return { nombre };
    const lugar = [b.address, b.city, b.province].filter((x) => x && x.trim()).join(", ");
    // V.0.99.98: lo fiscal, para la factura con CAE (la de Traslasierra). Lo
    // de la sucursal en el panel; si no esta, lo general del servidor (el de
    // la tienda de Traslasierra, que facturaba con este mismo CUIT).
    const o = (x: string | null | undefined, y: string) => (x && x.trim() ? x.trim() : y || undefined);
    const general = sucursal === "tsl";
    return {
      nombre,
      direccion: lugar || undefined,
      telefono: b.phone || undefined,
      email: b.email || undefined,
      razonSocial: o(b.razonSocial, general ? legales.razonSocial : ""),
      cuit: o(b.cuit, general ? legales.cuit : ""),
      iibb: o(b.iibb, general ? legales.ingresosBrutos : ""),
      inicioAct: o(b.inicioAct, general ? legales.inicioActividades : ""),
    };
  } catch {
    // Sin la direccion la hoja sale igual: mejor eso que no poder bajarla.
    return { nombre };
  }
}
