#!/usr/bin/env bash
# As senhas internas do iTiger, criptografadas no disco (docs/secrets.md).
#
#   segredos.sh guardar [novo]  criptografa as senhas do .env ("novo": cria as que faltam)
#   segredos.sh abrir           abre as senhas na memória, em /run; roda ao ligar, antes do Docker
#   segredos.sh limpar          tira do .env as senhas já criptografadas
#   segredos.sh mostrar NOME    mostra uma senha
#
# The key is this machine's own (systemd-creds --with-key=host): the files open
# only here, for root, and with nobody there to type a password after a power cut.
set -euo pipefail
umask 077
# Without the notice, at each password, that the disk itself is not encrypted.
export SYSTEMD_LOG_LEVEL=err

DIR=${ITIGER_DIR:-/opt/itiger}
RUN=/run/itiger-segredos
NAMES="DB_PASSWORD REDIS_PASSWORD INFLUXDB_TOKEN INFLUXDB_ADMIN_PASSWORD JWT_SECRET ENCRYPTION_KEY ENCRYPTION_KEY_PREVIOUS"

cred() { echo "$DIR/segredos/$1.cred"; }
decrypt() { systemd-creds decrypt --name="$1" "$(cred "$1")" -; }

# A name's value in .env, or nothing. Fails on one written in a way only Compose
# reads right (an escape, a variable), rather than store something else.
from_env() {
  local line v
  line=$(grep -E "^[[:space:]]*(export[[:space:]]+)?$1[[:space:]]*=" "$DIR/.env" | tail -n 1) || return 0
  v=${line#*=}
  v=$(printf %s "$v" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')
  case $v in
    \"*\") v=${v#\"}; v=${v%\"} ;;
    \'*\') v=${v#\'}; v=${v%\'} ;;
  esac
  case $v in *[\\\$\"\'\`\#]*|*[[:space:]]*) echo "não foi possível ler $1 no .env: use só letras, números e - _ . / + =" >&2; return 1 ;; esac
  printf %s "$v"
}

# What the compose file uses when .env has no value, so an install that never
# set one keeps the password its databases were created with.
default_of() {
  case $1 in
    DB_PASSWORD) printf mikrotik_secure_pw ;;
    INFLUXDB_TOKEN) printf mytoken123456789 ;;
    INFLUXDB_ADMIN_PASSWORD) printf admin_password_123 ;;
  esac
}

guardar() {
  local n v
  mkdir -p "$DIR/segredos"
  chmod 700 "$DIR/segredos"
  for n in $NAMES; do
    v=$(from_env "$n")
    if [ -z "$v" ]; then
      [ ! -f "$(cred "$n")" ] || continue
      case ${1:-}:$n in
        novo:DB_PASSWORD|novo:REDIS_PASSWORD|novo:INFLUXDB_TOKEN|novo:INFLUXDB_ADMIN_PASSWORD) v=$(openssl rand -hex 24) ;;
        *) v=$(default_of "$n") ;;
      esac
    fi
    printf %s "$v" | systemd-creds encrypt --with-key=host --name="$n" - "$(cred "$n").novo"
    [ "$(systemd-creds decrypt --name="$n" "$(cred "$n").novo" -)" = "$v" ] || { echo "a cópia criptografada de $n não confere" >&2; return 1; }
    mv -f "$(cred "$n").novo" "$(cred "$n")"
  done
}

abrir() {
  local n
  mkdir -p "$RUN"
  # The files are readable because each container's own user reads them; nobody
  # but root gets into the folder.
  chmod 700 "$RUN"
  for n in $NAMES; do
    decrypt "$n" > "$RUN/.novo"
    chmod 444 "$RUN/.novo"
    mv -f "$RUN/.novo" "$RUN/$n"
  done
}

limpar() {
  local n pattern=
  for n in $NAMES; do
    [ -f "$(cred "$n")" ] || { echo "falta $(cred "$n")" >&2; return 1; }
    pattern="$pattern|$n"
  done
  pattern="^[[:space:]]*(export[[:space:]]+)?(${pattern#|})[[:space:]]*="
  grep -qE "$pattern" "$DIR/.env" || return 0
  { grep -vE "$pattern" "$DIR/.env" || true; } > "$DIR/.env.novo"
  grep -q '^# Senhas: ' "$DIR/.env.novo" ||
    echo "# Senhas: criptografadas em $DIR/segredos. Para trocar uma, veja docs/secrets.md." >> "$DIR/.env.novo"
  ln -f "$DIR/.env" "$DIR/.env.velho"
  mv -f "$DIR/.env.novo" "$DIR/.env"
  # Best effort: an SSD or a journal may keep an old copy.
  shred -u "$DIR/.env.velho" 2>/dev/null || rm -f "$DIR/.env.velho"
}

case ${1:-} in
  guardar) guardar "${2:-}" ;;
  abrir) abrir ;;
  limpar) limpar ;;
  mostrar)
    case " $NAMES " in *" ${2:-} "*) decrypt "$2"; echo ;; *) echo "nomes: $NAMES" >&2; exit 1 ;; esac ;;
  *) sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
