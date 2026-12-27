# Página do visitante

A página que o visitante vê ao entrar no Wi-Fi: ele se cadastra, aceita os termos e entra com um voucher ou com um
tempo grátis. Fica em **Wi-Fi de visitantes**: a
**Página do visitante** dentro de cada roteador, e a aba **Cadastros**.

A página roda separada do painel, em portas próprias. Por ela não se chega ao login, à API nem a nenhum arquivo do
painel. Enquanto nenhuma página está aberta, ela só responde 404.

## Colocar no ar

1. **DNS**: aponte um domínio só para isso, como `wifi.empresa.com.br`, para o IP público do servidor.
2. **Portas**: no roteador da internet, encaminhe a 443 para a `18443` e a 80 para a `18080` deste servidor. Nunca
   encaminhe as portas do painel.
3. **Domínio**: escreva o domínio na aba Página do visitante. Com a opção do Let's Encrypt ligada, o certificado é pedido e
   renovado sozinho, pela porta 80. Sem um certificado válido, o celular do visitante mostra um aviso de segurança.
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
| Nome, CPF e celular | Sempre. O CPF é conferido pelos dígitos, sem consulta a nenhum serviço |
| Endereço | Só se a opção estiver ligada, e nunca é obrigatório. O CEP preenche a rua pelo ViaCEP ou BrasilAPI |
| Aparelho (MAC), IP na rede, início e fim da conexão | Registrados pelo sistema. Os sites visitados não são |

O tempo grátis vale uma vez por CPF e por aparelho no intervalo escolhido. Voltando em até 30 dias no mesmo aparelho, o
visitante não preenche tudo de novo, a menos que os textos tenham mudado.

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
