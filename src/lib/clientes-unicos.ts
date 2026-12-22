/* Los clientes de la tienda son personas, no compras. Cada compra guarda los
   datos del comprador aparte (la ficha del pedido, tal cual los escribió ese
   día), así que una persona que compró tres veces tiene tres fichas. Damián,
   22/12/2026: "el cliente uno compro 3 veces 2 efectiva y 1 cancelo, eso se
   toma como un cliente, pero 3 pedidos". Acá se juntan por el DNI (si no hay,
   por el mail). Sin imports: lo prueban los tests. */

export type FichaCliente = {
  id: string;
  firstName: string;
  lastName: string;
  dni: string | null;
  email: string | null;
  phone: string;
  createdAt: Date;
  orders: { total: number; status: string }[];
};

export type ClienteUnico = {
  /** El id de la ficha de la última compra. */
  id: string;
  ids: string[];
  nombre: string;
  dni: string;
  email: string;
  telefono: string;
  /** La primera compra (ISO). */
  desde: string;
  pedidos: number;
  /** Lo cancelado no es plata que entró: no suma. */
  gastado: number;
};

/** Quién es: el DNI (7 u 8 números), o el mail, o la ficha sola. */
export function claveCliente(c: { id: string; dni?: string | null; email?: string | null }): string {
  const dni = String(c.dni ?? "").replace(/\D/g, "");
  if (dni.length >= 7) return "dni:" + dni;
  const email = String(c.email ?? "").trim().toLowerCase();
  if (email) return "mail:" + email;
  return "id:" + c.id;
}

export function contarClientes(cs: { id: string; dni?: string | null; email?: string | null }[]): number {
  return new Set(cs.map(claveCliente)).size;
}

/** Una fila por persona: los datos de su última compra, desde la primera, y
    todos sus pedidos. Primero el que compró último. */
export function agruparClientes(cs: FichaCliente[]): ClienteUnico[] {
  const grupos = new Map<string, FichaCliente[]>();
  for (const c of cs) {
    const k = claveCliente(c);
    const g = grupos.get(k);
    if (g) g.push(c);
    else grupos.set(k, [c]);
  }
  const filas = [...grupos.values()].map((g) => {
    const orden = g.slice().sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    const ultima = orden[orden.length - 1];
    const pedidos = orden.flatMap((c) => c.orders);
    return {
      fila: {
        id: ultima.id,
        ids: orden.map((c) => c.id),
        nombre: `${ultima.firstName} ${ultima.lastName}`.trim(),
        dni: ultima.dni ?? "",
        email: ultima.email ?? "",
        telefono: ultima.phone,
        desde: orden[0].createdAt.toISOString(),
        pedidos: pedidos.length,
        gastado: pedidos.filter((o) => o.status !== "cancelado").reduce((s, o) => s + o.total, 0),
      },
      ultima: ultima.createdAt.getTime(),
    };
  });
  return filas.sort((a, b) => b.ultima - a.ultima).map((x) => x.fila);
}
