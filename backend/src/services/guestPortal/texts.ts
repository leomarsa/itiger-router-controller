/**
 * The texts a guest reads before registering: privacy notice (LGPD, Lei
 * 13.709/2018, arts. 9 and 18) and terms of use. They are drafts for the
 * venue's lawyer to check, filled in with who runs the network.
 *
 * What is between double braces is filled in when the page is saved, and the
 * result is kept as a version of its own: each registration points at the
 * exact words that guest saw.
 */
export const DEFAULT_PRIVACY = `AVISO DE PRIVACIDADE

1. Quem cuida dos seus dados
{{controlador}}, documento {{documento}}, é o controlador: decide como e por que os seus dados são usados neste Wi-Fi. O sistema iTiger Router Controller é a ferramenta usada para isso.
Contato para privacidade: {{contato}}.

2. Que dados usamos e para quê
- Nome e CPF: identificar quem usa a conexão e evitar cadastros repetidos ou falsos.
- Celular: falar com você sobre este acesso.
{{linha_endereco}}- Endereço da rede local, identificação do aparelho (MAC), data, hora e duração da conexão: liberar o acesso, proteger a rede e atender ordens legais.
- Data, hora e endereço IP em que você aceitou os termos: provar o aceite.
Não registramos os sites, aplicativos ou mensagens que você usa. Não usamos os seus dados para propaganda e não os vendemos.

3. Por que a lei permite
- Prestar o serviço que você pediu (LGPD, art. 7º, V).
- Segurança da rede e prevenção de uso indevido, por legítimo interesse (LGPD, art. 7º, IX).
- Cumprir obrigação legal ou ordem judicial (LGPD, art. 7º, II, e Marco Civil da Internet).

4. Com quem compartilhamos
Só com quem presta o serviço de tecnologia em nosso nome e com autoridades, quando a lei ou a Justiça exigir. {{linha_cep}}

5. Por quanto tempo guardamos
Por {{meses}} meses depois do seu último acesso. Depois disso, o sistema apaga tudo sozinho. Podemos guardar por mais tempo somente o que a lei ou uma ordem judicial exigir.

6. Como protegemos
O cadastro fica criptografado, só pessoas autorizadas o consultam e cada consulta fica registrada.

7. Seus direitos
Você pode pedir, sem pagar nada: confirmação e acesso aos dados, correção, exclusão do que não precisamos guardar, informação sobre compartilhamento e oposição ao uso. Use a página "Meus dados", neste site, ou o contato acima. Respondemos em até 15 dias. Você também pode reclamar à Autoridade Nacional de Proteção de Dados (ANPD), em gov.br/anpd.

8. Crianças e adolescentes
O cadastro é feito por quem tem 18 anos ou mais. Menores usam o acesso com autorização do responsável, que faz o cadastro com os próprios dados.

9. Cookie
Usamos um único cookie, necessário para você não preencher o cadastro de novo neste aparelho. Ele dura até 30 dias.`;

export const DEFAULT_TERMS = `TERMOS DE USO DO WI-FI

1. O serviço
{{controlador}}, documento {{documento}}, oferece acesso à internet por Wi-Fi neste local. O tempo de uso é o informado na tela ou no seu código.

2. Seu cadastro
Informe dados verdadeiros e seus. O acesso é pessoal. O responsável por um menor de 18 anos responde pelo uso que ele fizer.

3. O que não é permitido
Praticar crime, invadir sistemas, enviar vírus ou spam, violar direitos de outras pessoas ou prejudicar o uso dos demais. Podemos interromper o acesso de quem fizer isso.

4. Funcionamento
A velocidade varia com a quantidade de pessoas, a distância e a internet do local. Podem ocorrer interrupções. Se o acesso não funcionar como informado, fale com {{contato}}. Os seus direitos previstos no Código de Defesa do Consumidor continuam valendo.

5. Segurança
Redes de Wi-Fi abertas podem ser observadas por terceiros. Prefira sites com cadeado (https) e evite enviar dados sensíveis.

6. Privacidade
O uso dos seus dados está no Aviso de Privacidade, nesta página.

7. Lei
Valem as leis do Brasil. Você pode recorrer ao Procon e ao foro da sua cidade.`;

/** Added to the two texts while the page sells by Pix, whatever the venue wrote in them. */
const SALE_PRIVACY = `COMPRA DE ACESSO POR PIX
Na compra, usamos também o seu e-mail. O e-mail, o primeiro nome e o valor vão para o Mercado Pago, que gera a cobrança e recebe o pagamento, porque sem isso não há como vender (LGPD, art. 7º, V). {{linha_cobranca}}{{linha_whatsapp}}{{linha_aviso}}Guardamos o plano, o valor, a data e a situação da compra. Esse registro, sem o seu nome, pode ficar por mais tempo que o cadastro para cumprir obrigações fiscais e contábeis (LGPD, art. 7º, II). Não vemos nem guardamos os dados da sua conta no banco.`;
const SALE_TERMS = `COMPRA DE ACESSO POR PIX
Quem vende é {{controlador}}, documento {{documento}}, com endereço em {{endereco_vendedor}}. O preço, o tempo, a velocidade e a quantidade de aparelhos são os mostrados antes do pagamento. O acesso é liberado quando o Mercado Pago confirma o Pix, e o tempo conta da forma escrita ao lado do plano, explicada em "Como o seu tempo é contado".
Você pode desistir em até 7 dias depois da compra e receber o valor de volta (Código de Defesa do Consumidor, art. 49). Se o acesso não funcionar, você também pode pedir a solução ou o dinheiro de volta. Fale com {{contato}}.`;

export interface TextValues {
  /** Set while the page sells. */
  sellerAddress?: string; sendsCharge?: boolean; whatsapp?: boolean; warns?: boolean;
  controller: string; document: string; contact: string; months: number;
  askAddress: boolean; addressPurpose: string;
}

export const withSale = (which: 'privacy' | 'terms', text: string): string => `${text}\n\n${which === 'privacy' ? SALE_PRIVACY : SALE_TERMS}`;

const TIME_TITLE = 'COMO O SEU TEMPO É CONTADO';
/** Added to the terms of every page, whatever the venue wrote in them. */
const TIME_TERMS = `${TIME_TITLE}
O tempo começa no primeiro acesso com o código. Comprar e ainda não usar não gasta tempo. Cada plano conta de uma destas duas formas, escrita ao lado do preço, antes do pagamento, e na página da compra:
- Por uso, comum nos planos de horas: o tempo só passa enquanto você está conectado a este Wi-Fi, mesmo sem navegar. Se desconectar, ele para em poucos minutos, e você pode usar o restante depois, com o mesmo código. Há um prazo para isso, escrito ao lado do plano, que corre sem parar desde o primeiro acesso. Depois do prazo, o que sobrou não pode mais ser usado. Se o plano vale para mais de um aparelho, o tempo de todos é somado.
- Desde a ativação, comum nos planos de dias e eventos: o tempo corre sem parar desde o primeiro acesso, mesmo com o aparelho desconectado ou desligado. Exemplo: um plano de 1 dia ativado às 14h termina às 14h do dia seguinte.
O tempo grátis, quando existe, corre desde o primeiro acesso. Nos códigos entregues pelo local, vale a forma informada junto com o código.`;
export const withTime = (text: string): string => `${text}\n\n${TIME_TERMS}`;
export const explainsTime = (terms: string | undefined): boolean => terms?.includes(TIME_TITLE) === true;

/** Added to the privacy notice while the page keeps how much data each connection used. */
const USAGE_PRIVACY = `CONSUMO DO SEU ACESSO
Guardamos também quanto você baixou e enviou em cada conexão, para acompanhar o serviço, mostrar quanto falta do seu acesso e atender você (LGPD, art. 7º, V). É só a quantidade: os sites e aplicativos continuam sem registro. O prazo é o mesmo do cadastro.`;
export const withUsage = (text: string): string => `${text}\n\n${USAGE_PRIVACY}`;

export function fillText(template: string, v: TextValues): string {
  const values = new Map<string, string>([
    ['controlador', v.controller], ['documento', v.document], ['contato', v.contact], ['meses', String(v.months)], ['endereco_vendedor', v.sellerAddress ?? ''],
    ['linha_cobranca', v.sendsCharge ? 'Quando você libera a internet para pagar, enviamos os dados do Pix por WhatsApp ao celular do cadastro. ' : ''],
    ['linha_whatsapp', v.whatsapp ? 'Confirmado o pagamento, enviamos o código de acesso por WhatsApp ao celular do cadastro. ' : ''],
    ['linha_aviso', v.warns ? 'Perto do fim do acesso comprado, enviamos um único aviso por WhatsApp ao celular do cadastro. ' : ''],
    ['linha_endereco', v.askAddress ? `- Endereço, se você quiser informar: ${v.addressPurpose}.\n` : ''],
    ['linha_cep', v.askAddress ? 'Para preencher o endereço, só o CEP é consultado nos serviços ViaCEP ou BrasilAPI.' : ''],
  ]);
  return template.replace(/\{\{(\w+)\}\}/g, (all, key: string) => values.get(key) ?? all).trim();
}
