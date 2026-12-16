#!/usr/bin/env bash
# Le pide a GitHub la copia de la base fuera de Google
# (.github/workflows/respaldo-afuera.yml). En el servidor es
# /usr/local/bin/conesa-pedir-copia y lo corre el cron de los respaldos
# (programar-respaldos.sh), despues de cada respaldo de las 2 y las 14.
#
# POR QUE (16/12/2026)
# La copia tenia que salir sola con el horario de GitHub Actions, y desde el
# 14/12 no salio ni una vez: GitHub no garantiza los horarios y casi no los
# corria (el vigia de cada 10 minutos corria una o dos veces por dia). El
# cron del servidor si es puntual, asi que ahora la pide el servidor.
#
# EL PERMISO
# Un token de GitHub de Damian que solo puede manejar Actions del
# repositorio de la tienda. Vive en /etc/conesa-copia-afuera.token (solo lo
# lee root) y lo deja ahi Publicar, desde el secreto TOKEN_COPIA_AFUERA. A
# curl le llega por la entrada y no en la linea de comandos, asi no se ve con
# ps. Nunca se imprime.
#
#   conesa-pedir-copia            pide la copia (GitHub contesta 204)
#   conesa-pedir-copia --probar   solo mira que GitHub acepte el permiso
#
# Si GitHub no contesta reintenta, tres veces en total. Si rechaza el
# permiso (vencio, se borro) no reintenta. Sale con 1 si no se pudo: el
# vigia avisa por mail si la copia de afuera tiene mas de un dia.

set -uo pipefail

PERMISO="${CONESA_COPIA_PERMISO:-/etc/conesa-copia-afuera.token}"
REPO="damianconesasistema/tiendaconesa"
URL="https://api.github.com/repos/$REPO/actions/workflows/respaldo-afuera.yml"
ESPERA="${CONESA_COPIA_ESPERA:-60}"

ahora() { date '+%F %T'; }

# Para las pruebas (scripts/pruebas/pedir-copia-afuera.test.ts): un curl de
# mentira.
llamar() {
  if [ -n "${CONESA_CURL:-}" ]; then bash "$CONESA_CURL" "$@"; else curl "$@"; fi
}

if [ ! -s "$PERMISO" ]; then
  echo "$(ahora)  copia fuera de Google: NO SE PIDIO, falta el permiso de GitHub ($PERMISO)."
  echo "            Se carga como secreto TOKEN_COPIA_AFUERA en GitHub y se vuelve a publicar."
  exit 1
fi

# printf es de bash: el permiso no aparece como argumento de ningun programa.
encabezado() {
  printf 'header = "Authorization: Bearer %s"\n' "$(tr -d '\r\n' < "$PERMISO")"
}

if [ "${1:-}" = "--probar" ]; then
  cod=$(encabezado | llamar -s -o /dev/null -w '%{http_code}' --max-time 30 -K - \
        -H 'Accept: application/vnd.github+json' "$URL") || cod=000
  if [ "$cod" = 200 ]; then
    echo "    copia fuera de Google: GitHub acepta el permiso"
    exit 0
  fi
  echo "    OJO: copia fuera de Google: GitHub contesto $cod al permiso (TOKEN_COPIA_AFUERA). Hay que crear otro."
  exit 1
fi

for intento in 1 2 3; do
  cod=$(encabezado | llamar -s -o /dev/null -w '%{http_code}' --max-time 30 -K - -X POST \
        -H 'Accept: application/vnd.github+json' \
        -H 'X-GitHub-Api-Version: 2022-11-28' \
        "$URL/dispatches" -d '{"ref":"main"}') || cod=000
  if [ "$cod" = 204 ]; then
    echo "$(ahora)  pedida la copia fuera de Google"
    exit 0
  fi
  # Permiso vencido, borrado o sin acceso: reintentar no lo arregla.
  case "$cod" in 401|403|404|422) break ;; esac
  [ "$intento" -lt 3 ] && sleep "$ESPERA"
done

echo "$(ahora)  AVISO: la copia fuera de Google no se pidio: GitHub contesto $cod."
exit 1
