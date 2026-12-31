import { useCallback, useEffect, useState } from 'react';
import {
  addAccount, dinkDemoOpen, dinkDemoReady, dinkDemoStart, dinkDemoState, makePluginToken, pluginDinkUrl,
} from '../lib/supabase.js';
import { demoProblem, demoTasks, readyOrder, readyWords } from '../lib/dinkDemo.js';
import { DinkSteps, FreshLink, SetupStep } from './PluginTokens.jsx';
import TileIcon from './TileIcon.jsx';

const LOOK_MS = 5000;
const TIME = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });

/**
 * The Dink demo: a player sets up Dink and sees, drop by drop, whether it
 * works. Their real drops tick the tasks; nothing here counts for an event.
 */
export default function DinkDemo({ uid, isOrganiser = false, isAdmin = false, onAccounts, accountsOpen = false }) {
  const [tab, setTab] = useState('mine');
  return (
    <section className="dink-demo">
      <h2>Dink demo</h2>
      {isOrganiser && (
        <div className="account-tabs" role="tablist" aria-label="Dink demo">
          {[['mine', 'My Dink'], ['ready', 'Who is ready']].map(([key, label]) => (
            <button
              key={key} type="button" role="tab" aria-selected={tab === key}
              className={tab === key ? 'on' : ''} onClick={() => setTab(key)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {/* Kept while the other tab is open: a new link is shown only once. */}
      <div hidden={tab !== 'mine'}><Mine uid={uid} onAccounts={onAccounts} accountsOpen={accountsOpen} /></div>
      {tab === 'ready' && <Ready isAdmin={isAdmin} />}
    </section>
  );
}

function Mine({ uid, onAccounts, accountsOpen }) {
  const [demo, setDemo] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    let now = await dinkDemoState();
    // Opening this page is starting the demo: from here on it keeps what arrives.
    if (now?.allowed && !now.started) { await dinkDemoStart(); now = await dinkDemoState(); }
    setDemo(now);
  }, []);

  async function run(fn) {
    setBusy(true);
    setError(null);
    try { await fn(); await load(); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  const done = demo?.done === true;
  useEffect(() => {
    if (accountsOpen) return undefined;
    // A look that fails keeps what is on screen; the next one is seconds away.
    load().then(() => setError(null), (err) => setDemo((d) => { if (!d) setError(err.message); return d; }));
    if (done) return undefined;
    const timer = window.setInterval(() => { if (!document.hidden) load().catch(() => {}); }, LOOK_MS);
    return () => window.clearInterval(timer);
  }, [load, done, accountsOpen]);

  if (!demo) return error ? <p className="error">{error}</p> : <p className="muted">Loading…</p>;
  if (!demo.allowed) return <p className="muted">The Dink demo is not open yet.</p>;

  const tasks = demoTasks(demo);
  const count = tasks.filter((t) => t.done).length;
  const last = demo.arrived[0];
  const problem = done ? null : demoProblem(last?.problem, last?.rsn);

  const makeLink = () => run(async () => {
    setFresh(pluginDinkUrl(await makePluginToken('Dink demo')));
    setCopied(false);
  });
  async function copy() {
    try { await navigator.clipboard.writeText(fresh); setCopied(true); } catch {
      setError('Could not copy it. Select the link and copy it by hand.');
    }
  }

  const setup = (
    <ol className="setup-steps">
      <SetupStep title="Your RuneScape name" done={demo.names.length > 0}>
        {demo.names.length > 0 ? <p>{demo.names.join(', ')}</p> : (
          <>
            <p>Add the name you play on.</p>
            <button type="button" onClick={onAccounts}>Add my name</button>
          </>
        )}
      </SetupStep>
      <SetupStep title="Install Dink" done={Boolean(last)}>
        <p>In RuneLite, open the <strong>Plugin Hub</strong>, search for Dink and install it.</p>
      </SetupStep>
      <SetupStep title={fresh ? 'Copy your link' : 'Your link'} done={Boolean(demo.link) && !fresh}>
        {fresh ? <FreshLink url={fresh} copied={copied} onCopy={copy} /> : demo.link ? (
          <>
            <p>You made one already. It is in Dink, where you pasted it.</p>
            <button type="button" className="setup-quiet" disabled={busy} onClick={makeLink}>
              Lost it? Make a new one
            </button>
          </>
        ) : (
          <>
            <p>It tells Dink where to send your drops.</p>
            <button type="button" disabled={busy} onClick={makeLink}>Make my link</button>
          </>
        )}
      </SetupStep>
      <DinkSteps />
    </ol>
  );

  return (
    <>
      <p className="muted">
        {done ? 'Your drops arrive as they should. You are ready for the next event.'
          : 'Set up Dink once, then kill a few cows and chickens to see your drops arrive. Nothing here counts for an event.'}
      </p>
      {error && <p className="error">{error}</p>}

      {problem && (
        <div className="card dink-demo-problem" role="status">
          <h3>{problem.title}</h3>
          <p>{problem.fix}</p>
          {last.problem === 'unknown_name' && last.rsn && !demo.names.includes(last.rsn) && (
            <button type="button" disabled={busy} onClick={() => run(() => addAccount(uid, last.rsn))}>
              Add {last.rsn}
            </button>
          )}
          {last.problem === 'unknown_name' && demo.names.includes(last.rsn) && (
            <p className="notice">Added. Now kill something again.</p>
          )}
        </div>
      )}

      {!last && !done && <div className="card dink-demo-setup"><h3>Set up Dink</h3>{setup}</div>}

      <h3 className="dink-demo-count" role="status">
        {done ? '✓ Your Dink is ready' : last ? `${count} of 4 done` : 'Then do these four'}
      </h3>
      <ul className="dink-demo-tasks">
        {tasks.map((t) => (
          <li key={t.key} className={t.done ? 'done' : ''}>
            <span className="dink-demo-icon"><TileIcon slug={t.icon} fallback={null} /></span>
            {t.done ? <span className="dink-demo-tick" aria-label="Done">✓</span>
              : t.progress && <span className="dink-demo-progress">{t.progress}</span>}
            <strong>{t.name}</strong>
            <span className="muted">{t.how}</span>
          </li>
        ))}
      </ul>

      {last ? (
        <div className="card">
          <h3>What arrived</h3>
          <ul className="dink-demo-rows">
            {demo.arrived.slice(0, 8).map((d) => (
              <li key={d.id}>
                <span>
                  {d.items ?? 'Something else than loot'}
                  <small>{[d.source, TIME.format(new Date(d.at))].filter(Boolean).join(' · ')}</small>
                </span>
                <span className={d.problem ? 'warn' : 'ok'}>{demoProblem(d.problem)?.short ?? 'Counted'}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : !done && (
        <details className="card">
          <summary>Nothing arrives?</summary>
          <ol className="token-once-steps">
            <li>Is there another link in <strong>Loot Webhook Override</strong>? Add yours under it.</li>
            <li>Is <strong>Enable loot</strong> on?</li>
            <li>Is <strong>Min Loot value</strong> 0?</li>
            <li>Did you wait a few seconds? This page looks for new drops by itself.</li>
          </ol>
        </details>
      )}

      {last && (
        <details className="card dink-demo-setup" open={fresh ? true : undefined}>
          <summary>How to set up Dink</summary>
          {setup}
        </details>
      )}
      <p className="muted">
        Playing on mobile? There is no Dink there: hand in your screenshots on the site.
      </p>
      {done && (
        <button type="button" className="ghost" disabled={busy} onClick={() => run(() => dinkDemoStart(true))}>
          Start over
        </button>
      )}
    </>
  );
}

/** The organisers' side: who still needs help, and for an admin the switch. */
function Ready({ isAdmin }) {
  const [rows, setRows] = useState(null);
  const [open, setOpen] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      const [list, demo] = await Promise.all([dinkDemoReady(), dinkDemoState()]);
      setRows(list);
      setOpen(demo?.open_to_all === true);
      setError(null);
    } catch (err) { setError(err.message); }
  }, []);
  useEffect(() => {
    load();
    const timer = window.setInterval(() => { if (!document.hidden) load(); }, 6 * LOOK_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  if (!rows) return error ? <p className="error">{error}</p> : <p className="muted">Loading…</p>;
  const ready = rows.filter((r) => r.state === 'ready').length;

  async function turn() {
    try { await dinkDemoOpen(!open); await load(); } catch (err) { setError(err.message); }
  }

  return (
    <>
      {error && <p className="error">{error}</p>}
      <div className="card dink-demo-open">
        <p>{open ? 'Every player can play the demo.' : 'Only organisers see the demo.'}</p>
        {isAdmin && (
          <button type="button" className={open ? 'ghost' : ''} onClick={turn}>
            {open ? 'Close it for players' : 'Open it to all players'}
          </button>
        )}
      </div>
      <h3 className="dink-demo-count">{ready} of {rows.length} ready</h3>
      <div className="card">
        <ul className="dink-demo-rows">
          {readyOrder(rows).map((r) => {
            const words = readyWords(r);
            return <li key={r.id}><span>{r.name}</span><span className={words.tone}>{words.text}</span></li>;
          })}
        </ul>
      </div>
    </>
  );
}
