<h1 align="center">iTiger Router Controller</h1>

<p align="center"><a href="https://leomarsa.github.io/itiger-router-controller/"><img src="docs/pagina/capa.webp" width="100%" alt="Todos os seus MikroTik em um só painel, no seu próprio servidor. Conhecer a página do projeto" /></a></p>

<h3 align="center"><a href="https://leomarsa.github.io/itiger-router-controller/">leomarsa.github.io/itiger-router-controller</a></h3>

<p align="center">
  <a href="https://leomarsa.github.io/itiger-router-controller/"><img src="docs/pagina/bandeira-br.svg" width="20" alt="" /> Português</a> &nbsp;&nbsp;
  <a href="https://leomarsa.github.io/itiger-router-controller/en/"><img src="docs/pagina/bandeira-us.svg" width="20" alt="" /> English</a> &nbsp;&nbsp;
  <a href="https://leomarsa.github.io/itiger-router-controller/fr/"><img src="docs/pagina/bandeira-fr.svg" width="20" alt="" /> Français</a>
</p>

<p align="center">
  <a href="#módulos-itiger">Módulos</a> ·
  <a href="#instalar">Instalar</a> ·
  <a href="#requisitos">Requisitos</a> ·
  <a href="docs/README.md">Documentação</a> ·
  <a href="#contato">Contato</a> ·
  <a href="#origem-e-licença">Licença</a>
</p>

## Módulos iTiger

Contribuição de **[Leomar Soares](https://github.com/leomarsa)** ao projeto original, o
[mikrotik-manager](https://github.com/2GT-Media-Group-LLC/mikrotik-manager).

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/pagina/tela-financeiro.webp" width="100%" alt="Financeiro WiFi: faturamento, líquido, vendas, taxas, devoluções e gráfico por dia" />
      <h3>Hotspot com venda por Pix</h3>
      <p>O visitante escolhe o plano, paga pelo Mercado Pago e a internet é liberada na hora, com o código também no WhatsApp e um aviso antes de o tempo acabar. O <b>Financeiro WiFi</b> mostra faturamento, líquido, taxas e a conversão das cobranças. O painel ainda configura a RB, guarda os cadastros conforme a LGPD e mostra quem está online e o histórico de uso. <a href="docs/guest-portal.md">Como funciona</a></p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/pagina/tela-login.webp" width="100%" alt="Tela de login com usuário, senha e uma conta simples para confirmar que não é um robô" />
      <h3>Login protegido</h3>
      <p>Proteção contra robôs e senhas repetidas, código por SMS ou WhatsApp e recuperação de senha pelo celular.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/pagina/tela-geo.webp" width="100%" alt="Painel GEO: mapa com o status de cada equipamento" />
      <h3>Painel GEO</h3>
      <p>Todos os equipamentos no mapa, ao vivo. Um clique mostra há quanto tempo o equipamento caiu, o endereço e o contato no local.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/pagina/tela-acesso.webp" width="100%" alt="Acesso remoto: acessos abertos com prazo e roteadores no túnel" />
      <h3>Acesso remoto</h3>
      <p>Winbox, WebFig, SSH e a rede local, mesmo atrás de CGNAT. O acesso vale para um só IP e tem hora para fechar. <a href="docs/cgnat.md">Como funciona</a></p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/pagina/tela-saude.webp" width="100%" alt="Saúde de um equipamento: gráficos de CPU, memória e temperatura em 24 horas" />
      <h3>Saúde dos equipamentos</h3>
      <p>CPU, memória e temperatura em gráficos de 1 hora a 30 dias. O aviso de CPU em 70% e o de temperatura em 50 °C já vêm ligados, e os limites são seus. <a href="docs/alerting.md">Como funciona</a></p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/pagina/tela-servidor.webp" width="100%" alt="Painel com a saúde do servidor: CPU, memória, tempo ligado, temperatura e disco" />
      <h3>Saúde do servidor</h3>
      <p>CPU, memória, temperatura e disco da máquina onde o iTiger está instalado, no topo do Painel. A leitura é a cada 15 segundos.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/pagina/tela-pppoe.webp" width="100%" alt="Concentrador PPPoE: clientes conectados e gráficos de saúde do roteador e de tráfego" />
      <h3>Concentrador PPPoE</h3>
      <p>Clientes PPPoE e L2TP: quem está conectado, velocidade, consumo, saúde do roteador em gráficos e aviso de queda em massa. Só lê o roteador. <a href="docs/network-services.md#ppp-concentrator">Como funciona</a></p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/pagina/tela-ptp.webp" width="100%" alt="Janela de um enlace PtP: qualidade, sinal e taxa dos dois lados, gráficos de 24 horas e quedas" />
      <h3>Enlaces PtP</h3>
      <p>Rádios ponto a ponto: qualidade, sinal e taxa dos dois lados, histórico de até 30 dias e aviso de queda ou sinal baixo. Só lê os rádios. <a href="docs/wireless.md#point-to-point-links">Como funciona</a></p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/pagina/tela-whatsapp.webp" width="100%" alt="Alertas no WhatsApp: destinatários e os sites que cada um acompanha" />
      <h3>Alertas no WhatsApp</h3>
      <p>Avisos pela sua <a href="https://github.com/EvolutionAPI/evolution-api">Evolution API</a> para usuários, contatos e grupos, de todos os sites ou só dos marcados. <a href="docs/alerting.md#whatsapp-evolution-api">Como funciona</a></p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/pagina/tela-usuarios.webp" width="100%" alt="Usuários por site: nome, contato, perfil e sites de cada usuário" />
      <h3>Usuários por site</h3>
      <p>Cada usuário só vê e só mexe nos equipamentos dos sites marcados para ele. O cadastro guarda também o nome, o WhatsApp e o e-mail. <a href="docs/sites.md#per-site-access">Como funciona</a></p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/pagina/tela-local.webp" width="100%" alt="Local e contato: dados físicos do equipamento e mapa" />
      <h3>Local e contato</h3>
      <p>Endereço, coordenadas, responsável, WhatsApp e e-mail do lugar onde cada equipamento está instalado.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/pagina/tela-organizacao.webp" width="100%" alt="Organização: contatos da empresa, coordenador e técnico de suporte" />
      <h3>Organização</h3>
      <p>O cadastro da sua empresa. O coordenador e o técnico de suporte são avisados quando um equipamento sai do ar. <a href="docs/organization.md">Como funciona</a></p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/pagina/tela-versoes.webp" width="100%" alt="Versões e novidades: versão instalada e melhorias de cada versão" />
      <h3>Versões e novidades</h3>
      <p>O painel avisa quando sai uma versão nova e mostra o que muda antes de você atualizar. <a href="CHANGELOG.md">Ver a lista</a></p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/pagina/tela-idioma.webp" width="100%" alt="Português e inglês: escolha do idioma pela bandeira" />
      <h3>Português e inglês</h3>
      <p>Cada usuário escolhe o seu idioma pela bandeira. A empresa define o das mensagens de WhatsApp. <a href="docs/language.md">Como funciona</a></p>
    </td>
  </tr>
</table>

Um sino na barra do topo mostra quantos equipamentos têm RouterOS ou RouterBOOT novo.

**[Ver a lista completa, com os 71 módulos e recursos](https://leomarsa.github.io/itiger-router-controller/#todos)**

## Base do sistema

<img src="docs/pagina/tela-painel.webp" width="100%" alt="Painel: clientes conectados, equipamentos, maiores consumidores e atividade" />

Do mikrotik-manager vêm o monitoramento, a topologia, os backups com histórico, os modelos e comandos em massa,
a atualização do RouterOS em etapas, a verificação de versões vulneráveis e as mudanças que se desfazem sozinhas
quando o roteador perde o contato.

## Instalar

```bash
curl -fsSL https://raw.githubusercontent.com/leomarsa/itiger-router-controller/main/install.sh | sudo bash
```

Abra `https://IP-da-máquina`, aceite o aviso do certificado, entre com `admin` / `admin` e defina uma nova senha.
O mesmo comando atualiza o sistema e mantém os dados.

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
- **Para o hotspot:** RouterOS 7.9 ou mais novo, um domínio e uma conta no Mercado Pago para vender por Pix.
- **Para o WhatsApp:** um servidor Evolution API com uma instância conectada.

## Contato

Leomar Soares, LSA Tecnologia & Telecom, Cuiabá/MT. Para suporte, customização ou um equipamento com o iTiger já
instalado, fale pelo [WhatsApp](https://wa.me/5565996760062) ou pelo [e-mail](mailto:leomarsa@gmail.com).

## Origem e licença

Versão modificada do [mikrotik-manager](https://github.com/2GT-Media-Group-LLC/mikrotik-manager), da
2GT Media Group LLC, a partir da 1.1.42 (dezembro de 2026). O histórico completo dele está neste repositório, e o
README original em [docs/README-upstream.md](docs/README-upstream.md).

Licença [AGPLv3](LICENSE), sem garantia. Quem distribui um equipamento com este sistema, ou o oferece pela rede,
deve entregar também o código-fonte da versão que está em uso, com a mesma licença.

As telas usam dados de exemplo. Mapas © colaboradores do [OpenStreetMap](https://www.openstreetmap.org/copyright).
Sem vínculo com a MikroTik. MikroTik e RouterOS são marcas da SIA Mikrotīkls.
