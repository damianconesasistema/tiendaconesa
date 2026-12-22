// Quien recibe el pedido, o lo retira del local (Damian, 21/12/2026: "pone
// quien recibe el mismo con dni y nombre completo y telefono", "la persona
// que va a retirar"). Puede no ser quien compra: el que entrega tiene que
// saber a quien pedirle el documento.
//
// En el pedido son tres columnas, vacias cuando recibe quien compra. No
// cambia la factura, que sigue saliendo a nombre del comprador.

export type QuienRecibe = { nombre: string; dni: string; telefono: string };

/** Los datos de la persona que recibe. Si es otra y le falta alguno, queda
 *  vacio: completarlo con el del comprador seria dar un dato falso. */
export function quienRecibe(o: {
  recibeNombre: string | null;
  recibeDni: string | null;
  recibeTelefono: string | null;
  /** V.0.12.130: el horario para recibir el envio ("" en los de antes). */
  recibeHorario?: string | null;
  customer: { firstName: string; lastName: string; dni: string | null; phone: string };
}): QuienRecibe & { horario: string; esOtro: boolean } {
  const horario = o.recibeHorario?.trim() ?? "";
  if (o.recibeNombre?.trim())
    return {
      nombre: o.recibeNombre.trim(),
      dni: o.recibeDni ?? "",
      telefono: o.recibeTelefono ?? "",
      horario,
      esOtro: true,
    };
  const c = o.customer;
  return {
    nombre: [c.firstName, c.lastName].map((x) => x.trim()).filter(Boolean).join(" "),
    dni: c.dni ?? "",
    telefono: c.phone,
    horario,
    esOtro: false,
  };
}

/* V.0.12.130 (Damian, 22/12/2026: "necesito que diga quien recibe, nombre
   completo DNI y horario"): en los envios, en que horario hay alguien para
   recibirlo. Lo escribe el cliente como quiera ("tarde", "de 9 a 13", "lunes
   a viernes despues de las 16"). */

/** Lo que falta del horario. Sin error: undefined. */
export function revisarHorario(s: string): string | undefined {
  return /[\p{L}\p{N}]/u.test(s ?? "") ? undefined : "Decinos en qué horario lo pueden recibir";
}

/** El horario para guardar: sin etiquetas ni espacios de mas, hasta 120
 *  letras. null si no hay. */
export function limpiarHorario(s: unknown): string | null {
  const t = String(s ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 120);
  return t || null;
}

/** Lo que falta o esta mal de la otra persona, por campo. Sin errores: {}. */
export function revisarQuienRecibe(d: QuienRecibe): Partial<Record<keyof QuienRecibe, string>> {
  const e: Partial<Record<keyof QuienRecibe, string>> = {};
  if (d.nombre.trim().split(/\s+/).filter(Boolean).length < 2) e.nombre = "Nombre y apellido";
  if (!/^\d{7,8}$/.test(d.dni.replace(/\D/g, ""))) e.dni = "DNI inválido (7 u 8 dígitos)";
  if (d.telefono.replace(/\D/g, "").length < 8) e.telefono = "Teléfono con característica";
  return e;
}

/** Las tres columnas del pedido. null: recibe quien compra. */
export function datosDeQuienRecibe(d: QuienRecibe | null) {
  if (!d) return { recibeNombre: null, recibeDni: null, recibeTelefono: null };
  return {
    recibeNombre: d.nombre.replace(/\s+/g, " ").trim().slice(0, 120),
    recibeDni: d.dni.replace(/\D/g, ""),
    recibeTelefono: d.telefono.trim().slice(0, 40),
  };
}
