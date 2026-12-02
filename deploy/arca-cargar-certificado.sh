#!/usr/bin/env bash
# Carga en la tienda el certificado que devolvio ARCA.
#
#   sudo bash arca-cargar-certificado.sh /ruta/al/certificado.crt [sucursal]
#
# Sanitarios CNC (Carlos Nicolas Conesa, punto de venta 12):
#   sudo bash arca-cargar-certificado.sh sanitarioscnc.crt cnc
# Ademas del certificado deja AFIP_CUIT_CNC y AFIP_PTO_VTA_CNC. Desde que
# esta cargado, las facturas A y B de CNC en Punto salen con CAE de ARCA.
#
# La sucursal es el slug del local (bsas, traslasierra). Con sucursal, el
# certificado se guarda aparte y las variables salen con el sufijo del local
# (AFIP_CERT_BSAS, AFIP_KEY_BSAS): son dos contribuyentes distintos y cada
# tienda factura con el suyo. Sin sucursal, como siempre: el de la tienda
# que ya esta facturando.
#
# Antes de guardar nada comprueba que el certificado sea realmente el par de
# la clave privada que tenemos. Es el error mas comun y el mas confuso: si no
# coinciden, ARCA rechaza el login con un mensaje que no explica nada, y uno
# termina buscando el problema en cualquier otro lado.

set -euo pipefail
[ "$(id -u)" = "0" ] || { echo "Correlo con sudo"; exit 1; }

CRT="${1:-}"
SUCURSAL="${2:-}"
ENV=/etc/conesa.env

if [ -n "$SUCURSAL" ]; then
  CLAVE=/etc/conesa.arca.$SUCURSAL.key
  DESTINO=/etc/conesa.arca.$SUCURSAL.crt
  # El sufijo va en mayusculas: AFIP_CERT_BSAS, AFIP_KEY_BSAS.
  SUFIJO=_$(printf '%s' "$SUCURSAL" | tr '[:lower:]-' '[:upper:]_')
else
  CLAVE=/etc/conesa.arca.key
  DESTINO=/etc/conesa.arca.crt
  SUFIJO=""
fi

[ -n "$CRT" ] || { echo "Falta el archivo .crt. Uso: sudo bash $0 certificado.crt"; exit 1; }
[ -f "$CRT" ] || { echo "No existe: $CRT"; exit 1; }
[ -f "$CLAVE" ] || { echo "No esta la clave privada ($CLAVE). Corre primero arca-pedido-certificado.sh"; exit 1; }

grep -q 'BEGIN CERTIFICATE' "$CRT" || {
  echo "Eso no parece un certificado. Tiene que empezar con -----BEGIN CERTIFICATE-----"
  exit 1
}

# El certificado y la clave son par solo si la parte publica coincide.
HC=$(openssl x509 -in "$CRT" -noout -modulus | openssl md5)
HK=$(openssl rsa -in "$CLAVE" -noout -modulus 2>/dev/null | openssl md5)
if [ "$HC" != "$HK" ]; then
  echo "El certificado NO corresponde a la clave privada de este servidor."
  echo "Suele pasar cuando se sube a ARCA un pedido viejo, o cuando se"
  echo "genero la clave de nuevo despues de pedir el certificado."
  echo "Volve a correr arca-pedido-certificado.sh y subi ESE pedido."
  exit 1
fi

VENCE=$(openssl x509 -in "$CRT" -noout -enddate | cut -d= -f2)
SUJETO=$(openssl x509 -in "$CRT" -noout -subject | sed 's/^subject= *//')

# CNC: el certificado tiene que ser del CUIT de Carlos Nicolas. Uno de otro
# contribuyente facturaria con el CUIT equivocado.
if [ "$SUCURSAL" = "cnc" ] && ! printf '%s' "$SUJETO" | grep -q "20102997752"; then
  echo "Ese certificado no es del CUIT de Carlos Nicolas Conesa (20102997752): $SUJETO"
  echo "No se cargo nada."
  exit 1
fi

install -m 600 "$CRT" "$DESTINO"

fijar() {
  local clave=$1 valor=$2
  if grep -q "^$clave=" "$ENV"; then
    sed -i "s|^$clave=.*|$clave=$valor|" "$ENV"
  else
    printf '%s=%s\n' "$clave" "$valor" >> "$ENV"
  fi
}

fijar "AFIP_CERT$SUFIJO" "$(base64 -w0 "$DESTINO")"
fijar "AFIP_KEY$SUFIJO"  "$(base64 -w0 "$CLAVE")"
# V.0.12.02: CNC factura con el CUIT de Carlos Nicolas y el punto de venta
# 12 (src/lib/punto-arca.ts compara los dos antes de pedir el CAE).
if [ "$SUCURSAL" = "cnc" ]; then
  fijar "AFIP_CUIT_CNC" "20102997752"
  fijar "AFIP_PTO_VTA_CNC" "12"
fi

cat <<FIN

Certificado cargado.
  sujeto:    $SUJETO
  vence:     $VENCE
  archivo:   $DESTINO
  variables: AFIP_CERT$SUFIJO y AFIP_KEY$SUFIJO
  ambiente actual: ${AFIP_ENV:-homologacion}

Para que la tienda lo tome, reiniciala (corta unos segundos):
  sudo systemctl restart "\$(bash /opt/conesa/deploy/cambiar-version.sh --servicio)"

En homologacion los comprobantes NO tienen validez fiscal: sirven para
probar y nada mas. Recien cuando una prueba salga bien conviene pasar
AFIP_ENV a produccion, con el certificado de produccion (es otro).
FIN
