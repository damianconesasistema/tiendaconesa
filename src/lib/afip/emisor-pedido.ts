import type { Emisor } from "@/lib/punto-pdf";
import { business } from "@/lib/business";
import { legales } from "@/lib/legales";
import { emisorDe } from "@/lib/punto-emisor";

// De quien es la factura de un pedido de la tienda (V.0.12.159).
//
// El encabezado, el CUIT y el QR salian siempre con los datos generales, que
// son los de Traslasierra, aunque el pedido fuera de Buenos Aires y lo
// facturara la S.R.L.

/** El local del pedido -> quien factura, con los nombres de Punto. */
const QUIEN: Record<string, string> = { bsas: "srl", traslasierra: "tsl" };

const digitos = (x: string | null | undefined) => (x ?? "").replace(/\D/g, "");

/** El CUIT con el que ARCA autorizo el comprobante, de su respuesta. */
export function cuitAutorizado(raw: string | null | undefined): string {
  return /<Cuit>\s*(\d{11})\s*<\/Cuit>/.exec(raw ?? "")?.[1] ?? "";
}

/** Los datos que van en el papel. Manda el CUIT con el que se emitio: si los
 *  de la sucursal no son de ese CUIT, sale el CUIT solo y no los de otro. */
export async function emisorDelPedido(sucursal: string | null | undefined, raw: string | null | undefined): Promise<Emisor> {
  const emitio = cuitAutorizado(raw);
  // Los pedidos de antes de que hubiera sucursales son de Traslasierra.
  const local = await emisorDe(QUIEN[sucursal ?? "traslasierra"] ?? "");
  if (emitio ? digitos(local.cuit) === emitio : local.cuit) return local;
  if (emitio ? digitos(legales.cuit) === emitio : !sucursal)
    return {
      nombre: business.name,
      razonSocial: legales.razonSocial || undefined,
      direccion: `${business.address.street}, ${business.address.city}`,
      telefono: business.phone.display,
      cuit: legales.cuit || undefined,
      iibb: legales.ingresosBrutos || undefined,
      inicioAct: legales.inicioActividades || undefined,
    };
  return { nombre: "SANITARIOS CONESA", cuit: emitio ? emitio.replace(/^(\d{2})(\d{8})(\d)$/, "$1-$2-$3") : undefined };
}
