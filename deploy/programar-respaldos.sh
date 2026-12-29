#!/usr/bin/env bash
# Deja programados los respaldos de la base en el servidor: DOS POR DIA.
# Lo corre la publicacion (Publicar, en GitHub) con:
#   ssh ... 'sudo bash -s' < deploy/programar-respaldos.sh
#
# 15/12/2026: Damian: "deberian hacerse backups todos los dias 2 veces por
# dia". Antes era uno solo, a las 3 de la hora del servidor (medianoche en
# Argentina).
#
# El servidor esta en hora UTC. 05:00 y 17:00 UTC son las 2 de la manana y
# las 2 de la tarde en Argentina: uno despues del cierre y otro despues del
# turno de la manana. La copia fuera de Google (respaldo-afuera.yml) corre
# un rato despues de cada uno.
#
# 16/12/2026: la copia fuera de Google ya no espera el horario de GitHub,
# que casi no la corria: si el respaldo sale bien, el mismo cron la pide
# (conesa-pedir-copia = deploy/pedir-copia-afuera.sh, que pone Publicar).
# Al final se mira que GitHub acepte el permiso, para que se vea en la
# publicacion.
#
# 29/12/2026: una vez por dia, a las 5:30 hora argentina, se borran los
# respaldos viejos del deposito de Google (conesa-limpiar-respaldos =
# deploy/limpiar-respaldos.sh, que pone Publicar): quedan los del ultimo mes y
# el ultimo de cada mes anterior. Va aparte: si falta, los respaldos se
# programan igual.
#
# Si ya esta igual, no toca nada. Si algo falla, avisa y sale con error.
# CONESA_BIN, CONESA_CRON y CONESA_CRON_LIMPIAR son para las pruebas
# (scripts/pruebas/pedir-copia-afuera.test.ts y limpiar-respaldos.test.ts).

set -euo pipefail

BIN="${CONESA_BIN:-/usr/local/bin}"
ARCHIVO="${CONESA_CRON:-/etc/cron.d/conesa-backup}"
LOG=/var/log/conesa-backup.log
LINEA="0 5,17 * * * root $BIN/conesa-backup >> $LOG 2>&1 && $BIN/conesa-pedir-copia >> $LOG 2>&1"

[ -x "$BIN/conesa-backup" ] || { echo "    OJO: falta $BIN/conesa-backup (lo instala setup-vm.sh)"; exit 1; }
[ -x "$BIN/conesa-pedir-copia" ] || { echo "    OJO: falta $BIN/conesa-pedir-copia (lo pone Publicar)"; exit 1; }

zona=$(cat /etc/timezone 2>/dev/null || timedatectl show -p Timezone --value 2>/dev/null || echo "?")
case "$zona" in
  Etc/UTC|UTC|Etc/Universal) ;;
  *) echo "    OJO: el servidor no esta en UTC ($zona): los horarios de los respaldos no son los de aca." ;;
esac

if [ "$(cat "$ARCHIVO" 2>/dev/null)" = "$LINEA" ]; then
  echo "    respaldos: ya estaban a las 2 y a las 14 (hora argentina), con la copia de afuera"
else
  # cron no lee los archivos con punto en el nombre: el .nuevo no se ejecuta
  # mientras se escribe.
  printf '%s\n' "$LINEA" > "$ARCHIVO.nuevo"
  chmod 644 "$ARCHIVO.nuevo"
  mv "$ARCHIVO.nuevo" "$ARCHIVO"
  echo "    respaldos: quedaron a las 2 y a las 14 (hora argentina), con la copia de afuera"
fi

LIMPIAR="${CONESA_CRON_LIMPIAR:-/etc/cron.d/conesa-limpiar-respaldos}"
LINEA_LIMPIAR="30 8 * * * root $BIN/conesa-limpiar-respaldos >> $LOG 2>&1"
if [ ! -x "$BIN/conesa-limpiar-respaldos" ]; then
  echo "    OJO: falta $BIN/conesa-limpiar-respaldos (lo pone Publicar): los respaldos viejos de Google no se limpian solos"
elif [ "$(cat "$LIMPIAR" 2>/dev/null)" = "$LINEA_LIMPIAR" ]; then
  echo "    limpieza de los respaldos viejos de Google: ya estaba, todos los dias a las 5:30 (hora argentina)"
else
  printf '%s\n' "$LINEA_LIMPIAR" > "$LIMPIAR.nuevo"
  chmod 644 "$LIMPIAR.nuevo"
  mv "$LIMPIAR.nuevo" "$LIMPIAR"
  echo "    limpieza de los respaldos viejos de Google: quedo todos los dias a las 5:30 (hora argentina)"
fi

"$BIN/conesa-pedir-copia" --probar || true
