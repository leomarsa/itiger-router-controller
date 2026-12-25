# Organização

**Configurações → Organização** guarda os dados da empresa que usa o sistema: identificação, endereço, contatos,
coordenador do sistema e técnico de suporte. Administradores preenchem; operadores só consultam.

Enquanto o cadastro não existe, o administrador é levado a ele uma vez depois de entrar, e uma faixa no topo leva de
volta ao formulário. Nada fica bloqueado: um sistema atualizado de uma versão anterior continua funcionando.

São obrigatórios o país, o nome e o nome e WhatsApp do coordenador.

## Países

O cadastro aceita qualquer país. No Brasil, o CNPJ (também o novo, com letras) ou o CPF tem os dígitos conferidos, e o
estado sai de uma lista. Nos outros países, identificação fiscal, código postal e região ficam como foram digitados.
Fora do Brasil, os telefones começam com `+` e o código do país.

## Consulta de CEP

No Brasil, um CEP completo preenche rua, bairro, cidade e estado. Quem consulta é o servidor: primeiro o
[ViaCEP](https://viacep.com.br) e, se ele não responder, a [BrasilAPI](https://brasilapi.com.br). Só o CEP é enviado.
Para desligar, use **Configurações → Modo sem internet → Consulta de CEP**; o endereço passa a ser digitado.

## Avisos de equipamento offline

O coordenador e o técnico recebem um WhatsApp quando um equipamento fica offline e quando ele volta, sem precisar
entrar na lista de destinatários do WhatsApp. Eles são avisados de todos os sites. Quem também é
destinatário ativo recebe só o que foi escolhido lá, com os sites marcados. Para isso:

- a Evolution API precisa estar conectada em **Configurações → WhatsApp**;
- os alertas de equipamento offline e de volta precisam estar ligados para o WhatsApp em **Configurações → Alertas**.

O formulário avisa quando falta um dos dois. Desmarque a opção no formulário para não avisar essas pessoas.

## Onde ficam os dados

No banco deste servidor, e nos backups do sistema. Pela API: `GET` e `PUT /api/organization`.
