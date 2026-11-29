import React, { useEffect, useState } from 'react';
import { Check, Copy, Key, Trash2, X } from 'lucide-react';
import { api, CatalogResponse, UserProfile } from '../lib/api';

type Tab = 'overview' | 'keys' | 'usage' | 'docs';
interface KeyRow { id: string; name: string; prefix: string; last4: string; createdAt: number; lastUsedAt: number }
interface UsageRow { id: string; modelSlug: string; promptTokens: number; completionTokens: number; totalTokens: number; via: string; createdAt: string }

const RED = '#ff2a43';
const MUTED = '#8e8e9c';
const LINE = '1px solid rgba(255,255,255,0.1)';
const card: React.CSSProperties = { border: LINE, borderRadius: 18, padding: 18, background: '#0b0b0f' };

function when(ms: number) {
  if (!ms) return 'never';
  return new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function Bar({ pct }: { pct: number }) {
  const p = Math.max(0, Math.min(100, pct));
  return (
    <div style={{ height: 8, borderRadius: 8, background: 'rgba(255,255,255,0.08)', overflow: 'hidden', marginTop: 10 }}>
      <div style={{ width: p + '%', height: '100%', background: p >= 90 ? RED : '#fafafa', borderRadius: 8 }} />
    </div>
  );
}

export function DashboardPanel({ user, catalog, onClose, onOpenBilling }: {
  user: UserProfile;
  catalog: CatalogResponse;
  onClose: () => void;
  onOpenBilling: () => void;
}) {
  const [tab, setTab] = useState<Tab>('overview');
  const [keys, setKeys] = useState<KeyRow[]>([]);
  const [usage, setUsage] = useState<UsageRow[]>([]);
  const [name, setName] = useState('');
  const [fresh, setFresh] = useState<{ key: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState('');
  const [payments, setPayments] = useState<any[]>([]);
  const [notice, setNotice] = useState('');
  const base = window.location.origin + '/v1';
  const plan = catalog.plans.find((p) => p.id === user.plan);
  const ready = catalog.models.filter((m: any) => m.providerReady !== false);
  const exampleModel = (ready[0] && ready[0].slug) || 'your-model';

  const load = async () => {
    try { setKeys((await api.listApiKeys()).keys); } catch (e: any) { setErr(e?.message || 'Could not load your keys.'); }
    try { setUsage((await api.recentUsage()).usage); } catch {}
    try { setPayments((await api.listRefundable()).payments); } catch {}
  };
  useEffect(() => { load(); }, []);

  const copy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch {}
      document.body.removeChild(ta);
    }
    setCopied(id);
    setTimeout(() => setCopied(''), 1400);
  };

  const refund = async (p: any) => {
    if (!window.confirm('Refund "' + p.itemName + '"? ' + p.reason)) return;
    setErr(''); setNotice('');
    try {
      const r = await api.requestRefund(p.id);
      setNotice('Refunded $' + Number(r.refunded).toFixed(2) + '. It reaches your card in 5 to 10 days. Reloading your account...');
      setTimeout(() => window.location.reload(), 2500);
    } catch (e: any) {
      setErr(e?.message || 'The refund did not go through.');
    }
  };

  const create = async () => {
    setBusy(true); setErr('');
    try {
      const made = await api.createApiKey(name.trim());
      setFresh({ key: made.key, name: made.record.name });
      setName('');
      await load();
    } catch (e: any) {
      setErr(e?.message || 'Could not create the key.');
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (k: KeyRow) => {
    if (!window.confirm('Revoke "' + k.name + '"? Anything using it stops working immediately.')) return;
    setErr('');
    try { await api.revokeApiKey(k.id); if (fresh && fresh.key.endsWith(k.last4)) setFresh(null); await load(); } catch (e: any) { setErr(e?.message || 'Could not revoke the key.'); }
  };

  const curl = 'curl ' + base + '/chat/completions \\\n  -H "Authorization: Bearer YOUR_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d \'{"model": "' + exampleModel + '", "messages": [{"role": "user", "content": "Hello"}]}\'';
  const py = 'from openai import OpenAI\n\nclient = OpenAI(base_url="' + base + '", api_key="YOUR_KEY")\nreply = client.chat.completions.create(\n    model="' + exampleModel + '",\n    messages=[{"role": "user", "content": "Hello"}],\n)\nprint(reply.choices[0].message.content)';
  const js = 'import OpenAI from "openai";\n\nconst client = new OpenAI({ baseURL: "' + base + '", apiKey: "YOUR_KEY" });\nconst reply = await client.chat.completions.create({\n  model: "' + exampleModel + '",\n  messages: [{ role: "user", content: "Hello" }],\n});\nconsole.log(reply.choices[0].message.content);';

  const Code = ({ id, title, text }: { id: string; title: string; text: string }) => (
    <div style={{ ...card, padding: 0, overflow: 'hidden' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 14px', borderBottom: LINE, fontSize: 12, color: MUTED }}>
        <span>{title}</span>
        <button onClick={() => copy(text, id)} style={{ background: 'none', border: 'none', color: copied === id ? RED : MUTED, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, fontFamily: 'inherit' }}>
          {copied === id ? <Check size={13} /> : <Copy size={13} />}{copied === id ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre style={{ margin: 0, padding: 14, fontSize: 12.5, lineHeight: 1.55, overflowX: 'auto', color: '#e6e6ee' }}>{text}</pre>
    </div>
  );

  const tabs: { id: Tab; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'keys', label: 'API keys' },
    { id: 'usage', label: 'Usage' },
    { id: 'docs', label: 'Quickstart' }
  ];
  const usedToday = Math.max(0, user.freeLimitDaily - user.freeRemainingToday);

  return (
    <div role="dialog" aria-modal="true" aria-label="Dashboard" onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 80, display: 'grid', placeItems: 'center', background: 'rgba(0,0,0,0.72)', padding: 16 }}>
      <div className="pop-in" onClick={(e) => e.stopPropagation()} style={{ width: 920, maxWidth: '96vw', height: 'min(86vh, 760px)', display: 'flex', flexDirection: 'column', background: '#0d0d11', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 24, overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 22px 0' }}>
          <div>
            <div style={{ fontSize: 20, fontWeight: 800 }}>Dashboard</div>
            <div style={{ fontSize: 12.5, color: MUTED, marginTop: 2 }}>{user.email}</div>
          </div>
          <button onClick={onClose} aria-label="Close" className="sb-icon-btn" style={{ width: 34, height: 34 }}><X size={16} /></button>
        </div>
        <div style={{ display: 'flex', gap: 22, padding: '14px 22px 0', borderBottom: LINE }}>
          {tabs.map((t) => (
            <button key={t.id} onClick={() => setTab(t.id)} style={{ background: 'none', border: 'none', borderBottom: '2px solid ' + (tab === t.id ? RED : 'transparent'), color: tab === t.id ? '#fff' : MUTED, padding: '0 0 10px', cursor: 'pointer', fontSize: 14, fontWeight: 600, fontFamily: 'inherit' }}>{t.label}</button>
          ))}
        </div>

        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 22 }}>
          {err && <div style={{ color: '#ff6b7d', fontSize: 13, marginBottom: 12 }}>{err}</div>}
          {notice && <div style={{ color: '#fafafa', fontSize: 13, marginBottom: 12 }}>{notice}</div>}

          {tab === 'overview' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: 14 }}>
              <div style={card}>
                <div style={{ fontSize: 12, color: MUTED }}>Plan</div>
                <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6 }}>{plan ? plan.name : user.plan}</div>
                <div style={{ fontSize: 13, color: MUTED, marginTop: 2 }}>{user.subscriptionPriceUsd > 0 ? '$' + user.subscriptionPriceUsd + ' per month' : 'Free'}</div>
                <button className="btn-red" onClick={onOpenBilling} style={{ marginTop: 14 }}>Plans and credits</button>
              </div>
              <div style={card}>
                <div style={{ fontSize: 12, color: MUTED }}>Plan usage this cycle</div>
                {user.plan === 'free' ? (
                  <div style={{ fontSize: 14, color: MUTED, marginTop: 8 }}>Paid plans include a monthly allowance. Free accounts use the daily pool.</div>
                ) : (
                  <>
                    <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6 }}>{Math.min(100, Math.round(user.planUsagePercent))}%</div>
                    <Bar pct={user.planUsagePercent} />
                    <div style={{ fontSize: 12.5, color: user.planLimitReached ? '#ff6b7d' : MUTED, marginTop: 8 }}>{user.planLimitReached ? 'Limit reached. Add credits or upgrade.' : 'Chat and API use share this allowance.'}</div>
                  </>
                )}
              </div>
              <div style={card}>
                <div style={{ fontSize: 12, color: MUTED }}>Free tokens today</div>
                <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6 }}>{user.freeRemainingToday.toLocaleString()}</div>
                <Bar pct={user.freeLimitDaily ? (usedToday / user.freeLimitDaily) * 100 : 0} />
                <div style={{ fontSize: 12.5, color: MUTED, marginTop: 8 }}>of {user.freeLimitDaily.toLocaleString()}. Resets at 00:00 UTC.</div>
              </div>
              <div style={card}>
                <div style={{ fontSize: 12, color: MUTED }}>Credits</div>
                <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6 }}>${user.creditBalanceUsd.toFixed(2)}</div>
                <div style={{ fontSize: 12.5, color: MUTED, marginTop: 8 }}>Used after your plan allowance runs out.</div>
              </div>
              {payments.length > 0 && (
                <div style={{ ...card, gridColumn: '1 / -1' }}>
                  <div style={{ fontWeight: 700, marginBottom: 6 }}>Recent payments</div>
                  {payments.map((p) => (
                    <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderTop: LINE, fontSize: 13.5 }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 600 }}>{p.itemName}, ${Number(p.amountUsd).toFixed(2)}</div>
                        <div style={{ fontSize: 12, color: MUTED }}>{when(new Date(p.createdAt).getTime())}. {p.reason}</div>
                      </div>
                      {p.eligible && <button className="btn-outline" onClick={() => refund(p)}>Request refund</button>}
                    </div>
                  ))}
                </div>
              )}
              <div style={{ ...card, gridColumn: '1 / -1', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <svg width="34" height="34" viewBox="0 0 34 34" fill="none" aria-hidden="true"><rect x="1" y="1" width="32" height="32" rx="10" stroke="#2c2c36" strokeWidth="2" /><circle cx="13" cy="17" r="4" stroke="#fff" strokeWidth="2" /><path d="M17 17h9M23 17v4" stroke="#ff2a43" strokeWidth="2" strokeLinecap="round" /></svg>
                  <div>
                    <div style={{ fontWeight: 700 }}>Connect your own tools</div>
                    <div style={{ fontSize: 13, color: MUTED }}>Create an API key and use Abli models from any app that speaks the OpenAI format.</div>
                  </div>
                </div>
                <button className="btn-outline" onClick={() => setTab('keys')}>Create an API key</button>
              </div>
            </div>
          )}

          {tab === 'keys' && (
            <div style={{ display: 'grid', gap: 14 }}>
              {fresh && (
                <div style={{ ...card, borderColor: RED }}>
                  <div style={{ fontWeight: 700 }}>Your new key: {fresh.name}</div>
                  <div style={{ fontSize: 12.5, color: MUTED, margin: '4px 0 10px' }}>Copy it now. For your safety it is shown only once.</div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <code style={{ flex: 1, minWidth: 220, padding: '10px 12px', borderRadius: 12, background: '#000', border: LINE, fontSize: 13, wordBreak: 'break-all' }}>{fresh.key}</code>
                    <button className="btn-red" onClick={() => copy(fresh.key, 'fresh')}>{copied === 'fresh' ? 'Copied' : 'Copy key'}</button>
                  </div>
                </div>
              )}
              <div style={card}>
                <div style={{ fontWeight: 700, marginBottom: 10 }}>Create a key</div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !busy) create(); }} placeholder="Name, for example: my script" maxLength={60} aria-label="Key name" style={{ flex: 1, minWidth: 200, padding: '10px 12px', borderRadius: 12, background: '#000', border: LINE, color: '#fff', fontFamily: 'inherit', fontSize: 14 }} />
                  <button className="btn-red" disabled={busy} onClick={create}>{busy ? 'Creating...' : 'Create key'}</button>
                </div>
              </div>
              <div style={card}>
                <div style={{ fontWeight: 700, marginBottom: 6 }}>Your keys</div>
                {keys.length === 0 && <div style={{ color: MUTED, fontSize: 14, padding: '10px 0' }}>No keys yet.</div>}
                {keys.map((k) => (
                  <div key={k.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 0', borderTop: LINE }}>
                    <Key size={16} color={MUTED} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{k.name}</div>
                      <div style={{ fontSize: 12, color: MUTED }}>{k.prefix}...{k.last4} · created {when(k.createdAt)} · last used {when(k.lastUsedAt)}</div>
                    </div>
                    <button onClick={() => revoke(k)} aria-label={'Revoke ' + k.name} className="sb-icon-btn" style={{ width: 32, height: 32 }}><Trash2 size={15} /></button>
                  </div>
                ))}
              </div>
              <div style={{ fontSize: 12.5, color: MUTED }}>Up to 10 keys, 60 requests a minute each. API use counts against the same plan allowance and credits as chat.</div>
            </div>
          )}

          {tab === 'usage' && (
            <div style={card}>
              <div style={{ fontWeight: 700, marginBottom: 6 }}>Recent requests</div>
              {usage.length === 0 && <div style={{ color: MUTED, fontSize: 14, padding: '10px 0' }}>Nothing yet. Send a message or call the API.</div>}
              {usage.map((u) => (
                <div key={u.id} style={{ display: 'grid', gridTemplateColumns: '1.2fr 1.6fr 1fr 0.6fr', gap: 10, padding: '10px 0', borderTop: LINE, fontSize: 13, alignItems: 'center' }}>
                  <span style={{ color: MUTED }}>{when(new Date(u.createdAt).getTime())}</span>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u.modelSlug}</span>
                  <span>{u.totalTokens.toLocaleString()} tokens</span>
                  <span style={{ color: u.via === 'api' ? RED : MUTED, textAlign: 'right' }}>{u.via === 'api' ? 'API' : 'App'}</span>
                </div>
              ))}
            </div>
          )}

          {tab === 'docs' && (
            <div style={{ display: 'grid', gap: 14 }}>
              <div style={card}>
                <div style={{ fontWeight: 700 }}>Base URL</div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8, flexWrap: 'wrap' }}>
                  <code style={{ flex: 1, minWidth: 220, padding: '10px 12px', borderRadius: 12, background: '#000', border: LINE, fontSize: 13 }}>{base}</code>
                  <button className="btn-outline" onClick={() => copy(base, 'base')}>{copied === 'base' ? 'Copied' : 'Copy'}</button>
                </div>
                <div style={{ fontSize: 12.5, color: MUTED, marginTop: 8 }}>Send your key as <code>Authorization: Bearer YOUR_KEY</code>. Works with the OpenAI SDKs and any tool with a custom base URL setting.</div>
              </div>
              <Code id="curl" title="curl" text={curl} />
              <Code id="py" title="Python" text={py} />
              <Code id="js" title="JavaScript" text={js} />
              <div style={card}>
                <div style={{ fontWeight: 700, marginBottom: 6 }}>Models you can use</div>
                {ready.map((m: any) => (
                  <div key={m.slug} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '8px 0', borderTop: LINE, fontSize: 13 }}>
                    <span>{m.name}</span>
                    <code style={{ color: MUTED }}>{m.slug}</code>
                  </div>
                ))}
                <div style={{ fontSize: 12.5, color: MUTED, marginTop: 8 }}>Also available: <code>GET /v1/models</code>, and <code>stream: true</code> for streamed replies.</div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
