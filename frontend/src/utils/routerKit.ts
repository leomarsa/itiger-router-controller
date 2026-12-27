import type { KitProblem, KitStep } from '../services/api';

/** What each step of the automatic configuration does, for someone who doesn't know RouterOS. */
export function stepText(s: KitStep): string {
  switch (s.code) {
    case 'internet': return s.online
      ? `Manter a entrada de internet como está, hoje pela porta ${s.port}.`
      : `Manter a porta ${s.port} como está. A RB ainda não tem saída para a internet: sem ela, os visitantes não navegam.`;
    case 'dns': return 'Responder às consultas de DNS dos visitantes, e de mais ninguém.';
    case 'bridge': return [`Usar a bridge-Hotspot para os visitantes, com ${s.ports.join(', ')}.`,
      ...s.moved.map((m) => `A porta ${m.port} sai da bridge ${m.from}.`)].join(' ');
    case 'hotspot': return [`Criar a rede dos visitantes em ${s.gateway}, com ${s.guests} endereços, e ligar o hotspot.`,
      s.rate ? `Limite por visitante: ${s.rate}.` : 'Sem limite de velocidade.'].join(' ');
    case 'masquerade': return 'Criar o NAT para os visitantes saírem para a internet.';
    case 'isolation': return 'Impedir que os visitantes cheguem à sua rede e à própria RB.';
    case 'fasttrack': return 'Fazer o limite de velocidade valer mesmo com o FastTrack ligado.';
  }
}

export function problemText(p: KitProblem): string {
  switch (p.code) {
    case 'version': return `Atualize o RouterOS desta RB: ela tem a versão ${p.version}, e é preciso a 7.9 ou mais nova.`;
    case 'hotspot': return `Esta RB já tem um hotspot (${p.name}), então ela não foi alterada.`;
    case 'device_mode': return 'Esta RB está com o hotspot bloqueado de fábrica. No terminal dela, use /system device-mode update hotspot=yes, aperte o botão físico (ou desligue e ligue da tomada) em até 5 minutos e confira de novo.';
    case 'unreachable': return 'Não deu para saber por qual porta esta RB está ligada à rede.';
    case 'dhcp': return `A bridge-Hotspot já tem um servidor DHCP (${p.name}). Remova-o da RB e confira de novo: o iTiger cria o dele.`;
    case 'no_ports': return 'Não há porta livre para os visitantes. O servidor chega a esta RB pela mesma bridge das outras portas, ou todas já estão em uso.';
    case 'choose_port': return 'Escolha a porta onde está o ponto de acesso.';
    case 'bad_port': return `A porta ${p.port} não está livre. Escolha outra.`;
    case 'bad_network': return 'Use um endereço privado que seja o primeiro da rede, como 10.50.0.1/24.';
    case 'overlap': return `A rede dos visitantes se mistura com ${p.network}, que já está em uso. Escolha outra.`;
    case 'bad_rate': return 'Escreva a velocidade como 10M/10M, ou deixe vazio para não limitar.';
    default: return 'Não foi possível configurar esta RB.';
  }
}
