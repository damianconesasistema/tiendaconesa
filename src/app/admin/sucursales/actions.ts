"use server";

import { revalidatePath } from "next/cache";
import { sesionDe } from "@/lib/admin-auth";
import { prisma } from "@/lib/db";
import { conRegistro } from "@/lib/actividad";

type Resultado = { ok?: true; error?: string };

const texto = (f: FormData, k: string) => {
  const v = String(f.get(k) ?? "").trim();
  return v === "" ? null : v;
};

// Guarda los datos de una sucursal.
//
// Casi todo es texto libre y va directo. Lo que se valida es lo que, si
// queda mal, rompe algo en otro lado:
//
//   - el subdominio, porque es lo que decide de quien es cada venta
//   - el CUIT, porque va en la factura
//   - que haya exactamente una sucursal que cubra el resto del pais, porque
//     si no un cliente de una provincia sin zona asignada no lo atiende nadie
async function guardarSucursal__(formData: FormData): Promise<Resultado> {
  const session = await sesionDe("sucursales");
  if (!session) return { error: "No autorizado" };

  const id = String(formData.get("id") ?? "");
  if (!id) return { error: "Falta la sucursal" };

  const nombre = String(formData.get("name") ?? "").trim();
  if (!nombre) return { error: "El nombre no puede quedar vacío." };

  // En que orden se listan las sucursales. El menor va primero, y es
  // tambien la que atiende conesa.com.ar cuando no hay subdominio.
  const ordenCrudo = texto(formData, "orden");
  const orden = ordenCrudo === null ? 0 : Number(ordenCrudo);
  if (!Number.isInteger(orden))
    return { error: "El orden va en número entero: 1, 2, 3..." };

  const subdominio = texto(formData, "subdominio");
  if (subdominio && !/^[a-z0-9-]+$/.test(subdominio))
    return {
      error:
        "El subdominio va sin puntos y en minúsculas: solo letras, números y guiones (por ejemplo: buenosaires).",
    };

  const cuit = texto(formData, "cuit");
  if (cuit && (cuit.replace(/\D/g, "") || "").length !== 11)
    return { error: "El CUIT tiene que tener 11 dígitos." };

  // Las coordenadas se pegan tal cual vienen de Google Maps: "-34.61, -58.39".
  // Se piden juntas y en un solo campo porque asi es como las copia uno; dos
  // casillas separadas invitan a pegar las dos en la primera.
  //
  // O van las dos o no va ninguna: media coordenada pone el punto en el
  // oceano, que es peor que no tener punto.
  let lat: number | null = null;
  let lng: number | null = null;
  const crudas = texto(formData, "coordenadas");
  if (crudas) {
    const partes = crudas.split(",").map((t) => Number(t.trim()));
    if (partes.length !== 2 || partes.some((n) => !Number.isFinite(n)))
      return {
        error:
          "Las coordenadas van como las copia Google Maps: dos números separados por coma. Por ejemplo: -34.6100578, -58.3963736",
      };
    [lat, lng] = partes;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180)
      return { error: "Esas coordenadas están fuera del mapa. Revisá que no estén al revés." };
  }

  const cubreTodoElPais = formData.get("cubreTodoElPais") === "on";
  if (cubreTodoElPais) {
    // Solo una puede cubrir el resto del pais: si quedan dos, el pedido de
    // una zona sin asignar caeria en cualquiera de las dos.
    await prisma.branch.updateMany({
      where: { id: { not: id } },
      data: { cubreTodoElPais: false },
    });
  } else {
    const otras = await prisma.branch.count({
      where: { id: { not: id }, cubreTodoElPais: true },
    });
    if (otras === 0)
      return {
        error:
          "Tiene que haber una sucursal que cubra el resto del país. Marcá primero la otra.",
      };
  }

  try {
    await prisma.branch.update({
      where: { id },
      data: {
        name: nombre,
        subdominio,
        orden,
        active: formData.get("active") === "on",
        // "Tienda abierta" NO se guarda desde aca: tiene su propio boton,
        // arriba de la ficha, que toca ese campo y nada mas.
        //
        // Si ademas viajara en este formulario, guardar cualquier otro dato
        // volveria a mandar el valor que tenia la casilla cuando se abrio la
        // pantalla. Con el boton recien usado, eso reabriria la tienda sin
        // que nadie lo pida.
        razonSocial: texto(formData, "razonSocial"),
        cuit,
        iibb: texto(formData, "iibb"),
        inicioAct: texto(formData, "inicioAct"),
        afipQr: texto(formData, "afipQr"),
        address: texto(formData, "address"),
        city: texto(formData, "city"),
        province: texto(formData, "province"),
        postalCode: texto(formData, "postalCode"),
        lat,
        lng,
        phone: texto(formData, "phone"),
        whatsapp: texto(formData, "whatsapp"),
        email: texto(formData, "email"),
        hours: texto(formData, "hours"),
        codigosPostales: texto(formData, "codigosPostales"),
        zonaEnvio: texto(formData, "zonaEnvio"),
        cubreTodoElPais,
      },
    });
  } catch (e) {
    const msg = (e as Error).message;
    if (msg.includes("subdominio"))
      return { error: "Ese subdominio ya lo usa la otra sucursal." };
    return { error: `No se pudo guardar: ${msg}` };
  }

  revalidatePath("/admin/sucursales");
  revalidatePath("/");
  revalidatePath("/tienda");
  return { ok: true };
}

// Abre o cierra la tienda de una sucursal. Es lo unico que hace.
//
// Va aparte de guardarSucursal a proposito. Aquella valida media ficha —el
// CUIT, el subdominio, que alguien cubra el resto del pais— y si algo de eso
// no cuadra no guarda nada: la tienda se quedaba abierta por un CUIT mal
// escrito, que no tiene nada que ver. Esto no puede fallar por un campo de al
// lado.
//
// No decide por su cuenta si conviene abrirla. Eso lo decide quien aprieta el
// boton; el panel le muestra antes lo que tiene que saber (si falta el
// MercadoPago de esa sucursal, si es la ultima abierta).
async function cambiarTiendaAbierta__(
  id: string,
  abrir: boolean,
): Promise<Resultado> {
  const session = await sesionDe("sucursales");
  if (!session) return { error: "No autorizado" };
  if (!id) return { error: "Falta la sucursal" };

  try {
    await prisma.branch.update({
      where: { id },
      data: { tiendaActiva: abrir },
    });
  } catch (e) {
    return { error: `No se pudo: ${(e as Error).message}` };
  }

  // La portada y la tienda cambian de cara segun esto, asi que hay que
  // avisarles. Sin esto el panel diria "cerrada" y el sitio seguiria
  // vendiendo, que es justo el enredo que este boton vino a sacar.
  revalidatePath("/admin/sucursales");
  revalidatePath("/");
  revalidatePath("/tienda");
  return { ok: true };
}

// ---- Registro de actividad (src/lib/actividad.ts): cada accion, si sale
// bien, queda anotada con el usuario que la hizo. Damian, 19/11/2026:
// "quiero que cada modificacion ... quede asentado con el usuario que toco".
export async function guardarSucursal(...a: Parameters<typeof guardarSucursal__>): ReturnType<typeof guardarSucursal__> {
  return conRegistro("guardarSucursal", a, () => guardarSucursal__(...a));
}
export async function cambiarTiendaAbierta(...a: Parameters<typeof cambiarTiendaAbierta__>): ReturnType<typeof cambiarTiendaAbierta__> {
  return conRegistro("cambiarTiendaAbierta", a, () => cambiarTiendaAbierta__(...a));
}
