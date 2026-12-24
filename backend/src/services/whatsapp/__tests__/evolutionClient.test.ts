jest.mock('../../../utils/alertTarget', () => ({ resolveAlertTarget: async () => '127.0.0.1' }));
import { connectedAccount, connectionState, listGroups, pairingQr, requireOpen, sendText } from '../evolutionClient';
import { FakeEvolution } from './fakeEvolution';

const evo = new FakeEvolution();
let server = { server_url: '', instance: 'itiger', api_key: 'key-1' };
beforeAll(async () => { server = { ...server, server_url: await evo.listen() }; });
afterAll(() => evo.close());
beforeEach(() => { evo.state = 'open'; evo.failWith = null; evo.sent = []; });

it('reads the state, the account, the QR code and the groups, and nothing else', async () => {
  expect(await connectionState(server)).toBe('open');
  expect(await connectedAccount(server)).toEqual({ number: '5565999990000', profile: 'NOC' });
  expect(await pairingQr(server)).toBe('data:image/png;base64,iVBORw0KGgo=');
  expect(await listGroups(server)).toEqual([{ id: '120363025246125486@g.us', name: 'NOC' }]);
});
it('sends', async () => {
  await sendText(server, '5565999991234', 'oi');
  expect(evo.sent).toEqual([{ number: '5565999991234', text: 'oi' }]);
});
it('says what is wrong with the setup', async () => {
  await expect(connectionState({ ...server, api_key: 'x' })).rejects.toMatchObject({ kind: 'setup', message: expect.stringMatching(/recusou a chave/) });
  await expect(connectionState({ ...server, instance: 'x' })).rejects.toThrow(/Instância não encontrada/);
  evo.state = 'close';
  await expect(requireOpen(server)).rejects.toThrow(/não está conectada/);
  evo.state = '<b>';
  await expect(connectionState(server)).rejects.toThrow(/não respondeu como uma Evolution API/);
  await expect(connectionState({ ...server, server_url: 'http://evo.lan:1' })).rejects.toThrow(/Não foi possível conectar/);
});
it('tells a number without WhatsApp from a failure that may pass', async () => {
  await expect(sendText(server, '5565900000000', 'oi')).rejects.toMatchObject({ kind: 'recipient' });
  evo.failWith = 400;
  await expect(sendText(server, '5565999991234', 'oi')).rejects.toMatchObject({ kind: 'temporary' });
  await expect(sendText({ ...server, server_url: 'http://evo.lan:1' }, '5565999991234', 'oi')).rejects.toMatchObject({ kind: 'temporary' });
});
