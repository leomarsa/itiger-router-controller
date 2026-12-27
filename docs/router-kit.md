# Configurar a RB inteira

Deixa um MikroTik sem configuração pronto como hotspot. Fica em **Wi-Fi de visitantes**, aba **Roteadores**, ao escolher um que ainda
não tem hotspot. Os dois kits são a RB760iGS (hEX S), para redes pequenas, e a RB4011, para as maiores. Outros modelos com
RouterOS 7.9 ou mais novo também servem.

## O que você faz

Só o necessário para a RB ficar online: um endereço IP, uma senha e os serviços API e SSH. Depois, cadastre-a em
**Equipamentos** e marque a opção **Hotspot**. Sem ela, a RB não aparece no Wi-Fi de visitantes. Em uma RB sem nenhuma configuração, ligada pela ether1:

```
/ip dhcp-client add interface=ether1 disabled=no
/user set admin password="UMA-SENHA-FORTE"
/ip service enable api,ssh
```

Se o servidor não alcança a RB, por exemplo em outro local, use o script de [Acesso remoto](cgnat.md).

## O que o painel faz

A tela mostra cada passo antes de aplicar. Ao confirmar, uma janela mostra o nome, o IP, o modelo e o site da RB, e o botão
só é liberado quando você digita o nome dela. Os passos são:

1. Cria a `bridge-Hotspot` com a ether4 e a ether5, ou usa a que já existe. As portas podem ser trocadas.
2. Cria a rede dos visitantes (10.50.0.1/24 na RB760iGS, 10.50.0.1/22 na RB4011), com DHCP, hotspot e limite de velocidade.
3. Responde às consultas de DNS dos visitantes, e de mais ninguém.
4. Cria o NAT dos visitantes e impede que eles cheguem à sua rede e à própria RB.
5. Se a [página do visitante](guest-portal.md) já está aberta, coloca-a na RB.

A entrada de internet não muda, e nada depende da porta, do IP ou da rede por onde a RB está ligada. Por isso ela pode ir
para outro local. A única exigência é que a rede de lá não seja a mesma dos visitantes; o painel confere isso e sugere outra
faixa quando é preciso.

O ponto de acesso fica com o servidor DHCP dele desligado, ligado por uma porta LAN.

## Proteções

- A RB guarda uma cópia da configuração antes de começar. Se um passo falha ou o servidor perde o contato, ela restaura a
  cópia e reinicia sozinha em até 5 minutos.
- Uma RB que já tem hotspot não é alterada.
- As regras de firewall que já existem ficam como estão. O painel não cria um firewall para a entrada de internet: se a RB
  recebe um IP público direto, proteja essa entrada em **Firewall**.
- Se a RB veio com o hotspot bloqueado de fábrica (`device-mode`), a tela mostra o comando para liberar. É preciso
  confirmar com o botão físico da RB.
