<p align="center"><img src="frontend/public/logo-light.svg" width="88" alt="" /></p>

<h1 align="center">iTiger Router Controller</h1>

<p align="center">Acesse, monitore e proteja cada MikroTik em um só painel, no seu próprio servidor.<br />Em português e inglês, livre e gratuito.</p>

<p align="center">
  <a href="https://leomarsa.github.io/itiger-router-controller/">Página do projeto</a>
  (<a href="https://leomarsa.github.io/itiger-router-controller/en/">English</a>, <a href="https://leomarsa.github.io/itiger-router-controller/fr/">Français</a>) ·
  <a href="#módulos-itiger">Módulos</a> ·
  <a href="#requisitos">Requisitos</a> ·
  <a href="#instalar">Instalar</a> ·
  <a href="docs/README.md">Documentação</a> ·
  <a href="#origem-e-licença">Licença</a>
</p>

<p align="center"><img src="docs/telas/painel-geo.webp" width="100%" alt="Painel GEO: mapa com o status de cada equipamento e o cartão de um ponto de acesso fora do ar" /></p>

## Módulos iTiger

Contribuição de **[Leomar Soares](https://github.com/leomarsa)** ao projeto original, o
[mikrotik-manager](https://github.com/2GT-Media-Group-LLC/mikrotik-manager).

### Painel GEO

Todos os equipamentos no mapa, com o status ao vivo. Um clique mostra há quanto tempo o equipamento caiu,
o endereço e o contato no local.

### Concentrador PPPoE

Clientes PPPoE, L2TP e de outros serviços PPP autenticados no próprio MikroTik: quem está conectado, velocidade,
consumo e histórico, com aviso de queda em massa e a saúde do roteador. Só lê o roteador. [Como funciona](docs/network-services.md#ppp-concentrator)

<img src="docs/telas/concentrador-pppoe.webp" width="100%" alt="Concentrador PPPoE: saúde do roteador, clientes conectados, tráfego e lista de clientes" />

### Acesso remoto atrás de CGNAT

O roteador abre um túnel WireGuard até o servidor e dispensa IP público. Winbox, WebFig, SSH e equipamentos da
rede local são liberados para um só IP, com prazo para fechar. [Como funciona](docs/cgnat.md)

<img src="docs/telas/acesso-remoto.webp" width="100%" alt="Acesso remoto: acessos abertos com prazo e roteadores conectados pelo túnel" />

### Alertas por WhatsApp

Avisos para pessoas e grupos pela sua [Evolution API](https://github.com/EvolutionAPI/evolution-api), com textos
editáveis, histórico e reenvio automático. Cada alerta sai pelos canais que você escolher.

<table>
  <tr>
    <td width="50%"><img src="docs/telas/whatsapp.webp" alt="WhatsApp: conexão com a Evolution API e destinatários" /></td>
    <td width="50%"><img src="docs/telas/alertas.webp" alt="Alertas: regras com os canais de envio de cada uma" /></td>
  </tr>
</table>

### Local e contato

Endereço, coordenadas, responsável, WhatsApp e e-mail do lugar onde cada equipamento está instalado.

<img src="docs/telas/local-e-contato.webp" width="100%" alt="Dados físicos do equipamento: endereço, contato no local e mapa" />

### Organização

Cadastro da empresa que usa o sistema, para qualquer país, com endereço pelo CEP no Brasil. O coordenador e o técnico
de suporte são avisados no WhatsApp quando um equipamento fica offline. [Como funciona](docs/organization.md)

<img src="docs/telas/organizacao.webp" width="100%" alt="Organização: endereço, contatos, coordenador e técnico de suporte" />

### Versões e novidades

As melhorias de cada versão, com a data. Quando sai uma versão nova, o painel avisa e mostra o que muda antes de
você atualizar. A mesma lista está no [CHANGELOG.md](CHANGELOG.md).

<img src="docs/telas/versoes.webp" width="100%" alt="Versões e novidades: versão instalada e melhorias de cada versão, com a data" />

### E também

- **Interface em português e inglês**: cada usuário escolhe o seu pela bandeira, em [Configurações](docs/language.md).
  Algumas telas técnicas ainda aparecem em inglês no modo português.
- **Alerta de CPU e memória altas**, depois de 5 minutos seguidos acima do limite.
- **Instalação e atualização com um comando.**

## Base do sistema

<img src="docs/telas/painel.webp" width="100%" alt="Painel: disponibilidade, clientes conectados, equipamentos e atividade" />

Do mikrotik-manager vêm o monitoramento, a topologia, os backups com histórico, os modelos e comandos em massa,
a atualização do RouterOS em etapas, a verificação de versões vulneráveis e as mudanças que se desfazem sozinhas
quando o roteador perde o contato.

## Requisitos

| | Mínimo | Recomendado |
|---|---|---|
| **Sistema** | Debian ou Ubuntu, 64 bits | Ubuntu Server 24.04 LTS |
| **Processador** | Intel ou AMD, 64 bits | 2 núcleos ou mais |
| **Memória** | 2 GB | 4 GB |
| **Disco** | 10 GB livres | SSD com 20 GB livres ou mais |

O instalador confere o sistema e a memória mínima, e as imagens prontas são só para Intel e AMD. O espaço em disco
e a coluna Recomendado são orientações nossas, para redes pequenas; o histórico cresce com o número de equipamentos.
O sistema já roda em um Celeron J1800, de 2 núcleos, com 4 GB de memória.

- **Roteadores:** RouterOS 6 ou 7. O acesso atrás de CGNAT exige o RouterOS 7.
- **Para o acesso atrás de CGNAT:** IP público ou domínio, com as portas UDP 51820 e TCP 20000 a 20049 abertas.
- **Para o WhatsApp:** um servidor Evolution API com uma instância conectada.

## Instalar

```bash
curl -fsSL https://raw.githubusercontent.com/leomarsa/itiger-router-controller/main/install.sh | sudo bash
```

Abra `https://IP-da-máquina`, aceite o aviso do certificado, entre com `admin` / `admin` e defina uma nova senha.
O mesmo comando atualiza o sistema e mantém os dados.

## Origem e licença

Versão modificada do [mikrotik-manager](https://github.com/2GT-Media-Group-LLC/mikrotik-manager), da
2GT Media Group LLC, a partir da 1.1.42 (dezembro de 2026). O histórico completo dele está neste repositório, e o
README original em [docs/README-upstream.md](docs/README-upstream.md).

Licença [AGPLv3](LICENSE), sem garantia. Quem distribui um equipamento com este sistema, ou o oferece pela rede,
deve entregar também o código-fonte da versão que está em uso, com a mesma licença.

As telas usam dados de exemplo. Mapas © colaboradores do [OpenStreetMap](https://www.openstreetmap.org/copyright).
Sem vínculo com a MikroTik. MikroTik e RouterOS são marcas da SIA Mikrotīkls.
