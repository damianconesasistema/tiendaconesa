#!/usr/bin/env bash
# Borra del deposito de Google (gs://$BUCKET) los respaldos viejos de la base.
# Publicar lo pone en /usr/local/bin/conesa-limpiar-respaldos.
#
#   conesa-limpiar-respaldos            borra
#   conesa-limpiar-respaldos --probar   solo dice que borraria
#
# 29/12/2026: en Google no se borraba nunca nada. Entre los dos respaldos por
# dia y el de antes de cada publicacion sumaban unos 20 GB por mes, y desde el
# 27/01/2027 eso se paga. Damian: "Si, armala".
#
# Que queda: TODOS los de los ultimos 30 dias y el ULTIMO de cada mes
# anterior. El resto se borra. Google guarda lo borrado 7 dias mas por si hay
# que recuperarlo (consola -> deposito -> Proteccion).
#
# No borra ninguno si no puede leer el deposito o si no hay un respaldo de los
# ultimos 2 dias: si los respaldos dejaron de salir, los viejos hacen falta.
# Solo mira los que se llaman conesa-AAAA-MM-DD_HHMM.sql.gz; la fecha es la
# del nombre (hora UTC, la del servidor).
#
# CONESA_GCLOUD, CONESA_ENV y CONESA_AHORA son para las pruebas
# (scripts/pruebas/limpiar-respaldos.test.ts).

set -euo pipefail
export LC_ALL=C PATH="$PATH:/usr/local/bin:/snap/bin"
# La maquina es chica: gcloud de a poco, para no sacarle memoria a la tienda.
export CLOUDSDK_STORAGE_PROCESS_COUNT=1 CLOUDSDK_STORAGE_THREAD_COUNT=4

DIAS=30
PROBAR=no
[ "${1:-}" = "--probar" ] && PROBAR=si
GCLOUD="${CONESA_GCLOUD:-gcloud}"
ENV_CONESA="${CONESA_ENV:-/etc/conesa.env}"

decir() { echo "    $*"; }

# Del archivo de claves se saca solo el nombre del deposito.
BUCKET=""
if [ -f "$ENV_CONESA" ]; then
  # shellcheck disable=SC1090
  BUCKET=$(set +u; . "$ENV_CONESA" >/dev/null 2>&1; printf '%s' "${BUCKET:-}")
fi
if [ -z "$BUCKET" ] || ! command -v "$GCLOUD" >/dev/null 2>&1; then
  decir "respaldos en Google: sin deposito configurado o sin gcloud. NO BORRO NADA."
  exit 1
fi

T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT

# "AAAA-MM-DD_HHMM TAMANO nombre", en orden. De "  TAMANO  FECHA  gs://...".
listar() {
  "$GCLOUD" storage ls -l "gs://$BUCKET/" > "$T/crudo" 2>/dev/null || return 1
  awk '$1 ~ /^[0-9]+$/ && $NF ~ /\/conesa-[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]_[0-9][0-9][0-9][0-9]\.sql\.gz$/ {
    n = $NF; sub(/^.*\//, "", n); print substr(n, 8, 15), $1, n
  }' "$T/crudo" | sort > "$1"
  [ -s "$1" ]
}
gb() { awk '{ s += $2 } END { printf "%.1f GB", s / 1000000000 }' "$1"; }
cuantos() { awk 'END { print NR }' "$1"; }

if ! listar "$T/hay"; then
  decir "respaldos en Google: no pude leer el deposito, o esta vacio. NO BORRO NADA."
  exit 1
fi

ahora=$(date -u -d "${CONESA_AHORA:-now}" +%s)
corte=$(date -u -d "@$((ahora - DIAS * 86400))" +%Y-%m-%d_%H%M)
fresco=$(date -u -d "@$((ahora - 2 * 86400))" +%Y-%m-%d_%H%M)
ultimo=$(tail -1 "$T/hay" | cut -d' ' -f1)
if [[ "$ultimo" < "$fresco" ]]; then
  decir "respaldos en Google: el ultimo es del $ultimo, de hace mas de 2 dias. NO BORRO NADA."
  exit 1
fi

# De cada mes queda el ultimo entero: si salio cortado (menos de la mitad del
# mas grande de ese mes), el anterior.
awk -v corte="$corte" -v mensuales="$T/mensuales" '
  { clave[NR] = $1; tam[NR] = $2 + 0; todo[NR] = $0; m = substr($1, 1, 7)
    if (tam[NR] > mayor[m]) mayor[m] = tam[NR] }
  END {
    for (i = 1; i <= NR; i++) { m = substr(clave[i], 1, 7); if (tam[i] * 2 >= mayor[m]) queda[m] = i }
    for (i = 1; i <= NR; i++) {
      if (clave[i] >= corte) continue
      if (queda[substr(clave[i], 1, 7)] == i) print todo[i] > mensuales
      else print todo[i]
    }
  }' "$T/hay" > "$T/borrar"
touch "$T/mensuales"

decir "respaldos en Google: $(cuantos "$T/hay") ($(gb "$T/hay")), del $(head -1 "$T/hay" | cut -d' ' -f1) al $ultimo"
decir "el que queda de cada mes anterior: $(cut -d' ' -f1 "$T/mensuales" | tr '\n' ' ')"

n=$(cuantos "$T/borrar")
if [ "$n" -eq 0 ]; then
  decir "nada para borrar (se borran los de antes del $corte)"
  exit 0
fi
if [ "$PROBAR" = si ]; then
  decir "PRUEBA, no borro nada: se borrarian $n ($(gb "$T/borrar")), del $(head -1 "$T/borrar" | cut -d' ' -f1) al $(tail -1 "$T/borrar" | cut -d' ' -f1)"
  exit 0
fi

cut -d' ' -f3 "$T/borrar" | sed "s#^#gs://$BUCKET/#" > "$T/rutas"
"$GCLOUD" storage rm --quiet --read-paths-from-stdin < "$T/rutas" >/dev/null 2>&1 || true

# Lo que vale es lo que quedo en el deposito, no lo que contesto gcloud.
if ! listar "$T/queda"; then
  decir "AVISO: despues de borrar no pude volver a leer el deposito."
  exit 1
fi
sobran=$(cut -d' ' -f3 "$T/queda" | grep -c -x -F -f <(cut -d' ' -f3 "$T/borrar") || true)
decir "borrados $((n - sobran)) de $n. Quedan $(cuantos "$T/queda") ($(gb "$T/queda"))"
if [ "$sobran" -gt 0 ]; then
  decir "AVISO: Google no borro $sobran. Se vuelve a intentar la proxima vez."
  exit 1
fi
