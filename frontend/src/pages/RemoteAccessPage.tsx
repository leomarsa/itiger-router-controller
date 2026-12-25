import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, Copy, ExternalLink, FileCode, Loader2, PlugZap, Plus, Router, Trash2, X } from 'lucide-react';
import { cgnatApi, type CgnatPeer, type RemoteAccessInput } from '../services/api';
import { useCanWrite, useIsFleetAdmin } from '../hooks/useCanWrite';
import { accessTarget, timeLeft } from '../utils/remoteAccess';
import { LOCALE } from '../i18n/language';

const SERVICES: Record<string, string> = { winbox: 'Winbox', webfig: 'WebFig', ssh: 'SSH', lan: 'Rede local', lanweb: 'Rede local (web)' };

function errorText(err: unknown): string {
  const e = err as { response?: { data?: { error?: string } }; message?: string };
  return e.response?.data?.error ?? e.message ?? 'Erro desconhecido';
}

function CopyButton({ text, label = 'Copiar' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // The clipboard API needs HTTPS; the panel may be open over plain HTTP.
      const t = document.createElement('textarea');
      t.value = text;
      document.body.appendChild(t);
      t.select();
      document.execCommand('copy');
      t.remove();
    }
    setDone(true);
    setTimeout(() => setDone(false), 2000);
  };
  return (
    <button type="button" onClick={copy} className="btn-secondary inline-flex items-center gap-1.5">
      {done ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} {done ? 'Copiado' : label}
    </button>
  );
}

function Dialog({ title, onClose, wide, children }: { title: string; onClose: () => void; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 !m-0 bg-black/50 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className={`card w-full ${wide ? 'max-w-2xl' : 'max-w-md'} max-h-[90vh] overflow-y-auto p-5`}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold text-ink">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Fechar" className="text-ink-3"><X className="w-5 h-5" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

function ErrorNote({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-600 dark:text-red-400">
      <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" /> <div>{children}</div>
    </div>
  );
}

function ScriptDialog({ name, script, onClose }: { name: string; script: string; onClose: () => void }) {
  return (
    <Dialog title={`Script de ${name}`} onClose={onClose} wide>
      <ol className="list-decimal pl-5 text-sm text-ink-2 space-y-1 mb-3">
        <li>Abra o terminal do roteador (Winbox ou WebFig, menu New Terminal).</li>
        <li>Cole o script inteiro e aperte Enter.</li>
        <li>Em alguns segundos o roteador aparece aqui como conectado.</li>
      </ol>
      <textarea readOnly value={script} rows={12} className="input font-mono text-xs" onFocus={(e) => e.target.select()} aria-label="Script de adoção" />
      <p className="text-xs text-ink-3 mt-2">
        O script contém a chave deste roteador e só é mostrado agora. Se perder, gere outro. Precisa de RouterOS 7.
      </p>
      <div className="flex justify-end gap-3 mt-4">
        <CopyButton text={script} label="Copiar script" />
        <button type="button" onClick={onClose} className="btn-primary">Pronto</button>
      </div>
    </Dialog>
  );
}

function OpenAccessDialog({ peer, clientIp, onClose }: { peer: CgnatPeer; clientIp: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [service, setService] = useState<RemoteAccessInput['service']>('winbox');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('80');
  const [web, setWeb] = useState(true);
  const [ip, setIp] = useState(clientIp);
  const [hours, setHours] = useState(1);
  const open = useMutation({
    mutationFn: () => cgnatApi.open({
      device_id: peer.device_id!, service, client_ip: ip.trim(), hours, ...(service === 'lan' ? { host: host.trim(), port: Number(port), web } : {}),
    }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['cgnat-access'] }); onClose(); },
  });
  return (
    <Dialog title={`Acessar ${peer.name}`} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); open.mutate(); }}>
        <div>
          <label className="label" htmlFor="ra-service">O que acessar</label>
          <select id="ra-service" className="input" value={service} onChange={(e) => setService(e.target.value as RemoteAccessInput['service'])}>
            <option value="winbox">Winbox</option>
            <option value="webfig">WebFig (navegador)</option>
            <option value="ssh">SSH</option>
            <option value="lan">Equipamento na rede local do roteador</option>
          </select>
        </div>
        {service === 'lan' && (
          <>
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="label" htmlFor="ra-host">IP na rede local</label>
                <input id="ra-host" className="input font-mono" value={host} onChange={(e) => setHost(e.target.value)} placeholder="192.168.88.20" required />
              </div>
              <div>
                <label className="label" htmlFor="ra-port">Porta</label>
                <input id="ra-port" className="input" type="number" min={1} max={65535} value={port} onChange={(e) => setPort(e.target.value)} required />
              </div>
            </div>
            <label className="flex items-start gap-2 text-sm text-ink-2">
              <input type="checkbox" className="mt-0.5" checked={web} onChange={(e) => setWeb(e.target.checked)} />
              É uma página web em HTTP (câmera, DVR, impressora). O acesso até aqui é cifrado.
            </label>
          </>
        )}
        <div className="grid grid-cols-3 gap-3">
          <div className="col-span-2">
            <label className="label" htmlFor="ra-ip">IP que vai se conectar</label>
            <input id="ra-ip" className="input font-mono" value={ip} onChange={(e) => setIp(e.target.value)} required />
          </div>
          <div>
            <label className="label" htmlFor="ra-hours">Duração</label>
            <select id="ra-hours" className="input" value={hours} onChange={(e) => setHours(Number(e.target.value))}>
              {[1, 2, 4, 8, 12].map((h) => <option key={h} value={h}>{h} h</option>)}
            </select>
          </div>
        </div>
        <p className="text-xs text-ink-3">Só este IP consegue entrar, e o acesso fecha sozinho no fim do prazo. O preenchido é o seu IP atual.</p>
        {open.error && <ErrorNote>{errorText(open.error)}</ErrorNote>}
        <div className="flex justify-end gap-3">
          <button type="button" onClick={onClose} className="btn-secondary">Cancelar</button>
          <button type="submit" disabled={open.isPending} className="btn-primary inline-flex items-center gap-2">
            {open.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <PlugZap className="w-4 h-4" />} Abrir acesso
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export default function RemoteAccessPage() {
  const qc = useQueryClient();
  const canWrite = useCanWrite();
  const isAdmin = useIsFleetAdmin();
  const [now, setNow] = useState(() => Date.now());
  const [name, setName] = useState<string | null>(null);
  const [script, setScript] = useState<{ name: string; script: string } | null>(null);
  const [target, setTarget] = useState<CgnatPeer | null>(null);
  const [confirm, setConfirm] = useState<{ peer: CgnatPeer; action: 'script' | 'remove' } | null>(null);
  const [host, setHost] = useState<string | null>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  const { data, error, isLoading } = useQuery({ queryKey: ['cgnat'], queryFn: () => cgnatApi.overview().then((r) => r.data), refetchInterval: 5_000 });
  const { data: access = [] } = useQuery({ queryKey: ['cgnat-access'], queryFn: () => cgnatApi.access().then((r) => r.data), refetchInterval: 10_000 });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['cgnat'] }); void qc.invalidateQueries({ queryKey: ['cgnat-access'] }); };

  const saveHost = useMutation({ mutationFn: (h: string) => cgnatApi.setHost(h), onSuccess: () => { setHost(null); refresh(); } });
  const add = useMutation({
    mutationFn: (n: string) => cgnatApi.add(n).then((r) => ({ name: n, script: r.data.script })),
    onSuccess: (r) => { setName(null); setScript(r); refresh(); },
  });
  const act = useMutation({
    mutationFn: async (c: NonNullable<typeof confirm>) => {
      if (c.action === 'remove') { await cgnatApi.remove(c.peer.id); return null; }
      return { name: c.peer.name, script: (await cgnatApi.newScript(c.peer.id)).data.script };
    },
    onSuccess: (r) => { setConfirm(null); if (r) setScript(r); refresh(); },
  });
  const close = useMutation({ mutationFn: (id: number) => cgnatApi.close(id), onSuccess: refresh });

  if (isLoading) return <div className="p-8 text-ink-3"><Loader2 className="w-5 h-5 animate-spin" /></div>;
  if (!data) return <ErrorNote>{errorText(error)}</ErrorNote>;

  const editingHost = host !== null || !data.public_host;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-ink">Acesso remoto</h1>
          <p className="text-sm text-ink-3 mt-1">Roteadores sem IP público, atrás de CGNAT. Eles se conectam a este servidor por um túnel cifrado.</p>
        </div>
        {canWrite && (
          <button type="button" className="btn-primary inline-flex items-center gap-2" disabled={!data.public_host} onClick={() => { add.reset(); setName(''); }}>
            <Plus className="w-4 h-4" /> Adicionar roteador
          </button>
        )}
      </div>

      {data.problem && <ErrorNote>O túnel não está funcionando: {data.problem}</ErrorNote>}

      <section className="card p-4">
        <h2 className="text-sm font-semibold text-ink mb-1">Endereço público deste servidor</h2>
        {editingHost && isAdmin ? (
          <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); saveHost.mutate(host ?? ''); }}>
            <div className="flex-1 min-w-[240px]">
              <label className="label" htmlFor="ra-public">Domínio ou IPv4 fixo</label>
              <input id="ra-public" className="input font-mono" value={host ?? ''} onChange={(e) => setHost(e.target.value)} placeholder="painel.suaempresa.com.br" required />
            </div>
            <button type="submit" className="btn-primary" disabled={saveHost.isPending}>Salvar</button>
            {data.public_host && <button type="button" className="btn-secondary" onClick={() => setHost(null)}>Cancelar</button>}
          </form>
        ) : (
          <p className="text-sm text-ink-2">
            <span className="font-mono">{data.public_host ?? 'não informado'}</span>
            {isAdmin && <button type="button" className="ml-3 text-accent hover:underline" onClick={() => setHost(data.public_host ?? '')}>Alterar</button>}
          </p>
        )}
        {saveHost.error && <div className="mt-2"><ErrorNote>{errorText(saveHost.error)}</ErrorNote></div>}
        <p className="text-xs text-ink-3 mt-2">
          Os roteadores se conectam a este endereço na porta UDP {data.port}, e os acessos usam as portas TCP 20000 a 20049.
          Libere as duas no firewall. Quem muda o endereço precisa gerar outro script para os roteadores já adicionados.
        </p>
      </section>

      {access.length > 0 && (
        <section className="card overflow-x-auto">
          <h2 className="text-sm font-semibold text-ink p-4 pb-2">Acessos abertos</h2>
          <table className="w-full text-sm">
            <thead><tr>{['Roteador', 'Serviço', 'Endereço', 'Liberado para', 'Fecha em', ''].map((h) => <th key={h} className="table-header px-4 py-2 text-left">{h}</th>)}</tr></thead>
            <tbody>
              {access.map((a) => {
                const t = accessTarget(a, window.location.hostname);
                return (
                  <tr key={a.id} className="border-t border-line">
                    <td className="px-4 py-2 text-ink">{a.device_name}</td>
                    <td className="px-4 py-2 text-ink-2">{SERVICES[a.service] ?? a.service}{a.service.startsWith('lan') && <span className="block font-mono text-xs text-ink-3">{a.target}</span>}</td>
                    <td className="px-4 py-2 font-mono text-xs">
                      {t.href
                        ? <a href={t.href} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline inline-flex items-center gap-1">{t.text} <ExternalLink className="w-3 h-3" /></a>
                        : <span className="select-all text-ink">{t.text}</span>}
                    </td>
                    <td className="px-4 py-2 font-mono text-xs text-ink-2">{a.client_ip}</td>
                    <td className="px-4 py-2 text-ink-2 whitespace-nowrap">{timeLeft(a.expires_at, now)}</td>
                    <td className="px-4 py-2 text-right">{canWrite && <button type="button" className="btn-secondary" disabled={close.isPending} onClick={() => close.mutate(a.id)}>Encerrar</button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      <section className="card overflow-x-auto">
        <h2 className="text-sm font-semibold text-ink p-4 pb-2">Roteadores no túnel</h2>
        {data.peers.length === 0 ? (
          <div className="p-8 text-center text-sm text-ink-3"><Router className="w-8 h-8 mx-auto mb-2" />Nenhum roteador ainda. Adicione um e cole o script no terminal dele.</div>
        ) : (
          <table className="w-full text-sm">
            <thead><tr>{['Roteador', 'Túnel', 'RouterOS', 'Endereço no túnel', ''].map((h) => <th key={h} className="table-header px-4 py-2 text-left">{h}</th>)}</tr></thead>
            <tbody>
              {data.peers.map((p) => (
                <tr key={p.id} className="border-t border-line">
                  <td className="px-4 py-2">
                    {p.device_id ? <Link to={`/devices/${p.device_id}`} className="text-ink font-medium hover:underline">{p.name}</Link> : <span className="text-ink font-medium">{p.name}</span>}
                    {p.site_name && <span className="block text-xs text-ink-3">{p.site_name}</span>}
                    {p.last_error && <span className="block text-xs text-red-600 dark:text-red-400">{p.last_error}</span>}
                  </td>
                  <td className="px-4 py-2 whitespace-nowrap">
                    <span className="inline-flex items-center gap-2 text-ink-2">
                      <span className={`w-2 h-2 rounded-full ${p.connected ? 'bg-green-500' : p.last_handshake ? 'bg-red-500' : 'bg-amber-500'}`} />
                      {p.connected ? 'Conectado' : p.last_handshake ? 'Sem contato' : 'Aguardando o script'}
                    </span>
                    {!p.connected && p.last_handshake && <span className="block text-xs text-ink-3">último: {new Date(p.last_handshake).toLocaleString(LOCALE)}</span>}
                  </td>
                  <td className="px-4 py-2 text-ink-2">{p.ros_version ?? '-'}</td>
                  <td className="px-4 py-2 font-mono text-xs text-ink-2">{p.address}</td>
                  <td className="px-4 py-2">
                    {canWrite && (
                      <div className="flex justify-end gap-2">
                        {p.device_id != null && <button type="button" className="btn-primary" disabled={!p.connected} onClick={() => setTarget(p)}>Acessar</button>}
                        <button type="button" className="btn-secondary" title="Gerar outro script" aria-label={`Gerar outro script para ${p.name}`} onClick={() => { act.reset(); setConfirm({ peer: p, action: 'script' }); }}><FileCode className="w-4 h-4" /></button>
                        {p.device_id == null && <button type="button" className="btn-secondary" title="Remover" aria-label={`Remover ${p.name}`} onClick={() => { act.reset(); setConfirm({ peer: p, action: 'remove' }); }}><Trash2 className="w-4 h-4" /></button>}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <details className="px-4 py-3 text-xs text-ink-3">
          <summary className="cursor-pointer">Como retirar um roteador</summary>
          <p className="my-2">Exclua o equipamento na lista de equipamentos: o túnel é cortado junto. Para limpar o que o script criou no roteador, cole isto no terminal dele:</p>
          <pre className="font-mono overflow-x-auto p-3 rounded bg-surface-3">{data.remove_script}</pre>
        </details>
      </section>

      {name !== null && (
        <Dialog title="Adicionar roteador" onClose={() => setName(null)}>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); add.mutate(name.trim()); }}>
            <div>
              <label className="label" htmlFor="ra-name">Nome</label>
              <input id="ra-name" autoFocus className="input" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder="Cliente ou local" required />
            </div>
            {add.error && <ErrorNote>{errorText(add.error)}</ErrorNote>}
            <div className="flex justify-end gap-3">
              <button type="button" className="btn-secondary" onClick={() => setName(null)}>Cancelar</button>
              <button type="submit" className="btn-primary" disabled={add.isPending}>Gerar script</button>
            </div>
          </form>
        </Dialog>
      )}
      {confirm && (
        <Dialog title={confirm.action === 'script' ? 'Gerar outro script' : 'Remover roteador'} onClose={() => setConfirm(null)}>
          <p className="text-sm text-ink-2 mb-4">
            {confirm.action === 'script'
              ? `As chaves atuais de ${confirm.peer.name} deixam de valer agora. O roteador fica sem contato até você colar o novo script, e só dá para fazer isso com outro acesso a ele.`
              : `${confirm.peer.name} sai da lista e o script dele deixa de funcionar.`}
          </p>
          {act.error && <div className="mb-4"><ErrorNote>{errorText(act.error)}</ErrorNote></div>}
          <div className="flex justify-end gap-3">
            <button type="button" className="btn-secondary" onClick={() => setConfirm(null)}>Cancelar</button>
            <button type="button" className="btn-danger" disabled={act.isPending} onClick={() => act.mutate(confirm)}>{confirm.action === 'script' ? 'Gerar outro' : 'Remover'}</button>
          </div>
        </Dialog>
      )}
      {script && <ScriptDialog {...script} onClose={() => setScript(null)} />}
      {target && <OpenAccessDialog peer={target} clientIp={data.client_ip} onClose={() => setTarget(null)} />}
    </div>
  );
}
