# Versões do iTiger Router Controller

O que mudou em cada versão, da mais nova para a mais antiga. O painel mostra esta mesma lista em **Versões**. In English: [CHANGELOG.en.md](CHANGELOG.en.md).

A linha 2.x é a do iTiger e parte do mikrotik-manager 1.1.42. As versões 2.0.0 a 2.4.0 receberam número depois de
publicadas; nos servidores elas ainda apareciam como 1.1.42. O que veio antes está em
[docs/release-notes.md](docs/release-notes.md).

## 2.34.4 - 2026-12-28

### Melhorias
- **Cadastro do visitante**: nome e sobrenome em campos separados, e **WhatsApp/Celular** no formato (00) 00000-0000 enquanto a pessoa digita. Nome, sobrenome, CPF e WhatsApp são obrigatórios na compra, no voucher e no acesso grátis, com aviso do campo que falta.
- **Cadastros**: a correção de um cadastro tem os mesmos campos. Os cadastros já feitos continuam valendo.

## 2.34.3 - 2026-12-28

### Melhorias
- **Pagamentos**: cada venda mostra se o Pix, o código e o aviso do fim foram enviados por WhatsApp e, quando o Pix não foi, o motivo.
- **Pix por WhatsApp**: a mensagem depende de menos consultas ao roteador, um novo toque no botão tenta de novo quando ela não saiu, e o limite por número passou para 5 por hora.

## 2.34.2 - 2026-12-28

### Melhorias
- **Página do visitante**: topo refeito nas telas de cadastro e de pagamento. A logo e o nome não se espremem mais, mesmo com uma logo larga, e o plano escolhido, com o preço, fica em um quadro próprio.

## 2.34.1 - 2026-12-28

### Melhorias
- **Dados do Pix por WhatsApp**: a mensagem agora sai quando o visitante toca em **Copiar o código e liberar a internet**, uma vez por compra, e a página avisa isso.

## 2.34.0 - 2026-12-28

### Novidades
- **Dados do Pix por WhatsApp**: ao gerar a cobrança, o visitante recebe o plano, o valor e a validade, e em outra mensagem só o código copia e cola. Só sai para quem está conectado ao hotspot, com limite por número. Nas páginas já abertas, marque a opção na Página do visitante, revise os textos e salve.

### Melhorias
- **Tempo para pagar** mais claro: a tela e o WhatsApp avisam que o acesso é temporário, que depois a internet é bloqueada de novo e que o voucher só sai após o pagamento.
- Quem paga no fim desse tempo ganha os mesmos minutos mais uma vez, para receber o voucher por WhatsApp.

## 2.33.0 - 2026-12-27

### Novidades
- **Aviso de encerramento por WhatsApp**: quem comprou acesso recebe uma mensagem cerca de 15 minutos antes de ele terminar, uma vez por compra. Nos planos por uso, conta o tempo conectado e também o prazo para usar. Nas páginas já abertas, marque a opção na Página do visitante, revise os textos e salve.

### Melhorias
- **Mensagem de pagamento confirmado** mais curta e elegante, com o código, o plano e o atendimento.

## 2.32.0 - 2026-12-27

### Novidades
- **Pagamentos** com painel próprio: recebido, conversão das cobranças em venda, valor não pago e tempo até pagar, comparados com o período anterior. Gráfico das cobranças pagas e não pagas, por dia, semana ou mês, e a situação de todas. Tocar em uma situação filtra a lista, que se atualiza sozinha.

### Melhorias
- **Financeiro WiFi**: o período, o roteador e o tipo de venda ficam escolhidos ao trocar entre Resumo, Faturamento e Pagamentos. Pagamentos também aceita as datas à sua escolha.
- **Histórico de uso**: a situação dos acessos aparece em um quadro, que também filtra a lista.
- **Planos**: cada plano mostra quanto vendeu nos últimos 30 dias.

## 2.31.1 - 2026-12-27

### Melhorias
- **Financeiro WiFi** reúne em abas o **Resumo**, com os números e os gráficos, o **Faturamento** em tabela, os **Pagamentos**, os **Planos**, o **Histórico de uso** e os **Cadastros**. Os endereços antigos continuam abrindo, e cada pessoa vê o mesmo que via antes.
- **Wi-Fi de visitantes** fica com os **Usuários online** e os **Roteadores**.
- **Listas em páginas**: o histórico de faturamento, os pagamentos, o histórico de uso, os cadastros e os usuários online agora têm páginas de 20, 50 ou 100 linhas. Os totais continuam somando o período inteiro.

## 2.31.0 - 2026-12-27

### Novidades
- **Financeiro WiFi**: nova página no menu Sem fio, com faturamento, líquido, taxas do gateway, devoluções, número de vendas e valor médio, comparados com o período anterior. Gráficos por dia, semana ou mês, por plano, por roteador e por horário. Períodos prontos ou datas à sua escolha, e planilha.
- **Taxa e líquido de cada venda**: o painel busca no Mercado Pago a taxa de cada Pix, também das vendas já feitas.

### Melhorias
- **Menu Sem fio**: aparece também quando só há um roteador com hotspot, sem rádio próprio.
- **Pagamentos**: a venda e a planilha mostram a taxa e o líquido, e as devoluções são conferidas por 180 dias, não só por 8.

## 2.30.1 - 2026-12-27

### Melhorias
- **Planos na página do visitante**: cada plano aparece em três linhas: o nome; a duração, a velocidade e os aparelhos; e como o tempo conta.
- **Planos**: a lista só cita os roteadores quando o plano não vale para todos.
- **Planos**: explicação, com exemplo, do **Prazo para usar**, e aviso quando o prazo para usar é igual à duração, porque assim o visitante não consegue pausar o tempo.

## 2.30.0 - 2026-12-27

### Novidades
- **Histórico de uso**, nova aba em **Wi-Fi de visitantes**: cada acesso de cada visitante, com o tempo online, o consumo e quanto falta, mesmo com ele desconectado. O cadastro do visitante mostra o mesmo, conexão por conexão.
- **Como o tempo conta**, em cada plano: **por uso**, em que o tempo só passa enquanto o visitante está conectado, com um prazo para usar, ou **desde a ativação**, como era até agora. Os planos que já existem não mudam sozinhos.
- A regra do tempo aparece ao lado do preço, na página da compra, no WhatsApp com o código e nos termos de uso.

### Melhorias
- **Guardar o consumo de cada acesso**, na **Página do visitante**: o aviso de privacidade passa a dizer isso. Nas páginas que já existem, começa desligado.
- A **Página do visitante** avisa quando o sistema tem textos novos: confira, marque que foram revisados e salve. Até lá, os planos por uso não aparecem para os visitantes daquela página.

## 2.29.3 - 2026-12-27

### Melhorias
- **WhatsApp de atendimento**: informe o número na **Página do visitante**, e ele aparece com link na página de acesso, na página da compra e na mensagem com o código, no lugar do e-mail.
- **Certificado da página do visitante**: quando o Let's Encrypt recusa, o painel diz o motivo e tem um botão para pedir de novo na hora.
- Um plano chamado "1 hora" não repete mais "1 hora" ao lado do nome.

## 2.29.2 - 2026-12-27

### Melhorias
- **Internet para pagar o Pix sem limite de vezes**: cada toque no botão libera os minutos de novo. Se alguém abusar para navegar sem pagar, defina **Vezes por dia** na **Página do visitante**. O limite começa desligado, também nas páginas que já existem.

### Correções
- A internet para pagar, e a do plano comprado, agora são liberadas pelo servidor direto no roteador. Antes dependiam de o celular abrir um endereço do roteador, e a vez era gasta mesmo quando ele não abria.

## 2.29.1 - 2026-12-27

### Melhorias
- **Pagar o Pix no Wi-Fi de visitantes**: um botão só copia o código e libera a internet. Na volta, a página mostra até que horas a internet fica liberada. Quando o tempo acaba, o botão aparece de novo, até 3 vezes por dia.
- Páginas novas liberam 3 minutos de internet para pagar. Nas que já existem, mude em **Minutos para pagar**, na **Página do visitante**.

### Correções
- O roteador não respondia como os celulares esperam quando procuram uma página de login, e ela podia não abrir sozinha. Use **Atualizar no roteador** na **Página do visitante** para corrigir os que já têm a página.

## 2.29.0 - 2026-12-27

### Novidades
- **Pagamentos do Wi-Fi de visitantes**: uma aba com cada venda por Pix, quanto foi recebido e quanto foi devolvido. Filtre por período, situação e roteador, busque pelo número da compra e baixe a planilha.
- **Compras no cadastro**: ao abrir um visitante, aparecem também os planos que ele comprou.
- **Devoluções**: o que você devolve no site do Mercado Pago aparece aqui sozinho em algumas horas, ou na hora com **Conferir no gateway**.

### Melhorias
- Uma chave de usuário de teste do Mercado Pago salva como Produção agora fica marcada como Teste, com um aviso.

## 2.28.0 - 2026-12-27

### Novidades
- **Código por WhatsApp**: com o Pix confirmado, o visitante recebe o código no celular do cadastro, pelo mesmo WhatsApp dos alertas. A internet é liberada na hora, sem esperar a mensagem, e o código continua na página da compra. Nas páginas que já existem, marque a opção na **Página do visitante** e confirme os textos.
- **Tabela de planos pronta**: com a lista vazia, crie quatro planos com um clique e mude o que quiser.

### Correções
- A página da compra mostrava a validade do Pix no horário de Brasília. Agora usa a hora do celular do visitante.

## 2.27.0 - 2026-12-27

### Novidades
- **Venda de Wi-Fi por Pix com o Mercado Pago**: o visitante escolhe o plano na página, paga com Pix copia e cola ou QR Code e recebe o acesso sozinho, com o tempo, a velocidade e o número de aparelhos do plano. O dinheiro cai direto na sua conta.
- **Internet para pagar**: um botão libera alguns minutos para o visitante abrir o app do banco, com limite por dia.
- **Uma conta para cada roteador**: na página do visitante, o administrador geral liga a venda e escolhe a conta que recebe. Depois de atualizar, use **Atualizar no roteador** nas RBs que já têm a página.

## 2.26.0 - 2026-12-27

### Novidades
- **Planos do Wi-Fi de visitantes**: uma aba para definir nome, valor, duração, velocidade, quantos aparelhos cada compra libera e em quais roteadores vender. Dá para ligar, desligar e mudar a ordem. A venda por Pix vem em uma próxima versão.

## 2.25.0 - 2026-12-27

### Novidades
- **Gateway de Pagamento em Configurações**: guarde e teste a chave do Mercado Pago, do PagBank (PagSeguro) ou do Asaas, em ambiente de teste ou de produção. Dá para ter uma conta para cada local. As chaves ficam criptografadas e só o administrador vê a tela. A venda por Pix vem em uma próxima versão.

## 2.24.0 - 2026-12-27

### Novidades
- **Opção Hotspot no cadastro do equipamento**: vem desligada, e o Wi-Fi de visitantes só mostra e só altera os equipamentos marcados. As RBs que já tinham vouchers, página do visitante ou hotspot feito pelo painel continuam marcadas. Se faltar alguma, edite o equipamento e marque **Hotspot**.
- **Confirmação antes de configurar**: uma janela mostra o nome, o IP, o modelo e o site da RB e o que será feito nela. O botão só é liberado quando você digita o nome da RB.
- **Usuários online de todos os hotspots**: uma aba mostra quem está conectado agora, em qual roteador, há quanto tempo, quando termina e quanto usou. Busque pelo acesso, IP ou aparelho e filtre por roteador.
- **Desconectar de dois jeitos**: só tirar da internet, e a pessoa pode entrar de novo, ou encerrar o acesso de vez.
- **Roteadores com hotspot em um só lugar**: a situação de cada um, quantos visitantes tem e quanto falta para o limite da licença.
- **Wi-Fi de visitantes reorganizado**: as abas agora são Usuários online, Roteadores e Cadastros. Vouchers e a página do visitante ficam dentro de cada roteador.

## 2.23.0 - 2026-12-27

### Novidades
- **Configurar a RB inteira**: cadastre um MikroTik sem configuração, e o painel deixa o hotspot pronto: bridge-Hotspot com a ether4 e a ether5, rede dos visitantes, DHCP, NAT, isolamento e limite de velocidade. Há um padrão para a RB760iGS e outro para a RB4011, e a tela mostra cada passo antes de aplicar.
- **A RB pode mudar de lugar**: a entrada de internet não é alterada, e nada depende da porta, do IP ou da rede onde a RB está. Se algo falha no meio da configuração, ela volta sozinha ao que era.
- **Página do visitante na rede do servidor**: quando a RB está na mesma rede do servidor, o painel cria as regras para a página abrir por dentro, sem hairpin NAT. Use **Atualizar no roteador** nas RBs que já têm a página.

## 2.22.0 - 2026-12-27

### Novidades
- **Página do visitante**: o Wi-Fi de visitantes ganha uma página própria, com 4 modelos (2 claros e 2 escuros), logo, cor e frases que você troca vendo o resultado na hora. O visitante entra com voucher ou com um tempo grátis por CPF.
- **Cadastro antes do acesso**: nome, CPF conferido pelos dígitos e celular. O endereço é opcional e preenchido pelo CEP.
- **Privacidade (LGPD)**: aviso e termos com versões, aceite registrado, dados criptografados, exclusão automática no prazo que você escolhe e a página Meus dados, para o visitante pedir a consulta, a correção ou a exclusão. Os textos são minutas: peça a revisão de um advogado.
- **Cadastros no painel**: busca por CPF, correção, exclusão, arquivo para entregar ao visitante e pedidos com o prazo de 15 dias. Só administradores veem, e cada consulta fica na auditoria.
- **Separada do painel**: a página usa as portas 18080 e 18443 e certificado próprio, para abrir à internet sem expor a administração. Ela vem fechada, e nenhum roteador muda sem você mandar. O passo a passo está em docs/guest-portal.md.

## 2.21.0 - 2026-12-27

### Novidades
- **Visitantes fora da sua rede**: o Wi-Fi de visitantes cria regras de firewall para que o visitante tenha internet, mas não alcance a sua rede nem o roteador. Hotspots que já existem não mudam sozinhos: a tela mostra a situação de cada um e tem o botão **Isolar visitantes**.
- **Vouchers com prazo de verdade**: agora o voucher pode terminar algumas horas após o primeiro acesso ou em uma data, bom para eventos. O sistema desconecta quem passou do prazo. O jeito antigo, por horas de uso somadas, continua disponível.
- **Vários roteadores de uma vez**: ao criar a rede de visitantes, escolha outros equipamentos para receber a mesma configuração. Quem já tem hotspot fica como está.
- **Até 500 vouchers por lote** (antes, 100), e a tela mostra quantos visitantes a licença do roteador permite ao mesmo tempo.

### Correções
- Contas só de leitura não veem mais os códigos dos vouchers, nem nos registros do roteador.
- A impressão mostra o limite de cada voucher e deixa de fora os usados e os encerrados. Antes, "Imprimir todos" dizia "Sem limite de tempo" para todos.
- Excluir um voucher pede confirmação.
- O assistente avisa antes de começar quando a interface escolhida não existe ou faz parte de uma bridge.

## 2.20.1 - 2026-12-27

### Melhorias
- **Apoio ao projeto**: o texto da janela do Pix deixa claro que a contribuição é opcional e não muda nada no acesso ao sistema.

## 2.20.0 - 2026-12-27

### Novidades
- **Apoie o projeto**: um coração na barra do topo abre uma janela para contribuir com o iTiger por Pix, com qualquer valor. Dá para ler o QR code com o app do banco ou copiar a chave ou o código Pix.

## 2.19.0 - 2026-12-27

### Novidades
- **SMS pela Infobip**: em Configurações, SMS, o administrador informa o endereço, a chave e o remetente da conta Infobip. Há envio de teste, histórico com a entrega de cada SMS e limite diário contra gastos inesperados.
- **Recuperar a senha pelo celular**: "Esqueci minha senha", na tela de entrada, envia um código e deixa criar uma senha nova. Vale para quem confirmou um celular em Minha senha.
- **Segundo fator pelo celular**: cada usuário pode pedir que um código por SMS ou WhatsApp seja exigido depois da senha. O aplicativo autenticador continua disponível e é a opção mais segura.
- **Indicador do servidor no login**: uma luz mostra se o servidor está online e consegue enviar códigos. Offline, "Esqueci minha senha" não aparece. Entrar com senha ou com o aplicativo autenticador continua funcionando.
- **Códigos reserva**: quem liga o segundo fator pelo celular recebe 8 códigos de uso único, para entrar com o servidor offline ou sem o celular.
- **Desligar o segundo fator de um usuário**: em Usuários e perfis, para quem perdeu o celular ou o aplicativo autenticador.

## 2.18.0 - 2026-12-27

### Novidades
- **Conta simples no login**: a tela de entrada pede o resultado de uma soma, como 3 + 4, para confirmar que não é um robô. O servidor confere a resposta antes de olhar a senha. Errar a conta só traz uma nova e não conta como senha errada.

## 2.17.0 - 2026-12-27

### Novidades
- **Login protegido contra robôs**: antes de cada tentativa, o navegador resolve um cálculo curto que o servidor confere. Quem usa o painel não percebe, e o cálculo fica mais pesado conforme as senhas erradas se repetem. Funciona na rede local, sem internet e sem serviços de fora.
- **Bloqueio por senhas erradas**: depois de 5 erros para o mesmo usuário, o endereço de onde vieram espera 15 minutos. Os outros endereços continuam entrando, para ninguém conseguir trancar o administrador do lado de fora.
- **Senhas internas criptografadas**: as senhas dos bancos de dados saem do arquivo `.env` e passam a ficar criptografadas com a chave da própria máquina. O sistema continua ligando sozinho depois de uma queda de energia. Quem atualiza pelo `install.sh` não precisa fazer nada. Exige Ubuntu 24.04, Debian 12 ou mais novo.

### Melhorias
- As chaves da verificação em duas etapas ficam criptografadas no banco de dados.
- O registro de auditoria mostra o usuário nas tentativas de login que falharam.
- Respostas de erro e de login passam a revelar menos sobre o sistema.
- Scripts que entram com usuário e senha pela API precisam resolver o mesmo cálculo. Os tokens de API continuam funcionando como antes.

## 2.16.2 - 2026-12-26

### Melhorias
- **Sino de atualizações**: a faixa amarela do Painel dá lugar a um sino na barra do topo, ao lado do ícone de tema, em todas as páginas. O número mostra quantos equipamentos têm RouterOS ou RouterBOOT novo. Um clique abre a lista com a versão atual e a nova de cada um.

## 2.16.1 - 2026-12-26

### Melhorias
- **Saúde do servidor**: os cartões passam para a primeira linha do Painel, acima do resumo dos equipamentos.

## 2.16.0 - 2026-12-26

### Novidades
- **Saúde do servidor no Painel**: CPU, memória, tempo ligado, temperatura e disco da máquina onde o iTiger está instalado, no topo do Painel, com cartões iguais aos do Concentrador PPPoE. A leitura é feita a cada 15 segundos e não exige instalar nada. Servidores sem sensor de temperatura mostram que não informam. Usuários limitados a alguns sites não veem esses cartões.

## 2.15.0 - 2026-12-26

### Novidades
- **Gráficos de CPU, memória e temperatura**: a saúde do equipamento ao longo do tempo, de 1 hora a 30 dias, no Concentrador PPPoE e na Visão geral de cada equipamento. O gráfico de CPU mostra a média e o pico. As leituras que o painel já tinha guardado aparecem na hora.
- **Alerta de temperatura alta**: avisa quando um equipamento chega a 50 °C, em todos os que têm sensor. O limite muda em Configurações, Alertas.

### Melhorias
- O alerta de CPU alta passa a vir ligado, em 70% por 5 minutos seguidos. Quem já tinha ligado o alerta ou mudado o limite continua com a sua escolha.

## 2.14.1 - 2026-12-26

### Melhorias
- **Nome e sobrenome do usuário**: dois campos novos ao criar e ao editar um usuário, em Configurações, Usuários e perfis. Os dois são opcionais, e o nome aparece na lista, abaixo do usuário. Para entrar no painel, continua valendo o usuário.

## 2.14.0 - 2026-12-25

### Novidades
- **Saúde dos rádios do enlace**: a janela do enlace mostra CPU, memória, temperatura, tensão e tempo ligado do AP e do Station, com aviso quando a CPU, a memória ou a temperatura está alta. Aparece só o que cada rádio informa; muitos modelos não têm sensor de temperatura ou de tensão.

## 2.13.1 - 2026-12-25

### Melhorias
- **Desenvolvedor desta versão**: em Configurações, Organização, cartão mais limpo, com o nome completo e um QR code. Aponte a câmera do celular para salvar o contato.

## 2.13.0 - 2026-12-25

### Novidades
- **Apelido do enlace**: dê um nome curto a cada enlace na própria janela dele. O apelido vira o título, aparece na lista, na busca e nos alertas, e pode ser mudado ou apagado quando quiser. Ele fica só no painel: nada muda nos rádios.

### Melhorias
- **Nova janela do enlace**: qualidade, sinal e taxa dos dois lados em destaque, com os dois gráficos lado a lado, o mesmo instante marcado em ambos e as quedas sinalizadas. Com a janela aberta, os dados se atualizam sozinhos.
- Rádios que não informam CCQ mostram no lugar a qualidade informada pelo rádio ou o nível do sinal.

### Correções
- O SSID do enlace não aparecia em rádios com RouterOS 6.

## 2.12.0 - 2026-12-25

### Novidades
- **Enlaces PtP**: nova página em Monitoramento com os rádios ponto a ponto. O painel junta sozinho o lado AP e o lado Station e mostra a situação do enlace, o sinal e a taxa de cada lado, o histórico de até 30 dias e as quedas. Só lê os rádios: nada muda neles.
- Funciona com os pacotes wireless (RouterOS 6 e 7), wifi, wifiwave2 e 60 GHz. Os dados disponíveis dependem do modelo e da versão do rádio.
- **Alertas de enlace**: enlace fora do ar, enlace de volta, sinal abaixo do normal e taxa abaixo da normal, também pelo WhatsApp. O sinal é comparado com o normal daquele enlace na última semana, não com um limite fixo. O alerta de taxa vem desligado, porque ela também cai com pouco tráfego.
- Em cada enlace é possível desligar os alertas ou tirá-lo da lista.

### Melhorias
- A varredura agendada de APs e de espectro não usa mais os rádios de enlaces nem os equipamentos do tipo Rádios, porque ela derruba o enlace por alguns segundos. A varredura manual continua disponível, com o aviso.
- Um usuário limitado a alguns sites vê só o seu lado de um enlace entre sites. Os alertas desse enlace vão para quem recebe de todos os sites.

### Correções
- Um rádio em modo Station contava o AP do outro lado como um cliente conectado.

## 2.11.0 - 2026-12-25

### Novidades
- **Destinatários por site**: em Configurações, WhatsApp, cada destinatário recebe os alertas de todos os sites, que é o padrão, ou só dos sites marcados. Assim cada pessoa pode acompanhar os seus sites.
- **Usuário como destinatário**: escolha um usuário cadastrado, com o WhatsApp do cadastro dele, ou um contato avulso ou grupo. Se o número mudar no cadastro, os alertas acompanham. Um usuário limitado a alguns sites nunca recebe alertas dos outros.

### Melhorias
- O coordenador e o técnico de suporte da Organização continuam avisados de equipamento offline em todos os sites. Se um deles também for destinatário ativo com o mesmo número, vale o que foi escolhido em Destinatários.
- Avisos gerais do sistema, como falha no backup do painel, vão só para quem recebe de todos os sites.
- Os destinatários que já existem continuam recebendo de todos os sites.

## 2.10.0 - 2026-12-25

### Novidades
- **WhatsApp e e-mail do usuário**: em Configurações, Usuários e perfis, informe o WhatsApp e o e-mail ao criar ou editar um usuário. Os dois são opcionais e aparecem na lista, na nova coluna Contato. Cada e-mail só pode estar em um usuário. Por enquanto servem de cadastro: o sistema ainda não envia avisos para eles.

## 2.9.0 - 2026-12-25

### Novidades
- **Sites por usuário**: ao criar ou editar um usuário Leitura ou Operador, em Configurações, Usuários e perfis, marque os sites que ele pode acessar. Ele só vê e só mexe nos equipamentos, clientes, eventos, mapas e acessos desses sites. O Administrador sempre tem acesso a todos.
- Para um usuário novo, escolha os sites ou marque "Todos os sites": o painel não deixa mais criar um usuário com acesso a tudo sem querer. Os usuários que já existem continuam como estavam.

### Melhorias
- A lista de usuários mostra o perfil e os sites de cada um. O ícone de globo continua servindo para dar perfis diferentes em sites diferentes.
- Um usuário limitado a alguns sites não vê mais os botões de criar, renomear e excluir sites, que o servidor já recusava.

### Correções
- As janelas de manutenção de outros sites podiam ser lidas pela API por um usuário limitado a alguns sites.

## 2.8.2 - 2026-12-24

### Correções
- No Painel, o aviso de equipamentos sem resposta e a contagem de alertas críticos ainda apareciam em inglês no modo português. Outros contadores curtos do painel também foram traduzidos.

## 2.8.1 - 2026-12-24

### Melhorias
- **Tradução do painel completada**: firewall, VLANs, portas, bridges, rádios, roteamento, certificados, firmware, Túneis e PPP, topologia e Configurações agora aparecem em português, com cabeçalhos de tabela, botões e janelas. Termos do RouterOS, como bridge e firewall, continuam em inglês.
- Os avisos de Segurança, da Saúde da configuração e do Change Guard, e os erros mais comuns do servidor, também saem em português. Alguns avisos raros ainda podem aparecer em inglês.
- Tempos como "há 3 minutos" e as datas do painel seguem o idioma escolhido.

## 2.8.0 - 2026-12-24

### Novidades
- **Português e inglês**: escolha o idioma pela bandeira em Configurações, Geral. Cada usuário tem o seu, guardado na conta, e a troca é na hora. Quem não mexer continua em português. Algumas telas técnicas ainda aparecem em inglês no modo português.
- **Idioma da empresa**: o administrador define o idioma das mensagens de WhatsApp e das contas que ainda não escolheram um. Textos de mensagem editados por você ficam como estão.

### Melhorias
- As datas seguem o idioma do painel, mesmo que o navegador esteja em outro.

## 2.7.0 - 2026-12-24

### Novidades
- **Saúde do roteador no Concentrador PPPoE**: uso de CPU, memória, tempo ligado, temperatura e versão no alto da página, nos mesmos cartões da página do equipamento. Em modelos sem sensor, o cartão de temperatura avisa que o modelo não informa.

### Melhorias
- A lista de clientes do concentrador tem páginas de 20, 50 ou 100 clientes. Busca, filtros e ordenação continuam valendo para todos.
- O gráfico de temperaturas dos equipamentos passa a funcionar também com o RouterOS 6.

### Correções
- O tempo ligado aparecia em inglês na página do equipamento.

## 2.6.0 - 2026-12-24

### Novidades
- **Concentrador PPPoE**: painel para acompanhar os clientes autenticados no próprio MikroTik por PPPoE, L2TP e outros serviços PPP. Mostra quem está conectado, há quanto tempo, o endereço, a velocidade e o consumo de cada cliente, com histórico de conexões. Só lê o roteador, sem alterar nada nele.
- **Alerta de queda em massa**: avisa quando muitos clientes de um concentrador desconectam em até 10 minutos.
- **Clientes acompanhados**: marque um cliente com a estrela e receba um aviso quando ele cair e quando voltar.

## 2.5.0 - 2026-12-24

### Novidades
- **Versões e novidades**: uma página com as melhorias de cada versão e a data de cada uma. Quando há versão nova, ela mostra o que muda antes de você atualizar e o comando para isso. Um ponto azul no menu avisa.
- **Verificar agora**: procura uma versão nova na hora, sem esperar a verificação diária.

### Melhorias
- O sistema passa a ter numeração própria, a partir da 2.0.0.

### Correções
- Se o GitHub responde com erro, o sistema não conclui mais que já está na versão mais nova.

## 2.4.0 - 2026-12-24

### Novidades
- **Organização**: cadastro da empresa que usa o sistema, para qualquer país, com endereço pelo CEP no Brasil. O sistema pede esses dados no primeiro acesso.
- **Avisos ao coordenador e ao técnico de suporte** pelo WhatsApp quando um equipamento fica offline ou volta.
- Contatos do desenvolvedor, para suporte e customização.

## 2.3.0 - 2026-12-24

### Novidades
- **Painel GEO**: todos os equipamentos no mapa, com o status ao vivo. Um clique mostra há quanto tempo o equipamento caiu, o endereço e o contato no local.

## 2.2.0 - 2026-12-24

### Novidades
- **Local e contato**: endereço, coordenadas, responsável, WhatsApp e e-mail do lugar onde cada equipamento está instalado. Todos os campos são opcionais.

### Melhorias
- A licença e os créditos ficam no rodapé das páginas.

## 2.1.0 - 2026-12-24

### Novidades
- **Alertas por WhatsApp**: avisos para pessoas e grupos pela sua Evolution API, com textos editáveis, histórico e reenvio automático.
- **Canais por alerta**: cada alerta sai só pelos canais que você escolher.

### Melhorias
- Configurações e nomes dos alertas em português.

### Correções
- Os alertas de CPU e memória altas podiam ser ligados, mas nunca disparavam. Agora avisam depois de 5 minutos seguidos acima do limite.

## 2.0.0 - 2026-12-24

### Novidades
- **Acesso remoto atrás de CGNAT**: o roteador abre um túnel WireGuard até o servidor e dispensa IP público. Winbox, WebFig, SSH e equipamentos da rede local são liberados com prazo para fechar.
- **Interface em português** nas telas principais.
- **Instalação e atualização com um comando** em Debian e Ubuntu.
- Nome e logotipo iTiger Router Controller, com o código-fonte aberto no GitHub.
