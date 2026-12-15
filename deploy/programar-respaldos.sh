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
# Si ya esta igual, no toca nada. Si algo falla, avisa y sale con error.

set -euo pipefail

ARCHIVO=/etc/cron.d/conesa-backup
LINEA='0 5,17 * * * root /usr/local/bin/conesa-backup >> /var/log/conesa-backup.log 2>&1'

[ -x /usr/local/bin/conesa-backup ] || { echo "    OJO: falta /usr/local/bin/conesa-backup (lo instala setup-vm.sh)"; exit 1; }

zona=$(cat /etc/timezone 2>/dev/null || timedatectl show -p Timezone --value 2>/dev/null || echo "?")
case "$zona" in
  Etc/UTC|UTC|Etc/Universal) ;;
  *) echo "    OJO: el servidor no esta en UTC ($zona): los horarios de los respaldos no son los de aca." ;;
esac

if [ "$(cat "$ARCHIVO" 2>/dev/null)" = "$LINEA" ]; then
  echo "    respaldos: ya estaban a las 2 y a las 14 (hora argentina)"
else
  # cron no lee los archivos con punto en el nombre: el .nuevo no se ejecuta
  # mientras se escribe.
  printf '%s\n' "$LINEA" > "$ARCHIVO.nuevo"
  chmod 644 "$ARCHIVO.nuevo"
  mv "$ARCHIVO.nuevo" "$ARCHIVO"
  echo "    respaldos: quedaron a las 2 y a las 14 (hora argentina)"
fi
