# Página do visitante

A página que o visitante vê ao entrar no Wi-Fi: ele se cadastra, aceita os termos e entra com um voucher, com um
tempo grátis ou com um plano pago por Pix. Fica em **Sem fio > Wi-Fi de
visitantes**, na **Página do visitante** de cada roteador. Os planos, as vendas, o uso e os cadastros ficam em
**Sem fio > Financeiro WiFi**.

A página roda separada do painel, em portas próprias. Por ela não se chega ao login, à API nem a nenhum arquivo do
painel. Enquanto nenhuma página está aberta, ela só responde 404.

## Colocar no ar

1. **DNS**: aponte um domínio só para isso, como `wifi.empresa.com.br`, para o IP público do servidor.
2. **Portas**: no roteador da internet, encaminhe a 443 para a `18443` e a 80 para a `18080` deste servidor. Nunca
   encaminhe as portas do painel.
3. **Domínio**: escreva o domínio na aba Página do visitante. Com a opção do Let's Encrypt ligada, o certificado é pedido e
   renovado sozinho, pela porta 80. Sem um certificado válido, o celular do visitante mostra um aviso de segurança. Se o
   pedido falhar, a tela diz o motivo e deixa pedir de novo na hora.
4. **Página**: escolha o modelo, o logo e os textos, preencha quem é o responsável pelos dados e mande os textos para
   revisão de um advogado.
5. **Abrir**: marque a página como aberta, confirme que os textos foram revisados e salve.
6. **Roteador**: use o botão **Usar no roteador**. O painel guarda a configuração anterior e a devolve em **Tirar do roteador**.

O hotspot precisa de RouterOS 7.9 ou mais novo. O roteador só muda quando alguém usa esses botões.

Se o roteador está na mesma rede do servidor, o painel cria nele as regras que levam o visitante direto ao servidor, sem
depender do IP público. O próprio roteador vigia esse caminho: levado para outro local, ele desliga as regras em poucos
minutos e passa a usar o endereço público. Ao mudar o servidor de IP, use **Atualizar no roteador**.

As portas mudam com `GUEST_HTTP_PORT` e `GUEST_HTTPS_PORT`, e `GUEST_BIND_ADDRESS` escolhe em que endereço do servidor elas ficam.

## O que é pedido

| Dado | Quando |
|------|--------|
| Nome, sobrenome, CPF e WhatsApp/celular | Sempre, todos obrigatórios. O CPF é conferido pelos dígitos, sem consulta a nenhum serviço; o celular, pelo DDD e pelos 9 dígitos |
| E-mail | Só na compra por Pix: o Mercado Pago exige um para gerar a cobrança |
| Endereço | Só se a opção estiver ligada, e nunca é obrigatório. O CEP preenche a rua pelo ViaCEP ou BrasilAPI |
| Aparelho (MAC), IP na rede, início e fim da conexão | Registrados pelo sistema. Os sites visitados não são |
| Quanto foi baixado e enviado | Só com **Guardar o consumo de cada acesso** marcado |

O tempo grátis vale uma vez por CPF e por aparelho no intervalo escolhido. Voltando em até 30 dias no mesmo aparelho, o
visitante não preenche tudo de novo, a menos que os textos tenham mudado.

## Vender por Pix

Por enquanto, só com o Mercado Pago.

1. No Mercado Pago, cadastre uma chave Pix na conta. Sem ela, a cobrança não é gerada.
2. Em **Configurações, Gateway de Pagamento**, adicione a conta com o Access Token. Comece com uma chave de teste.
3. Em **Financeiro WiFi, Planos**, cadastre nome, valor, duração, como o tempo conta e velocidade, ou crie a tabela pronta e mude o que quiser.
4. Na **Página do visitante** do roteador, marque **Vender os planos por Pix**, escolha a conta que recebe e informe o
   endereço de quem vende. Só o administrador geral liga a venda ou troca a conta.
5. Se a tela pedir, use **Atualizar no roteador**: as páginas novas levam o visitante de volta à compra.

O visitante escolhe o plano, faz o cadastro e recebe o Pix, com copia e cola e QR Code, válido por 30 minutos. Como o
celular dele ainda não tem internet, um botão copia o código e libera alguns minutos (3, por padrão) para abrir o app do banco a
cada toque. Em **Vezes por dia**, dá para limitar por CPF e por aparelho; sem limite, alguém pode navegar sem pagar. O servidor pergunta ao Mercado Pago se o Pix foi pago, então não é preciso
configurar webhook, mas o servidor precisa alcançar `api.mercadopago.com`. Pago, o visitante recebe um código com o tempo,
a velocidade e o número de aparelhos do plano. Se o roteador estiver fora do ar, o código é criado quando ele voltar.

Com **Enviar os dados do Pix por WhatsApp quando o visitante liberar a internet para pagar** marcado, o toque em
**Copiar o código e liberar a internet** também envia, uma vez por compra, para o celular do cadastro
o plano, o valor e a validade, e em outra mensagem só o código copia e cola, fácil de copiar. Só sai para quem o roteador
vê conectado ao hotspot, e cada número recebe no máximo 5 por hora e 15 por dia, para ninguém usar a página para
incomodar outras pessoas. O e-mail que o comprador recebe é do Mercado Pago, não do painel. Nas páginas criadas antes da
versão 2.34.0 a opção vem desligada: marque, revise os textos e salve.

Se a mensagem não chegar, abra a venda em **Financeiro WiFi**, na aba **Pagamentos**: ela diz se o Pix foi enviado ou por que não foi.

Em alguns celulares Android, copiar um código Pix abre sozinha a tela de pagamento da Carteira do Google. Ela não é desta
página: basta fechá-la e pagar pelo app do banco.

A tela e a mensagem avisam que o acesso temporário dura só os minutos para pagar, que depois a internet é bloqueada de
novo e que o voucher só sai após o pagamento. Quem paga quando esses minutos já acabaram, ou estão no último, recebe o
mesmo tempo mais uma vez, para o WhatsApp com o voucher chegar. O tempo comprado só começa com o voucher.

Com **Enviar o código por WhatsApp** marcado, o código também vai para o celular do cadastro, pelo mesmo WhatsApp dos
alertas. O acesso não espera a mensagem: se ela falhar, o painel tenta de novo por até um dia, e o código continua na
página da compra. Nas páginas criadas antes da versão 2.28.0 a opção vem desligada, porque ligá-la muda o aviso de
privacidade: marque, confirme que os textos foram revisados e salve.

Com **Avisar por WhatsApp cerca de 15 minutos antes de o acesso terminar** marcado, cada compra recebe um único aviso.
Nos planos desde a ativação, ele sai 15 minutos antes do fim. Nos planos por uso, sai quando restam 15 minutos conectado
ou quando faltam 15 minutos para vencer o prazo de uso, o que vier primeiro; com vários aparelhos ligados, a conta
considera que eles gastam o tempo juntos. Planos de menos de 30 minutos não têm aviso, e ele não é enviado quando faltam menos de 3
minutos. Nas páginas criadas antes da versão 2.33.0 esta opção também vem desligada, e só vale para as compras feitas
depois de ligada.

O dinheiro cai direto na sua conta do Mercado Pago. A devolução é feita por lá: a lei dá 7 dias de desistência nas compras
pela internet, e a página da compra mostra isso ao visitante, com o seu contato e o número do pedido. Mudar o preço de um
plano não altera as compras já feitas.

Em **WhatsApp de atendimento**, o número aparece com link na página de acesso e na da compra, e também nas mensagens de WhatsApp.
Sem ele, aparece o contato para privacidade.

## Como o tempo conta

Cada plano escolhe uma forma:

- **Por uso**, sugerida para planos de horas: o tempo só passa enquanto o visitante está conectado. O plano tem também um
  prazo para usar, contado desde o primeiro acesso (24 horas, por padrão); depois dele, o que sobrou se perde.
- **Desde a ativação**, sugerida para diárias e eventos: corre sem parar desde o primeiro acesso.

O roteador soma o tempo conectado e corta no limite. O prazo é controlado pelo servidor, que confere a cada minuto: se ele
não alcançar o roteador, o código continua valendo até o limite de tempo conectado. Um aparelho que sai sem avisar leva
cerca de 2 minutos para ser desconectado, e esse tempo conta.

A regra aparece ao lado de cada plano, na página da compra e nos termos de uso; o WhatsApp com o código traz um resumo. Nas páginas
abertas antes da versão 2.30.0, os planos por uso só aparecem depois que você confere os textos novos, marca que foram
revisados e salva a página. Os visitantes fazem o aceite de novo no próximo acesso. O que já foi vendido não muda.

## Acompanhar o uso

Em **Financeiro WiFi**, a aba **Histórico de uso** mostra cada acesso de cada visitante: quando usou, por quanto tempo ficou online, quanto baixou e
enviou, e quanto falta, mesmo com ele desconectado. Dá para filtrar por período, situação e roteador, e buscar por código,
CPF ou aparelho. O nome abre o cadastro, com o uso e as conexões dele. Só administradores veem, e cada consulta fica na
auditoria. Os números são lidos dos roteadores a cada minuto, então o último minuto de uma conexão pode ficar de fora.

O consumo só é guardado com **Guardar o consumo de cada acesso** marcado na página do visitante, porque o aviso de
privacidade precisa dizer isso. Nas páginas criadas antes da versão 2.30.0 a opção vem desligada. Os sites visitados nunca
são registrados. Quem entra sem passar pela página do visitante não aparece no histórico.

## Acompanhar as vendas

Em **Sem fio > Financeiro WiFi**, só para o administrador geral, as abas **Resumo** e **Faturamento** somam as vendas pagas: faturamento, líquido, taxas, devoluções, número de
vendas e valor médio, comparados com o período anterior, com gráficos por dia, semana ou mês, por plano, por roteador e por
horário, uma tabela por período e uma planilha. A venda conta no dia em que foi paga, e a devolução, no dia da venda. A taxa vem do Mercado Pago, minutos
depois do pagamento; enquanto ela não chega, a tela diz quantas faltam. Taxa de saque e impostos ficam de fora.

A aba **Pagamentos**, só para o administrador geral, mostra cada cobrança com data, plano, roteador, valor e situação, e os
totais do período. A busca aceita o número que aparece na página da compra, o código no gateway e o código de acesso.
No alto, ela mostra o recebido, a
conversão (das cobranças pagas ou vencidas, quantas foram pagas), o valor que venceu sem pagamento, o tempo que metade de quem
paga leva, no máximo, e as cobranças por dia. Tocar em uma situação filtra a lista. **Baixar planilha** gera um arquivo com o que está filtrado. As vendas de teste ficam separadas das de verdade.

O valor recebido desta aba não desconta a taxa do gateway. A devolução é feita no site do gateway: o painel a reconhece sozinho por
180 dias depois do pagamento, ou na hora com **Conferir no gateway**. A devolução não corta o acesso.

A lista não mostra quem comprou. Para isso, abra a venda e use **Ver o cadastro**: a consulta fica na auditoria. Quando o
cadastro é apagado, a venda continua, sem o nome.

## Privacidade

- O cadastro fica criptografado no banco, e o CPF é encontrado por um código que não permite descobrir o número.
- Só administradores veem os cadastros. A lista mostra o CPF escondido, e cada consulta fica na auditoria.
- Cada mudança nos textos vira uma versão nova. O cadastro aponta para a versão que a pessoa aceitou.
- Depois do prazo escolhido (12 meses sem acesso, por padrão), cadastro e conexões são apagados sozinhos.
- Pela página **Meus dados**, o visitante pede para ver, corrigir ou apagar o que é dele. O pedido aparece na aba
  Cadastros com o prazo de 15 dias (LGPD, art. 19). O sistema não envia a resposta: quem responde é você.
- Backups do banco também contêm os cadastros. Apague os antigos no mesmo prazo.

Os textos que vêm prontos são minutas. O sistema ajuda a cumprir a LGPD, mas não substitui um advogado nem garante que
não haverá reclamação ou processo.
