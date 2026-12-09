import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";

// La clave con que se firman los QR de las etiquetas (punto-qr.ts). Se crea
// sola la primera vez y queda en la base, no en una variable del servidor: si
// algun dia se rotan las claves del servidor, las etiquetas ya impresas siguen
// andando. Si se cambiara esta, todas las etiquetas impresas dejan de valer.

const CLAVE_QR = "punto.qr.clave";
let enMemoria: string | null = null;

export async function claveQr(): Promise<string> {
  if (enMemoria) return enMemoria;
  const f = await prisma.setting.findUnique({ where: { key: CLAVE_QR } });
  if (f?.value) return (enMemoria = f.value);
  // Si dos piden a la vez, gana la primera que se guardo (update vacio).
  await prisma.setting.upsert({
    where: { key: CLAVE_QR },
    create: { key: CLAVE_QR, value: randomBytes(24).toString("base64url") },
    update: {},
  });
  const g = await prisma.setting.findUnique({ where: { key: CLAVE_QR } });
  if (!g?.value) throw new Error("No se pudo guardar la clave de los QR.");
  return (enMemoria = g.value);
}
