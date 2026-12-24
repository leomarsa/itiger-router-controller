#!/usr/bin/env bash
# Instala ou atualiza o iTiger Router Controller em Debian ou Ubuntu.
#
#   curl -fsSL https://raw.githubusercontent.com/leomarsa/itiger-router-controller/main/install.sh | sudo bash
#
# Rodar de novo atualiza o sistema e mantém os dados e as senhas.
# Opcionais, antes do bash (sudo VAR=valor bash):
#   PUBLIC_HOST=painel.exemplo.com  domínio ou IPv4 fixo que os roteadores usam
#   ITIGER_DIR=/opt/itiger          onde instalar
#   ITIGER_REF=main                 versão do código (branch ou tag)
set -euo pipefail

REPO=leomarsa/itiger-router-controller
REF=${ITIGER_REF:-main}
DIR=${ITIGER_DIR:-/opt/itiger}

say() { printf '\n==> %s\n' "$*"; }
die() { printf '\nERRO: %s\n' "$*" >&2; exit 1; }

# Everything is in a function, so a download cut short runs nothing.
main() {
  [ "$(id -u)" = 0 ] || die "rode como root (sudo)."
  . /etc/os-release
  case " ${ID:-} ${ID_LIKE:-} " in *" debian "*|*" ubuntu "*) ;; *) die "só Debian e Ubuntu. Este é: ${PRETTY_NAME:-desconhecido}." ;; esac
  [ "$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)" -ge 1800 ] || die "são necessários pelo menos 2 GB de memória."

  command -v curl >/dev/null && command -v openssl >/dev/null || {
    say "Instalando curl e openssl"
    apt-get update -q && apt-get install -yq curl ca-certificates openssl
  }
  if ! docker compose version >/dev/null 2>&1; then
    command -v docker >/dev/null && die "há um Docker sem o Compose v2. Instale o pacote docker-compose-plugin e rode de novo."
    say "Instalando o Docker"
    curl -fsSL https://get.docker.com | sh
  fi

  # Routers behind CGNAT connect through this device.
  modprobe tun 2>/dev/null || true
  [ -c /dev/net/tun ] || die "falta /dev/net/tun. Em um contêiner LXC, libere o dispositivo TUN nas opções dele."
  echo tun > /etc/modules-load.d/itiger.conf

  say "Baixando o iTiger Router Controller ($REF)"
  mkdir -p "$DIR"
  cd "$DIR"
  rm -rf src.new && mkdir src.new
  curl -fsSL "https://codeload.github.com/$REPO/tar.gz/$REF" | tar xz -C src.new --strip-components=1
  rm -rf src && mv src.new src

  if [ ! -f .env ]; then
    say "Criando as senhas internas em $DIR/.env"
    local origins="https://localhost" a
    for a in $(hostname -I) "$(hostname)" ${PUBLIC_HOST:-}; do
      case $a in *:*) a="[$a]" ;; esac
      origins="$origins,https://$a"
    done
    ( umask 077; cat > .env <<EOF
DB_PASSWORD=$(openssl rand -hex 24)
REDIS_PASSWORD=$(openssl rand -hex 24)
INFLUXDB_TOKEN=$(openssl rand -hex 32)
INFLUXDB_ADMIN_PASSWORD=$(openssl rand -hex 16)
TZ=$(cat /etc/timezone 2>/dev/null || timedatectl show -p Timezone --value 2>/dev/null || echo UTC)
# Endereços usados no navegador para abrir o painel.
CORS_ORIGIN=$origins
TUNNEL_PUBLIC_HOST=${PUBLIC_HOST:-}
EOF
    )
  fi

  say "Preparando as imagens"
  local file=src/docker-compose.ghcr.yml
  if ! compose "$file" pull -q; then
    say "Sem imagens prontas para esta máquina: compilando aqui, leva alguns minutos"
    file=src/docker-compose.yml
    compose "$file" build
  fi

  # "up" at boot also puts the tunnel back when Docker starts it before the
  # backend, whose network it uses.
  cat > /etc/systemd/system/itiger.service <<EOF
[Unit]
Description=iTiger Router Controller
Requires=docker.service
After=docker.service network-online.target
Wants=network-online.target

[Service]
Type=oneshot
RemainAfterExit=yes
WorkingDirectory=$DIR
ExecStart=/usr/bin/env docker compose -p itiger --env-file $DIR/.env -f $DIR/$file up -d --remove-orphans
ExecStop=/usr/bin/env docker compose -p itiger --env-file $DIR/.env -f $DIR/$file stop

[Install]
WantedBy=multi-user.target
EOF
  systemctl daemon-reload
  systemctl enable -q itiger

  say "Iniciando"
  compose "$file" up -d --remove-orphans --wait --wait-timeout 300 || {
    compose "$file" ps
    die "o sistema não ficou pronto. Veja o motivo com: docker compose -p itiger logs --tail 50"
  }
  docker image prune -f >/dev/null

  local ip; ip=$(hostname -I | awk '{print $1}')
  cat <<EOF

Pronto. Abra https://$ip no navegador e aceite o aviso do certificado.
No primeiro acesso, entre com admin / admin e defina uma nova senha na hora.

Para roteadores atrás de CGNAT, esta máquina precisa ser alcançada pela
internet em UDP 51820 e TCP 20000 a 20049.
Guarde uma cópia de $DIR/.env junto com os backups do sistema.
EOF
}

compose() {
  local file=$1; shift
  docker compose -p itiger --env-file .env -f "$file" "$@"
}

main "$@"
