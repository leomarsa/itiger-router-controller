# Roteadores atrás de CGNAT

O roteador do cliente não precisa de IP público. Ele abre um túnel WireGuard até este servidor, e o painel
o trata como qualquer outro equipamento: monitoramento, backup, terminal, comandos e atualizações.

## O que é preciso

- RouterOS 7 no roteador. O RouterOS 6 não tem WireGuard.
- Este servidor alcançável pela internet em **UDP 51820** (túnel) e **TCP 20000 a 20049** (acesso remoto),
  por um IP público fixo ou um domínio. Se ele estiver atrás de um roteador, redirecione essas portas.
- Um servidor que também está atrás de CGNAT **não** serve de ponta do túnel. Nesse caso, instale o sistema
  em uma máquina com IP público, como uma VPS.

## Adicionar um roteador

1. Em **Acesso remoto**, informe o endereço público do servidor (só na primeira vez).
2. Clique em **Adicionar roteador**, dê um nome e copie o script.
3. Cole no terminal do roteador. Em alguns segundos ele aparece como conectado e entra na lista de equipamentos.

O script cria uma interface `itiger`, um usuário `itiger` que só entra pelo túnel, e uma regra de firewall que
aceita só o servidor. Os serviços `api` e `ssh`, se tinham restrição de endereço, passam a aceitar também o servidor.
Se estavam desligados, são ligados só para ele. A chave do roteador aparece só no script; o servidor não a guarda.

## Acesso remoto

**Acessar** abre uma porta temporária para o Winbox, o WebFig, o SSH ou um equipamento da rede local do roteador
(câmera, DVR, impressora). Ela vale só para um IP, por até 12 horas, e aparece na lista de acessos abertos com
quem a abriu. Para a rede local, o roteador recebe três regras de firewall, removidas quando o acesso fecha.
Só endereços privados são aceitos.

## Segurança

O túnel só deixa passar conexões que partem do servidor. Um roteador não alcança o painel, o banco de dados nem
outro roteador; a exceção é o NetFlow (UDP 2055). As chaves ficam cifradas no banco e entram no backup da plataforma.

## Limites

- Os contêineres extras de coleta (`--profile workers`) não alcançam os roteadores do túnel. Não use os dois juntos.
- No Docker Desktop, o IP de quem acessa aparece como o do próprio Docker. No Linux aparece o real.
