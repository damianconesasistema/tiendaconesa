// El saldo del efectivo en Cuentas y gastos, emparejado con cada cierre de
// caja (V.0.12.189). Damián, 29/12/2026: "que se ajuste", "automáticamente".
// Antes, lo que se retiraba al cerrar no bajaba el saldo.
//
// Al cerrar o abrir se cuentan los billetes, así que después la cuenta tiene
// que decir lo que quedó: lo retirado sale como «Retiro» y lo que sobra o
// falta queda como «Ajuste». El arqueo siguiente no los cuenta (ya están en lo
// que quedó): por eso llevan una marca, y con ella se anulan si se elimina el
// cierre.
//
// Sin imports a propósito: lo cargan las pruebas con node solo.

export const MARCA_CIERRE = "cierrecaja-";
export type CierreParaSaldo = { id: string; tipo: "apertura" | "cierre"; contado: number; retiro: number; destino: string; nota: string };
export type MovimientoDeCierre = { idLocal: string; tipo: "retiro" | "ajuste"; monto: number; detalle: string };

const cent = (n: number) => Math.round((Number(n) || 0) * 100);
const pesos = (n: number) => "$ " + n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Las marcas de los movimientos de ese cierre: el retiro y el ajuste. */
export const marcasDelCierre = (id: string): [string, string] => [`${MARCA_CIERRE}${id}-r`, `${MARCA_CIERRE}${id}-a`];

/** Por qué esa cuenta no se empareja con el cierre, o null si va. */
export function porQueNoSeEmpareja(cuenta: { desde: string; activa: boolean; tipo: string } | null, dia: string): string | null {
  if (!cuenta || cuenta.tipo !== "efectivo") return "La sucursal no tiene cuenta de efectivo.";
  if (!cuenta.activa) return "La cuenta está dada de baja.";
  // Lo de antes de ese día no cuenta en su saldo.
  if (dia < cuenta.desde) return `La cuenta arranca el ${cuenta.desde}.`;
  return null;
}

/** Lo que hay que anotar para que el saldo termine en lo que quedó en la
 *  caja. `saldo` es el de la cuenta en ese momento, con las ventas cobradas.
 *  Sin `ajustar` (hay otra caja de efectivo y no se sabe de cuál es lo
 *  contado), solo lo retirado. */
export function movimientosDelCierre(saldo: number, c: CierreParaSaldo, ajustar = true): MovimientoDeCierre[] {
  const [retiro, ajuste] = marcasDelCierre(c.id);
  const r: MovimientoDeCierre[] = [];
  const dif = cent(c.contado) - cent(saldo);
  if (ajustar && dif !== 0)
    r.push({
      idLocal: ajuste, tipo: "ajuste", monto: dif / 100,
      detalle: `Arqueo: al ${c.tipo === "cierre" ? "cerrar" : "abrir"} la caja se contaron ${pesos(cent(c.contado) / 100)} y Punto decía ${pesos(cent(saldo) / 100)}.`,
    });
  if (cent(c.retiro) > 0)
    r.push({ idLocal: retiro, tipo: "retiro", monto: -cent(c.retiro) / 100, detalle: ["Retirado al cerrar la caja", c.destino || c.nota].filter(Boolean).join(" · ") });
  return r;
}
