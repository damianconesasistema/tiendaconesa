// La factura hecha en GBP, adjunta a un pedido de la tienda (migracion 87).
//
// Damian, 22/12/2026: "necesito que me dejes adjuntar una factura porque en
// este caso se va a facturar con el sistema gbp asi que quiero adjuntarla
// aca". Se guarda el archivo tal cual (PDF o foto) en la tabla
// FacturaAdjunta, una por pedido. Con la de GBP adjunta el pedido ya esta
// facturado: no se factura de nuevo en ARCA ni se cambian articulos ("Sí,
// armalo así"). En GBP no se toca nada: solo se guarda lo que ellos bajan.
//
// Sin imports: lo prueban scripts/pruebas/factura-gbp.test.ts.

export const MAX_FACTURA_GBP = 10 * 1024 * 1024;

export type TipoFacturaGbp = "application/pdf" | "image/jpeg" | "image/png";

const EXTENSION: Record<TipoFacturaGbp, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
};

export const extensionFacturaGbp = (tipo: string) => EXTENSION[tipo as TipoFacturaGbp] ?? "bin";

/** Lo que dice el contenido del archivo. No se confia en la extension ni en
 *  lo que manda el navegador. */
export function tipoPorContenido(b: Uint8Array): TipoFacturaGbp | null {
  const empieza = (xs: number[]) => b.length >= xs.length && xs.every((x, i) => b[i] === x);
  if (empieza([0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf"; // %PDF-
  if (empieza([0xff, 0xd8, 0xff])) return "image/jpeg";
  if (empieza([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  return null;
}

const limpio = (s: string, max: number) =>
  s
    .replace(/[<>"\u0000-\u001f\u007f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

/** Revisa el archivo y el numero que se cargo. */
export function revisarFacturaGbp(
  a: { nombre: string; bytes: Uint8Array },
  numero: string,
): { tipo: TipoFacturaGbp; nombre: string; numero: string | null } | { error: string } {
  if (a.bytes.length < 100) return { error: "El archivo está vacío." };
  if (a.bytes.length > MAX_FACTURA_GBP)
    return { error: "La factura pesa más de 10 MB: mandá el PDF o una foto más chica." };
  const tipo = tipoPorContenido(a.bytes);
  if (!tipo) return { error: "La factura tiene que ser el PDF o una foto (JPG o PNG)." };
  const base = (a.nombre ?? "").split(/[\\/]/).pop() ?? "";
  const nombre = limpio(base, 120) || `factura-gbp.${EXTENSION[tipo]}`;
  return { tipo, nombre, numero: limpio(numero ?? "", 40) || null };
}

/** Si al pedido se le puede adjuntar la factura de GBP. null = se puede. */
export function puedeAdjuntarFacturaGbp(o: { cae: string | null; status: string }): string | null {
  if (o.cae) return "Este pedido ya está facturado en ARCA: no se le adjunta otra factura.";
  if (o.status === "cancelado") return "El pedido está cancelado.";
  return null;
}

export const YA_FACTURADO_EN_GBP =
  "Este pedido ya tiene la factura de GBP adjunta: no se factura de nuevo en ARCA.";
