import * as http from 'http';
import type { AddressInfo } from 'net';

/** A stand-in for an Evolution API 2.3.7 server, with one instance named "itiger" and the key "key-1". */
export class FakeEvolution {
  state: string | undefined = 'open';
  sent: Array<{ number: string; text: string }> = [];
  /** Answer the next sends with this status instead of taking them. */
  failWith: number | null = null;
  private readonly server = http.createServer((req, res) => {
    const answer = (code: number, body: unknown) => { res.statusCode = code; res.end(JSON.stringify(body)); };
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const [path] = (req.url ?? '').split('?');
      if (req.headers.apikey !== 'key-1') return answer(401, { status: 401, error: 'Unauthorized' });
      if (path === '/instance/fetchInstances') {
        return answer(200, [{ name: 'itiger', ownerJid: '5565999990000@s.whatsapp.net', profileName: 'NOC', token: 'key-1' }]);
      }
      if (!path.endsWith('/itiger')) return answer(404, { status: 404, error: 'Not Found' });
      if (path.startsWith('/instance/connectionState/')) return answer(200, { instance: { instanceName: 'itiger', state: this.state } });
      if (path.startsWith('/instance/connect/')) return answer(200, { base64: 'data:image/png;base64,iVBORw0KGgo=', count: 1 });
      if (path.startsWith('/group/fetchAllGroups/')) {
        return answer(200, [{ id: '120363025246125486@g.us', subject: 'NOC' }, { id: 'javascript:1', subject: 'x' }]);
      }
      if (this.failWith) return answer(this.failWith, { status: this.failWith, response: { message: ['Connection Closed'] } });
      const body = JSON.parse(raw) as { number: string; text: string };
      if (body.number === '5565900000000') return answer(400, { status: 400, response: { message: [{ exists: false, number: body.number }] } });
      this.sent.push(body);
      return answer(201, { status: 'PENDING' });
    });
  });

  async listen(): Promise<string> {
    await new Promise<void>((done) => { this.server.listen(0, '127.0.0.1', done); });
    return `http://evo.lan:${(this.server.address() as AddressInfo).port}`;
  }

  close(): Promise<void> {
    return new Promise((done) => { this.server.close(() => done()); });
  }
}
