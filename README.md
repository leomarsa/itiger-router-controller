<h1 align="center"><img src="frontend/public/logo-light.svg" width="72" alt="" /><br />iTiger Router Controller</h1>

Gestão de redes MikroTik em um painel web, no seu próprio servidor. Livre e gratuito.

- **Roteadores sem IP público**: conectam-se ao servidor por um túnel cifrado, mesmo atrás de CGNAT.
- **Acesso remoto temporário**: Winbox, WebFig, SSH e equipamentos da rede local, liberado para um IP e com prazo.
- **Monitoramento e alertas**: disponibilidade, tráfego, clientes, mapa da rede; avisos por e-mail, Telegram e outros.
- **Backups e modelos**: agendados, com histórico e comparação; comandos e modelos em vários roteadores.
- **Atualização do RouterOS em etapas**, com backup antes e parada se algo falhar.
- **Mudanças com volta**: antes de uma mudança arriscada, o roteador guarda a configuração e se restaura sozinho se perder o contato.

## Instalar

Debian ou Ubuntu, com 2 GB de memória ou mais:

```bash
curl -fsSL https://raw.githubusercontent.com/leomarsa/itiger-router-controller/main/install.sh | sudo bash
```

Abra `https://IP-da-máquina`, aceite o aviso do certificado, entre com `admin` / `admin` e defina uma nova senha.
O mesmo comando atualiza o sistema e mantém os dados.

Roteadores atrás de CGNAT: veja [docs/cgnat.md](docs/cgnat.md). Demais recursos: [docs](docs/README.md), em inglês.

## Origem e licença

Este projeto é uma versão modificada do [mikrotik-manager](https://github.com/2GT-Media-Group-LLC/mikrotik-manager),
da 2GT Media Group LLC, a partir da versão 1.1.42 (dezembro de 2026). O histórico completo dele está neste
repositório, e o README original em [docs/README-upstream.md](docs/README-upstream.md).

O que mudou: túnel para roteadores atrás de CGNAT e acesso remoto (`tunnel/`, `backend/src/services/cgnat/`),
interface em português (`frontend/plugins/translate.mjs`, `frontend/src/i18n/`), nome e logotipo, e o instalador.

Licença [AGPLv3](LICENSE), sem garantia. Quem distribui um equipamento com este sistema, ou o oferece pela rede,
deve entregar também o código-fonte da versão que está em uso, com a mesma licença.

Sem vínculo com a MikroTik. MikroTik e RouterOS são marcas da SIA Mikrotīkls.
