# Senhas internas criptografadas

O sistema usa senhas só dele para falar com o PostgreSQL, o Redis e o InfluxDB. O `install.sh` guarda essas
senhas criptografadas em `/opt/itiger/segredos`, em vez de deixá-las escritas no `.env`. Quem já tinha o sistema
instalado passa a usar assim ao atualizar: as senhas continuam as mesmas e saem do `.env` depois que tudo iniciou.

O `.env` fica só com o que não é segredo: fuso, endereços do painel e endereço do túnel.

## Como funciona

- Cada senha é um arquivo `.cred`, criptografado com a chave desta máquina pelo `systemd-creds`.
- Ao ligar, o serviço `itiger-segredos` abre as senhas na memória (`/run/itiger-segredos`), antes do Docker.
  Ninguém precisa digitar nada, nem depois de uma queda de energia.
- Os contêineres leem as senhas desses arquivos. Elas não aparecem no `docker inspect` nem nos arquivos do Docker.

Entram na lista `DB_PASSWORD`, `REDIS_PASSWORD`, `INFLUXDB_TOKEN`, `INFLUXDB_ADMIN_PASSWORD` e, para quem definiu
no `.env`, `JWT_SECRET`, `ENCRYPTION_KEY` e `ENCRYPTION_KEY_PREVIOUS`.

## O que isso protege, e o que não

Protege as cópias: um `.env` enviado por engano, um backup da pasta, um `docker inspect` colado em um chamado.
Esses arquivos não abrem em outra máquina.

Não protege de quem tem acesso de administrador (root) à máquina, nem de quem leva o disco inteiro: a chave fica
nele, porque a máquina precisa ligar sozinha. Contra o roubo do equipamento, use a criptografia do disco inteiro
(LUKS), escolhida ao instalar o Ubuntu ou o Debian.

## Exigências

`systemd-creds`, que vem no Ubuntu 24.04 e no Debian 12 ou mais novos. Nas versões anteriores, as senhas ficam no
`.env`, que só o root lê, e passam a ser criptografadas quando o sistema for atualizado e o `install.sh` rodar de novo.

## Ligar, desligar e reiniciar

Use o serviço, que já junta os arquivos certos:

```
sudo systemctl restart itiger
```

Não rode `docker compose up` direto só com o `docker-compose.ghcr.yml`: sem o `docker-compose.segredos.yml`, os
contêineres iniciam sem as senhas certas. Se isso acontecer, o comando acima resolve.

## Ver ou trocar uma senha

Para ver:

```
sudo bash /opt/itiger/src/scripts/segredos.sh mostrar DB_PASSWORD
```

Para trocar:

1. No PostgreSQL e no InfluxDB, troque primeiro dentro do banco: veja
   [Internal service passwords](configuration.md#internal-service-passwords).
2. Escreva a senha nova no `.env`, por exemplo `DB_PASSWORD=nova-senha`. Use só letras, números e `- _ . / + =`.
3. Rode o `install.sh` de novo. Ele criptografa a senha e a tira do `.env`.
4. Reinicie com `sudo systemctl restart itiger`.

## Mudar de máquina

Os arquivos `.cred` não abrem em outra máquina, e não precisam: a instalação nova cria as próprias senhas. Leve os
dados pelo [backup do sistema](platform-backup.md), que inclui a chave das senhas dos roteadores.
