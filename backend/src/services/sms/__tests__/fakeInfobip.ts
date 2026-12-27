import * as http from 'http';
import type { AddressInfo } from 'net';

/** A stand-in for the two Infobip calls the panel makes, with the key "key-1". */
export class FakeInfobip {
  sent: Array<{ sender: string; to: string; text: string }> = [];
  /** The status name and group the next messages get. */
  status = { groupId: 1, name: 'PENDING_ACCEPTED' };
  http = 200;
  reports: Array<{ messageId: string; status: { groupId: number; name: string } }> = [];
  private readonly server = http.createServer((req, res) => {
    const answer = (code: number, body: unknown) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)); };
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.headers.authorization !== 'App key-1') return answer(401, { errorCode: 'E401', description: 'secret detail' });
      if (this.http !== 200) return answer(this.http, { errorCode: 'E', description: 'secret detail' });
      if (req.method === 'GET' && req.url?.startsWith('/sms/3/reports?')) {
        const id = new URL(req.url, 'http://x').searchParams.get('messageId');
        return answer(200, { results: this.reports.filter((r) => r.messageId === id) });
      }
      if (req.method !== 'POST' || req.url !== '/sms/3/messages') return answer(404, {});
      const [m] = (JSON.parse(raw) as { messages: Array<{ sender: string; destinations: Array<{ to: string }>; content: { text: string } }> }).messages;
      this.sent.push({ sender: m.sender, to: m.destinations[0].to, text: m.content.text });
      return answer(200, { bulkId: 'b', messages: [{ messageId: `m-${this.sent.length}`, status: this.status, destination: m.destinations[0].to }] });
    });
  });

  /** The six digits in the last message. */
  code = (): string => /\b\d{6}\b/.exec(this.sent[this.sent.length - 1]?.text ?? '')?.[0] ?? '';

  async listen(): Promise<string> {
    await new Promise<void>((done) => { this.server.listen(0, '127.0.0.1', done); });
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  close(): Promise<void> {
    return new Promise((done) => { this.server.close(() => done()); });
  }
}
