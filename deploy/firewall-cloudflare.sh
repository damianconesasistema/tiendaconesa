#!/usr/bin/env bash
# Que a la tienda se entre solo por Cloudflare (V.0.12.106).
#
# POR QUE
# Hasta el 14/12/2026 el servidor contestaba tambien directo por su IP
# (136.71.13.107) en los puertos 80 y 443, salteando Cloudflare. Asi la
# proteccion de Cloudflare no servia de nada, y ademas cualquiera podia
# inventarse la cabecera CF-Connecting-IP, que es la que usa el freno de
# contraseñas para saber desde donde se prueba (src/lib/freno-ingreso.ts).
# Con esto, a 80 y 443 solo entran las direcciones de Cloudflare. El 22 (SSH,
# por donde publica GitHub) no se toca.
#
#   sudo bash firewall-cloudflare.sh probar   -> lo pone, y si nadie lo fija
#                                                 se saca solo en 10 minutos
#   sudo bash firewall-cloudflare.sh fijar    -> queda puesto, tambien al reiniciar
#   sudo bash firewall-cloudflare.sh quitar   -> lo saca y no vuelve al reiniciar
#   sudo bash firewall-cloudflare.sh estado
#   bash firewall-cloudflare.sh reglas        -> muestra las reglas, no toca nada
#
# Lo corre .github/workflows/firewall.yml: "probar", despues mira desde afuera
# que la tienda conteste por Cloudflare y que por la IP no, y recien ahi
# "fijar". Si la tienda no contesta, "quitar". Y si esa prueba no llega a
# terminar (se corta GitHub, se corta la red), a los 10 minutos se saca solo:
# mejor abierto como antes que la tienda caida.
#
# Usa nftables con una tabla propia (inet conesa_cloudflare): no toca ninguna
# otra regla del servidor, y sacarla es borrar esa tabla.

set -euo pipefail

TABLA="conesa_cloudflare"
REGLAS="${CONESA_FW_REGLAS:-/etc/conesa-firewall.nft}"
UNIDAD="${CONESA_FW_UNIDAD:-/etc/systemd/system/conesa-firewall.service}"
COPIA="/usr/local/sbin/conesa-firewall"
DESHACER="conesa-firewall-deshacer"
URL4="${CONESA_CF_V4_URL:-https://www.cloudflare.com/ips-v4}"
URL6="${CONESA_CF_V6_URL:-https://www.cloudflare.com/ips-v6}"

# La lista publicada por Cloudflare el 14/12/2026. Se usa si la de internet
# no se puede bajar o no tiene forma de lista.
V4_FIJAS="173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 141.101.64.0/18
108.162.192.0/18 190.93.240.0/20 188.114.96.0/20 197.234.240.0/22 198.41.128.0/17
162.158.0.0/15 104.16.0.0/13 104.24.0.0/14 172.64.0.0/13 131.0.72.0/22"
V6_FIJAS="2400:cb00::/32 2606:4700::/32 2803:f800::/32 2405:b500::/32 2405:8100::/32
2a06:98c0::/29 2c0f:f248::/32"

# bajar URL REGEX MINIMO FIJAS -> una direccion por linea
bajar() {
  local url="$1" forma="$2" minimo="$3" fijas="$4" texto lineas
  texto=$(curl -fsS -m 15 "$url" 2>/dev/null || true)
  lineas=$(printf '%s\n' "$texto" | tr -d '\r' | sed '/^[[:space:]]*$/d')
  if [ -n "$lineas" ] && ! printf '%s\n' "$lineas" | grep -qvE "$forma" &&
     [ "$(printf '%s\n' "$lineas" | grep -c .)" -ge "$minimo" ]; then
    printf '%s\n' "$lineas"
  else
    echo "   (no pude bajar la lista de $url: uso la guardada)" >&2
    printf '%s\n' $fijas
  fi
}

reglas() {
  local v4 v6
  v4=$(bajar "$URL4" '^[0-9]{1,3}(\.[0-9]{1,3}){3}/[0-9]{1,2}$' 10 "$V4_FIJAS" | paste -sd, -)
  v6=$(bajar "$URL6" '^[0-9a-fA-F:]+/[0-9]{1,3}$' 4 "$V6_FIJAS" | paste -sd, -)
  cat <<FIN
# Lo escribe deploy/firewall-cloudflare.sh. A la web (80 y 443) entra solo
# Cloudflare; el resto de los puertos no se toca.
table inet $TABLA
delete table inet $TABLA
table inet $TABLA {
  set cloudflare4 {
    type ipv4_addr
    flags interval
    auto-merge
    elements = { $v4 }
  }
  set cloudflare6 {
    type ipv6_addr
    flags interval
    auto-merge
    elements = { $v6 }
  }
  chain entrada {
    type filter hook input priority -10; policy accept;
    iif "lo" accept
    tcp dport { 80, 443 } ip saddr @cloudflare4 accept
    tcp dport { 80, 443 } ip6 saddr @cloudflare6 accept
    tcp dport { 80, 443 } drop
  }
}
FIN
}

raiz() { [ "$(id -u)" = "0" ] || { echo "Correlo con sudo"; exit 1; }; }

nft_listo() {
  command -v nft >/dev/null 2>&1 && return 0
  echo "== Instalando nftables..."
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nftables >/dev/null
  command -v nft >/dev/null 2>&1
}

cancelar_deshacer() {
  systemctl stop "$DESHACER.timer" "$DESHACER.service" >/dev/null 2>&1 || true
  systemctl reset-failed "$DESHACER.timer" "$DESHACER.service" >/dev/null 2>&1 || true
}

puesto() { nft list table inet "$TABLA" >/dev/null 2>&1; }

case "${1:-}" in
  reglas)
    reglas
    ;;

  probar)
    raiz
    nft_listo || { echo "No pude instalar nftables"; exit 1; }
    install -m 755 "$0" "$COPIA"
    nuevo=$(mktemp)
    reglas > "$nuevo"
    if ! nft -c -f "$nuevo"; then rm -f "$nuevo"; echo "nftables no acepta las reglas: no se puso nada"; exit 1; fi
    install -m 644 "$nuevo" "$REGLAS"; rm -f "$nuevo"
    cancelar_deshacer
    # La red de seguridad va ANTES de poner las reglas.
    systemd-run --quiet --unit="$DESHACER" --on-active=600 "$COPIA" quitar
    nft -f "$REGLAS"
    echo "Puesto: a 80 y 443 entra solo Cloudflare."
    echo "Si nadie corre 'fijar', se saca solo en 10 minutos."
    ;;

  fijar)
    raiz
    puesto || { echo "No esta puesto: primero 'probar'"; exit 1; }
    nftbin=$(command -v nft)
    cat > "$UNIDAD" <<FIN
# Lo escribe deploy/firewall-cloudflare.sh: a la web entra solo Cloudflare.
[Unit]
Description=Conesa: a 80 y 443 entra solo Cloudflare
Wants=network-pre.target
Before=network-pre.target nginx.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=$nftbin -f $REGLAS
ExecStop=-$nftbin delete table inet $TABLA

[Install]
WantedBy=multi-user.target
FIN
    systemctl daemon-reload
    systemctl enable --quiet conesa-firewall.service
    # Que systemd lo cuente como andando (ya esta puesto: no lo repite).
    systemctl start conesa-firewall.service
    cancelar_deshacer
    echo "Fijado: queda puesto, tambien despues de reiniciar el servidor."
    ;;

  quitar)
    raiz
    cancelar_deshacer
    if [ -f "$UNIDAD" ]; then
      systemctl disable --quiet conesa-firewall.service 2>/dev/null || true
      rm -f "$UNIDAD"
      systemctl daemon-reload
    fi
    nft delete table inet "$TABLA" 2>/dev/null || true
    echo "Sacado: el servidor contesta otra vez a cualquiera en 80 y 443."
    ;;

  estado)
    if puesto; then echo "PUESTO: a 80 y 443 entra solo Cloudflare."; else echo "NO ESTA PUESTO: el servidor contesta a cualquiera en 80 y 443."; fi
    if systemctl is-enabled --quiet conesa-firewall.service 2>/dev/null; then echo "Fijado: vuelve solo al reiniciar."; else echo "No esta fijado para el reinicio."; fi
    if systemctl is-active --quiet "$DESHACER.timer" 2>/dev/null; then echo "Hay una prueba en curso: se saca sola si nadie la fija."; fi
    ;;

  *)
    echo "Uso: $0 probar | fijar | quitar | estado | reglas"; exit 1
    ;;
esac
