/**
 * What our modules say in Portuguese, in English. `{0}` stands for a value,
 * which is translated too when it is itself one of these texts. A test finds
 * the messages that are missing here.
 */
const MESSAGES: ReadonlyArray<readonly [string, string]> = [
  // Remote access
  ['O roteador não respondeu pelo túnel.', "The router didn't answer through the tunnel."],
  ['Informe um nome de domínio ou um IPv4, sem http:// e sem porta.', 'Enter a domain name or an IPv4 address, without http:// and without a port.'],
  ['Dê um nome de até 100 caracteres ao roteador.', 'Give the router a name of up to 100 characters.'],
  ['Roteador não encontrado.', 'Router not found.'],
  ['Seu perfil não permite esta ação.', "Your role doesn't allow this action."],
  ['Exclua o equipamento na lista de equipamentos. O túnel é cortado junto.', 'Delete the device in the device list. Its tunnel is cut too.'],
  ['Equipamento não encontrado.', 'Device not found.'],
  ['Informe o IP que vai se conectar.', 'Enter the IP that will connect.'],
  ['A duração vai de 1 a 12 horas.', 'The duration goes from 1 to 12 hours.'],
  ['Informe um IPv4 da rede interna e uma porta de 1 a 65535.', 'Enter an IPv4 address on the local network and a port from 1 to 65535.'],
  ['Acesso não encontrado.', 'Access not found.'],
  ['O roteador não tem o serviço {0}.', "The router doesn't have the {0} service."],
  ['O serviço {0} está desligado neste roteador. Para ligar: /ip service enable {1}', 'The {0} service is off on this router. To turn it on: /ip service enable {1}'],
  ['O túnel ainda não respondeu.', "The tunnel hasn't answered yet."],
  ['O túnel não foi preparado.', "The tunnel wasn't set up."],
  ['Este roteador já está no painel como {0}. Exclua o cadastro antigo para usar o túnel.', 'This router is already in the panel as {0}. Delete the old entry to use the tunnel.'],
  ['erro desconhecido', 'unknown error'],
  ['Informe primeiro o endereço público deste servidor.', "Enter this server's public address first."],
  ['Não há mais endereços livres no túnel.', 'There are no free addresses left on the tunnel.'],
  ['Não foi possível reservar um endereço. Tente de novo.', 'Could not reserve an address. Try again.'],
  ['Este equipamento não usa o túnel.', "This device doesn't use the tunnel."],
  ['O túnel não está disponível: {0}', "The tunnel isn't available: {0}"],
  ['Serviço desconhecido.', 'Unknown service.'],
  // Organization, and a device's place and contact
  ['CEP inválido. Ele tem 8 números.', 'Invalid CEP. It has 8 digits.'],
  ['A consulta de CEP está desligada em Configurações, Modo sem internet.', 'CEP lookup is turned off in Settings, Dark Site Mode.'],
  ['CEP não encontrado. Confira os números ou preencha o endereço.', 'CEP not found. Check the digits or fill in the address.'],
  ['A consulta de CEP não respondeu. Preencha o endereço ou tente de novo.', "The CEP lookup didn't answer. Fill in the address or try again."],
  ['Razão social', 'Legal name'],
  ['Nome fantasia', 'Trade name'],
  ['Identificação fiscal', 'Tax ID'],
  ['Inscrição estadual', 'State registration'],
  ['Código postal', 'Postal code'],
  ['Endereço', 'Address'],
  ['Número', 'Number'],
  ['Complemento', 'Apartment, suite, etc.'],
  ['Bairro', 'District'],
  ['Cidade', 'City'],
  ['Estado', 'State'],
  ['Telefone', 'Phone'],
  ['E-mail', 'Email'],
  ['Site', 'Website'],
  ['Contato', 'Contact'],
  ['Nome do coordenador', "Coordinator's name"],
  ['WhatsApp do coordenador', "Coordinator's WhatsApp"],
  ['Nome do técnico de suporte', "Support technician's name"],
  ['WhatsApp do técnico de suporte', "Support technician's WhatsApp"],
  ['Site inválido. Use o formato www.empresa.com.br.', 'Invalid website. Use the format www.company.com.'],
  ['E-mail inválido. Use o formato nome@empresa.com.br.', 'Invalid email. Use the format name@company.com.'],
  ['CNPJ ou CPF inválido. Confira os números.', 'Invalid CNPJ or CPF. Check the digits.'],
  ['Escolha o país.', 'Choose the country.'],
  ['Escolha o estado.', 'Choose the state.'],
  ['Informe a razão social ou o nome.', 'Enter the legal name or the full name.'],
  ['Informe o nome e o WhatsApp do coordenador do sistema.', "Enter the system coordinator's name and WhatsApp."],
  ['{0} inválido. Use DDD e número, como 65 99999-1234.', '{0}: invalid number. Use the area code and number, such as 65 99999-1234.'],
  ['{0} inválido. Comece com + e o código do país, como +351 912 345 678.', '{0}: invalid number. Start with + and the country code, such as +351 912 345 678.'],
  ['{0}: valor inválido.', '{0}: invalid value.'],
  ['{0}: no máximo {1} caracteres.', '{0}: {1} characters at most.'],
  ['Coordenadas inválidas. Use latitude e longitude, como -15.6010, -56.0974.', 'Invalid coordinates. Use latitude and longitude, such as -15.6010, -56.0974.'],
  ['Informe a latitude e a longitude juntas.', 'Enter the latitude and longitude together.'],
  ['Informe o número de uma pessoa, não o de um grupo.', "Enter a person's number, not a group's."],
  // Dark Site Mode
  ['Consulta de CEP', 'CEP (Brazilian postal code) lookup'],
  ['Em Configurações, Organização, o endereço passa a ser digitado. Ligada, o CEP é enviado ao ViaCEP ou, se ele não responder, à BrasilAPI.',
    "In Settings, Organization, the address has to be typed. When this is on, the CEP is sent to ViaCEP or, if it doesn't answer, to BrasilAPI."],
  // WhatsApp
  ['Teste o WhatsApp em Configurações → WhatsApp.', 'Test WhatsApp in Settings → WhatsApp.'],
  ['Salve a conexão com a Evolution API primeiro.', 'Save the Evolution API connection first.'],
  ['Salve a conexão com a Evolution API antes de testar.', 'Save the Evolution API connection before testing.'],
  ['Informe o nome da instância.', 'Enter the instance name.'],
  ['Digite a própria chave (API key).', 'Type the API key itself.'],
  ['O servidor mudou. Digite a chave (API key) de novo.', 'The server changed. Type the API key again.'],
  ['Informe a chave (API key).', 'Enter the API key.'],
  ['A chave (API key) tem um caractere inválido.', 'The API key has an invalid character.'],
  ['Mensagem não encontrada.', 'Message not found.'],
  ['(vazio)', '(empty)'],
  ['Número de WhatsApp inválido: {0}. Use DDD e número, como 65 99999-1234.',
    'Invalid WhatsApp number: {0}. Use the area code and number, such as 65 99999-1234. Outside Brazil, start with + and the country code.'],
  ['Informe o endereço do servidor da Evolution API.', "Enter the Evolution API server's address."],
  ['O endereço do servidor é inválido. Ele começa com http:// ou https://.', "The server's address is invalid. It starts with http:// or https://."],
  ['O endereço do servidor deve começar com http:// ou https://.', "The server's address must start with http:// or https://."],
  ['Informe só o endereço do servidor, sem usuário, senha ou parâmetros.', "Enter only the server's address, without a username, password or parameters."],
  ['A lista de destinatários é inválida.', 'The recipient list is invalid.'],
  ['São no máximo {0} destinatários.', 'There can be {0} recipients at most.'],
  ['O número {0} está repetido.', 'The number {0} is repeated.'],
  ['Os textos das mensagens são inválidos.', 'The message texts are invalid.'],
  ['Cada texto tem no máximo {0} caracteres.', 'Each text has {0} characters at most.'],
  ['Esse endereço aponta para o próprio painel. Use o IP ou o domínio do servidor da Evolution API.',
    "That address points at the panel itself. Use the Evolution API server's IP or domain."],
  ['Não foi possível encontrar o servidor {0}.', 'Could not find the server {0}.'],
  ['A resposta da Evolution API foi interrompida.', "The Evolution API's answer was cut off."],
  ['A Evolution API não respondeu a tempo.', "The Evolution API didn't answer in time."],
  ['O certificado HTTPS do servidor da Evolution API não é válido.', "The Evolution API server's HTTPS certificate isn't valid."],
  ['Não foi possível conectar ao servidor da Evolution API.', 'Could not connect to the Evolution API server.'],
  ['A Evolution API recusou a chave (API key) para essa instância.', 'The Evolution API refused the API key for this instance.'],
  ['Instância não encontrada nesse servidor. Confira o nome e o endereço.', 'Instance not found on that server. Check the name and the address.'],
  ['A Evolution API respondeu com erro HTTP {0}.', 'The Evolution API answered with HTTP error {0}.'],
  ['Esse endereço não respondeu como uma Evolution API.', "That address didn't answer like an Evolution API."],
  ['A instância não está conectada ao WhatsApp. Conecte o celular pelo QR code.', "The instance isn't connected to WhatsApp. Connect the phone with the QR code."],
  ['Não foi possível listar os grupos. Tente de novo em um minuto.', 'Could not list the groups. Try again in a minute.'],
  ['Esse número não tem WhatsApp.', "That number isn't on WhatsApp."],
  ['A Evolution API recusou o envio (HTTP {0}).', 'The Evolution API refused to send it (HTTP {0}).'],
  ['O WhatsApp foi removido das configurações.', 'WhatsApp was removed from the settings.'],
  ['Não foi entregue em 24 horas.', "It wasn't delivered within 24 hours."],
  ['{0} Não foi entregue em 24 horas.', "{0} It wasn't delivered within 24 hours."],
];

const EXACT = new Map(MESSAGES);
const PATTERNS = MESSAGES.filter(([pt]) => pt.includes('{0}')).map(([pt, en]) => ({ parts: pt.split(/\{\d\}/), en }));

/** The values between a pattern's fixed parts, or null when the text isn't of that pattern. */
function valuesIn(text: string, parts: string[]): string[] | null {
  const [first, ...rest] = parts;
  if (!text.startsWith(first!)) return null;
  const values: string[] = [];
  let at = first!.length;
  for (const [i, part] of rest.entries()) {
    const last = i === rest.length - 1;
    const end = last ? text.length - part.length : text.indexOf(part, at);
    if (end < at || (last && !text.endsWith(part))) return null;
    values.push(text.slice(at, end));
    at = end + part.length;
  }
  return values;
}

/** One of our messages in English; any other text as it is. */
export function toEnglish(text: string): string {
  const exact = EXACT.get(text);
  if (exact !== undefined) return exact;
  for (const { parts, en } of PATTERNS) {
    const values = valuesIn(text, parts);
    if (values) return en.replace(/\{(\d)\}/g, (_m, i: string) => toEnglish(values[Number(i)] ?? ''));
  }
  return text;
}
