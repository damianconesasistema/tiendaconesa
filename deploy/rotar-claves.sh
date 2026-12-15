#!/usr/bin/env bash
# Cambia las claves de /etc/conesa.env SIN QUE APAREZCAN EN PANTALLA.
#
#   sudo bash /opt/conesa/deploy/rotar-claves.sh
#
# Por que existe (V.0.11.304). El 7/11/2026 el archivo entero quedo a la vista
# en una captura, y antes habia pasado por el incidente de Railway del
# 21/10/2026. Damian, 28/11/2026: "necesito que sea seguro el sistema".
#
# Que hace, de a una y preguntando antes de cada cosa:
#   1. Guarda una copia del archivo como esta (solo root la lee).
#   2. Panel: contrasena de admin y secreto de sesion NUEVOS, al azar. La
#      contrasena queda en /etc/conesa.admin-pass (sudo cat para verla).
#      Cierra todas las sesiones abiertas: hay que volver a entrar.
#   3. Base de datos: contrasena nueva para el usuario de Postgres y la misma
#      en DATABASE_URL.
#   4. Mercado Pago, Resend y Gemini: se PEGA la clave nueva (sacada del panel
#      de cada uno). No se ve al pegarla. Antes de guardarla se prueba contra
#      el servicio: si no anda, no se guarda y queda la de antes.
#   5. DEMO_PASSWORD: ya no la usa nada (Punto entra con usuarios desde el
#      19/11/2026). Se saca.
#   6. Reinicia la tienda UNA vez y espera que conteste. Si no contesta,
#      vuelve TODO atras (archivo y contrasena de la base) y la reinicia.
#
# SIN TERMINAL (V.0.12.106): con CONESA_PEDIDO=<archivo> no pregunta nada.
# Las respuestas salen de ese archivo, una por linea: "sesiones=s", "base=s",
# "panel=s", y las claves nuevas como "MP_ACCESS_TOKEN=...". Lo usa
# .github/workflows/claves.yml. Lo que imprime queda en un registro publico
# (el repositorio es publico): nunca muestra una clave, ni la cuenta de Mercado
# Pago. Sin nadie que mire la cuenta, un token nuevo de Mercado Pago se guarda
# solo si es de la MISMA cuenta que el de ahora.
#
# Lo que NO hace: la clave de ARCA (AFIP_KEY). Esa necesita un certificado
# nuevo de ARCA con la clave fiscal; va aparte, con los scripts arca-*.sh.
#
# Ningun valor pasa por la linea de comandos ni por el historial: las claves
# nuevas se generan o se leen aca adentro, y a curl le llegan por archivo.

set -uo pipefail

# Los caminos se pueden cambiar solo para probar este script en otra maquina.
ENV="${CONESA_ENV:-/etc/conesa.env}"
DIR="${CONESA_DIR:-/opt/conesa}"
PASE="${CONESA_ADMIN_PASS:-/etc/conesa.admin-pass}"
COPIAS="${CONESA_COPIAS:-/root}"
PROBAR="${CONESA_PROBAR:-}"   # 1 = no toca Postgres ni systemd ni internet
ENTRADA="${CONESA_ENTRADA:-/dev/tty}"   # de donde lee las respuestas
PEDIDO="${CONESA_PEDIDO:-}"             # sin terminal: las respuestas de un archivo
# El python que de verdad corre (en Windows "python3" puede ser un atajo vacio).
PY=""; for c in python3 python; do "$c" -c 'print(1)' >/dev/null 2>&1 && { PY=$c; break; }; done
[ -n "$PY" ] || { echo "Falta python3"; exit 1; }

[ "$(id -u)" = "0" ] || [ -n "$PROBAR" ] || { echo "Correlo con sudo"; exit 1; }
[ -f "$ENV" ] || { echo "No encuentro $ENV"; exit 1; }
umask 077
[ -n "$PEDIDO" ] && { [ -f "$PEDIDO" ] || { echo "No encuentro el pedido $PEDIDO"; exit 1; }; }
[ -n "$PEDIDO" ] || exec 3< "$ENTRADA"

hora=$(date +%Y%m%d-%H%M%S)
COPIA="$COPIAS/conesa.env.antes-de-rotar-$hora"
cp -p "$ENV" "$COPIA"
chmod 600 "$COPIA"

NUEVO=$(mktemp)
cp "$ENV" "$NUEVO"
TMPS=("$NUEVO")
limpiar() { for f in "${TMPS[@]}"; do [ -f "$f" ] && { shred -u "$f" 2>/dev/null || rm -f "$f"; }; done; }
trap limpiar EXIT

hay() { grep -q "^$1=" "$NUEVO"; }
valor() { grep "^$1=" "$NUEVO" | head -1 | cut -d= -f2-; }
poner() { # poner VARIABLE VALOR  (sin sed: el valor puede traer cualquier signo)
  local t; t=$(mktemp); TMPS+=("$t")
  grep -v "^$1=" "$NUEVO" > "$t"
  printf '%s=%s\n' "$1" "$2" >> "$t"
  cat "$t" > "$NUEVO"
}
sacar() { local t; t=$(mktemp); TMPS+=("$t"); grep -v "^$1=" "$NUEVO" > "$t"; cat "$t" > "$NUEVO"; }
al_azar() { openssl rand -base64 64 | tr -dc 'A-Za-z0-9' | head -c "$1"; }
# Lo que dice el pedido para ETIQUETA (vacio si no dice nada).
del_pedido() { grep -m1 "^$1=" "$PEDIDO" 2>/dev/null | cut -d= -f2- || true; }
si() { # si ETIQUETA "pregunta"
  if [ -n "$PEDIDO" ]; then [ "$(del_pedido "$1")" = "s" ]; return; fi
  local r=""; read -r -u 3 -p "$2 [s/N] " r; [[ "$r" =~ ^[sS] ]]
}
pegar() { # pegar ETIQUETA "texto" -> la clave en $PEGADA (vacia = no cambiar)
  PEGADA=""
  if [ -n "$PEDIDO" ]; then
    PEGADA=$(del_pedido "$1")
  else
    read -r -s -u 3 -p "$2 (pegala y Enter; Enter solo = dejar la de ahora): " PEGADA
    echo
  fi
  PEGADA=$(printf '%s' "$PEGADA" | tr -d '[:space:]')
}
# curl con la clave en una cabecera que viaja por archivo (no queda en `ps`).
# Corre en este mismo shell (no adentro de $(...)): deja el codigo en COD y la
# respuesta en CUERPO, y el archivo con la clave queda vacio al terminar.
CAB_F=$(mktemp); CUERPO_F=$(mktemp); TMPS+=("$CAB_F" "$CUERPO_F")
consultar() { # consultar URL "Cabecera: valor"
  printf '%s\n' "$2" > "$CAB_F"
  COD=$(curl -s -m 20 -o "$CUERPO_F" -w '%{http_code}' -H @"$CAB_F" "$1" || echo 000)
  : > "$CAB_F"
  CUERPO=$(cat "$CUERPO_F")
}
# El motivo que da el servicio cuando no acepta (nunca trae la clave).
motivo() {
  printf '%s' "$CUERPO" | "$PY" -c 'import sys,json
try:
  d=json.load(sys.stdin)
  e=d.get("error")
  m=(e.get("message") if isinstance(e,dict) else None) or d.get("message") or e or ""
  print(str(m)[:160])
except Exception: print("")' 2>/dev/null
}

cambios=()
VIEJA_BASE=""; NUEVA_BASE=""; ROL_BASE=""

echo
echo "== Copia de como estaba: $COPIA"
echo "== Variables que hay (solo los nombres):"
grep -oE '^[A-Z0-9_]+=' "$NUEVO" | tr -d '=' | tr '\n' ' '; echo; echo

# ------------------------------------------------------------- 2. SESIONES
# Con el secreto viejo cualquiera se puede fabricar una sesion de admin.
# Tambien firma los links de comprobantes que se mandan a los clientes: los
# mandados antes dejan de abrir (se vuelven a mandar desde Punto).
if si sesiones "¿Secreto de sesión nuevo? (todos vuelven a entrar, y los links de comprobantes ya mandados dejan de abrir)"; then
  poner ADMIN_COOKIE_SECRET "$(al_azar 48)"
  cambios+=("sesiones")
  echo "   listo (se guarda al final)"
fi

# ---------------------------------------------------------------- 2b. PANEL
# Desde V.0.12.106 admin cambia su contrasena en el panel (Usuarios) y esa
# manda: la de aca queda solo de repuesto.
if si panel "¿Contraseña de admin del servidor nueva, al azar? (la del panel, si la cambiaron ahí, sigue mandando)"; then
  poner ADMIN_PASSWORD "$(al_azar 20)"
  cambios+=("panel")
  echo "   listo (se guarda al final)"
fi

# ----------------------------------------------------------------- 3. BASE
URL=$(valor DATABASE_URL)
# setup-vm.sh la escribe entre comillas: sin sacarlas, no se reconocia la
# direccion y la contraseña de la base nunca se cambiaba (14/12/2026).
URL="${URL#\"}"; URL="${URL%\"}"
if [[ "$URL" =~ ^(postgres(ql)?://)([^:@/]+):([^@]*)@(.*)$ ]]; then
  # Se guardan antes de preguntar: "si" usa =~ y pisa BASH_REMATCH.
  u_ini="${BASH_REMATCH[1]}"; u_rol="${BASH_REMATCH[3]}"; u_clave="${BASH_REMATCH[4]}"; u_resto="${BASH_REMATCH[5]}"
  if si base "¿Contraseña nueva para la base de datos (usuario $u_rol)?"; then
    ROL_BASE="$u_rol"
    VIEJA_BASE=$(printf '%s' "$u_clave" | "$PY" -c 'import sys,urllib.parse;print(urllib.parse.unquote(sys.stdin.read()),end="")')
    NUEVA_BASE=$(al_azar 32)
    poner DATABASE_URL "${u_ini}${ROL_BASE}:${NUEVA_BASE}@${u_resto}"
    cambios+=("base")
    echo "   listo (se cambia al final, junto con el reinicio)"
  fi
else
  echo "   (DATABASE_URL no tiene contraseña adentro: la base no se toca)"
fi

# ------------------------------------------------------- 4. MERCADO PAGO
for VAR in $(grep -oE '^MP_ACCESS_TOKEN[A-Z0-9_]*=' "$NUEVO" | tr -d '='); do
  echo
  echo "-- $VAR"
  pegar "$VAR" "   Token NUEVO de producción (APP_USR-...)"
  [ -z "$PEGADA" ] && { echo "   queda el de ahora"; continue; }
  if [[ ! "$PEGADA" =~ ^APP_USR- ]]; then echo "   eso no es un token de producción (empieza con APP_USR-): no se guarda"; continue; fi
  # La Public Key tambien empieza con APP_USR-, pero sigue con letras y
  # guiones (APP_USR-1a2b3c4d-...). El Access Token sigue con numeros.
  if [[ "$PEGADA" =~ ^APP_USR-[0-9a-f]{8}-[0-9a-f]{4}- ]]; then echo "   esa es la Public Key: hace falta el Access Token (el otro, más largo). No se guarda"; continue; fi
  if [ -n "$PROBAR" ]; then COD="${CONESA_PROBAR_COD:-200}"; CUERPO='{"id":1,"nickname":"PRUEBA","message":"invalid access token"}'
  else consultar "https://api.mercadopago.com/users/me" "Authorization: Bearer $PEGADA"; fi
  cod=$COD
  if [ "$cod" != "200" ]; then echo "   Mercado Pago no lo acepta (código $cod: $(motivo)): no se guarda"; continue; fi
  if [ -n "$PEDIDO" ]; then
    # Sin nadie que mire: tiene que ser la misma cuenta que la del token de
    # ahora (el numero del final del token es el de la cuenta). No se imprime.
    nueva_id=$(printf '%s' "$CUERPO" | "$PY" -c 'import sys,json;print(json.load(sys.stdin).get("id",""))' 2>/dev/null)
    vieja_id=$(valor "$VAR" | tr -d '"' | grep -oE '[0-9]+$' || true)
    if [ -n "$vieja_id" ] && [ "$vieja_id" = "$nueva_id" ]; then
      poner "$VAR" "$PEGADA"; cambios+=("$VAR"); echo "   Mercado Pago lo acepta y es la misma cuenta que la de ahora"
    else
      echo "   Mercado Pago lo acepta, pero NO es la misma cuenta que la de ahora (o no se puede saber): no se guarda"
    fi
    continue
  fi
  cuenta=$(printf '%s' "$CUERPO" | "$PY" -c 'import sys,json;d=json.load(sys.stdin);print(d.get("nickname","?"),"- cuenta",d.get("id","?"))' 2>/dev/null)
  echo "   Mercado Pago lo acepta: $cuenta"
  if si mp_cuenta "   ¿Es la cuenta que corresponde a $VAR?"; then poner "$VAR" "$PEGADA"; cambios+=("$VAR"); fi
done

# --------------------------------------------------------------- RESEND
if hay RESEND_API_KEY; then
  echo; echo "-- RESEND_API_KEY (mails)"
  pegar RESEND_API_KEY "   Clave NUEVA de Resend (re_...)"
  if [ -n "$PEGADA" ]; then
    if [ -n "$PROBAR" ]; then COD="${CONESA_PROBAR_COD:-200}"; CUERPO='{"statusCode":401,"name":"restricted_api_key","message":"This API key is restricted to only send emails"}'
    else consultar "https://api.resend.com/domains" "Authorization: Bearer $PEGADA"; fi
    cod=$COD
    # Una clave "solo para enviar" contesta restricted_api_key a esta
    # consulta: es una clave buena.
    if [ "$cod" = "200" ] || printf '%s' "$CUERPO" | grep -q restricted_api_key; then
      poner RESEND_API_KEY "$PEGADA"; cambios+=("RESEND_API_KEY"); echo "   Resend la acepta"
    else echo "   Resend no la acepta (código $cod: $(motivo)): no se guarda"; fi
  else echo "   queda la de ahora"; fi
fi

# --------------------------------------------------------------- GEMINI
if hay GEMINI_API_KEY; then
  echo; echo "-- GEMINI_API_KEY (leer fotos y facturas)"
  pegar GEMINI_API_KEY "   Clave NUEVA de Gemini (AIza...)"
  if [ -n "$PEGADA" ]; then
    if [ -n "$PROBAR" ]; then COD="${CONESA_PROBAR_COD:-200}"; CUERPO='{"error":{"message":"API key not valid"}}'
    else consultar "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1" "x-goog-api-key: $PEGADA"; fi
    cod=$COD
    if [ "$cod" = "200" ]; then poner GEMINI_API_KEY "$PEGADA"; cambios+=("GEMINI_API_KEY"); echo "   Google la acepta"
    else echo "   Google no la acepta (código $cod: $(motivo)). Si la acabás de crear, esperá un minuto y corré el script de nuevo. No se guarda"; fi
  else echo "   queda la de ahora"; fi
fi

# ----------------------------------------------------------- 5. DEMO
if hay DEMO_PASSWORD; then sacar DEMO_PASSWORD; cambios+=("sin DEMO_PASSWORD"); fi

echo
if [ ${#cambios[@]} -eq 0 ]; then echo "No se cambió nada."; rm -f "$COPIA"; exit 0; fi
echo "== Se va a guardar: ${cambios[*]}"
si guardar "¿Guardo y reinicio la tienda? (corta unos 10 segundos)" || { echo "No se guardó nada. Todo queda como estaba."; rm -f "$COPIA"; exit 0; }

# ------------------------------------------------------- 6. GUARDAR
rol_clave() { # rol_clave ROL CLAVE: cambia la contrasena del usuario de Postgres
  [ -n "$PROBAR" ] && { echo "   (prueba) ALTER ROLE $1"; return 0; }
  local q; q=$(printf '%s' "$2" | sed "s/'/''/g")
  printf "ALTER ROLE \"%s\" PASSWORD '%s';\n" "$1" "$q" | su postgres -c "psql -q -v ON_ERROR_STOP=1" >/dev/null
}
reiniciar_y_esperar() {
  [ -n "$PROBAR" ] && { echo "   (prueba) reinicio"; [ "${CONESA_PROBAR_FALLA:-}" = "1" ] && return 1; return 0; }
  local svc puerto i cod
  svc=$(bash "$DIR/deploy/cambiar-version.sh" --servicio)
  puerto=$(bash "$DIR/deploy/cambiar-version.sh" --puerto)
  systemctl restart "$svc"
  for i in $(seq 1 60); do
    sleep 2
    cod=$(curl -s -o /dev/null -m 5 -w '%{http_code}' "http://127.0.0.1:$puerto/" || true)
    [[ "$cod" =~ ^(200|301|302|307|308)$ ]] && return 0
  done
  return 1
}

install -m 600 "$NUEVO" "$ENV"
if [ -n "$NUEVA_BASE" ] && ! rol_clave "$ROL_BASE" "$NUEVA_BASE"; then
  echo "No pude cambiar la contraseña de la base: vuelvo el archivo como estaba."
  install -m 600 "$COPIA" "$ENV"; exit 1
fi

echo "== Reiniciando la tienda..."
if reiniciar_y_esperar; then
  if [[ " ${cambios[*]} " == *" panel "* ]]; then
    printf '%s\n' "$(grep '^ADMIN_PASSWORD=' "$ENV" | cut -d= -f2-)" > "$PASE"; chmod 600 "$PASE"
  fi
  echo
  echo "LISTO. La tienda contesta con las claves nuevas: ${cambios[*]}"
  [[ " ${cambios[*]} " == *" panel "* ]] && echo "  Contraseña nueva de admin:  sudo cat $PASE   (no la saques en captura ni la pegues en un chat)"
  if [ -n "$PEDIDO" ]; then
    # Sin terminal nadie la va a borrar a mano, y tiene las claves viejas.
    shred -u "$COPIA" 2>/dev/null || rm -f "$COPIA"
    echo "  La copia con las claves viejas ya se borró."
  else
    echo "  La copia de antes tiene las claves VIEJAS. Cuando confirmes que todo anda, borrala:"
    echo "    sudo shred -u $COPIA"
  fi
  exit 0
fi

echo
echo "LA TIENDA NO CONTESTÓ. Vuelvo todo atrás..."
install -m 600 "$COPIA" "$ENV"
[ -n "$NUEVA_BASE" ] && rol_clave "$ROL_BASE" "$VIEJA_BASE"
if reiniciar_y_esperar; then echo "Quedó como estaba y la tienda contesta. No se cambió nada."
else echo "OJO: tampoco contesta con lo de antes. Mirá:  journalctl -t conesa -n 50"; fi
exit 1
