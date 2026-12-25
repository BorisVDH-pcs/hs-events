import { useCallback, useEffect, useState } from 'react';
import CardHead from './CardHead.jsx';
import { BACKUP_PAGE, backupState, backupText } from '../lib/backup.js';
import {
  STORAGE_LIMIT, clearClientErrors, clearFiles, clientErrors, sizeText, storageUsage,
} from '../lib/health.js';

/**
 * Clan > Health, for admins: is the backup running, how full is the storage,
 * and what went wrong on players' screens. Each part loads and fails by itself.
 */
export default function Health({ confirm }) {
  return (
    <>
      <Backup />
      <Storage confirm={confirm} />
      <Errors confirm={confirm} />
    </>
  );
}

/** One read, with its loading and its failure. */
function useRead(read) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(
    () => read().then((d) => { setData(d); setError(null); }, (e) => setError(e.message)),
    [read],
  );
  useEffect(() => { load(); }, [load]);
  return { data, error, load };
}

function Backup() {
  const { data, error } = useRead(backupState);
  const said = data && backupText(data);
  return (
    <section className="card">
      <CardHead
        title="Backup"
        lead="A copy of the database, made every night."
        more="It holds accounts, events, scores and settings, not the screenshots themselves. It runs on GitHub, which is where a failed one is explained."
      />
      {error && <p className="error">{error}</p>}
      {!data && !error && <p className="muted">Loading…</p>}
      {said && (
        <p className={said.ok ? undefined : 'error'} role={said.ok ? undefined : 'alert'}>
          {said.ok && <span className="rsn-ok" aria-hidden="true">✓ </span>}
          {said.text}
          {data.at && <span className="muted"> ({new Date(data.at).toLocaleString()})</span>}
        </p>
      )}
      {said && !said.ok && <p><a href={BACKUP_PAGE} target="_blank" rel="noreferrer">Open the backup on GitHub</a></p>}
    </section>
  );
}

const DELETED = 'deleted';

function Storage({ confirm }) {
  const { data, error, load } = useRead(storageUsage);
  const [busy, setBusy] = useState(null);     // { key, done, of }
  const [failed, setFailed] = useState(null);
  const [notice, setNotice] = useState(null);

  const rows = data ?? [];
  const used = rows.reduce((n, r) => n + Number(r.bytes), 0);
  const share = Math.min(1, used / STORAGE_LIMIT);

  async function clear(r) {
    const name = r.game_id ? r.name : 'your deleted events';
    if (!(await confirm(
      r.game_id
        ? `The ${r.files} screenshots of ${r.name} are deleted for good, for everybody. The result, the scores and the list of who sent what stay.`
        : `The ${r.files} screenshots of events you deleted earlier are deleted for good.`,
      { title: `Clear the screenshots of ${name}?`, confirmLabel: 'Clear them', danger: true },
    ))) return;
    const key = r.game_id ?? DELETED;
    setBusy({ key, done: 0, of: r.files }); setFailed(null); setNotice(null);
    try {
      const n = await clearFiles(r.game_id, (done) => setBusy({ key, done, of: r.files }));
      setNotice(`${n} files cleared, ${sizeText(r.bytes)} free again.`);
    } catch (e) {
      setFailed(`Not everything was cleared: ${e.message} Press Clear again to go on.`);
    } finally {
      setBusy(null);
      load();
    }
  }

  return (
    <section className="card">
      <CardHead
        title="Storage"
        lead="Screenshots stay until you clear them. When the storage is full, nobody can upload."
        more="Only an event that is over can be cleared. Clearing takes its evidence, pet, challenge and buy-in screenshots, and nothing else."
      />
      {error && <p className="error">{error}</p>}
      {failed && <p className="error">{failed}</p>}
      {notice && <p className="notice">{notice}</p>}
      {!data && !error && <p className="muted">Loading…</p>}
      {data && (
        <>
          <div className="storage-meter">
            <div
              className={`storage-bar${share > 0.8 ? ' full' : ''}`} role="meter" aria-label="Storage used"
              aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}
            >
              <span style={{ width: `${Math.max(share * 100, used ? 1 : 0)}%` }} />
            </div>
            <p><b>{sizeText(used)}</b> of 1 GB used</p>
          </div>
          <ul className="health-list">
            {rows.map((r) => {
              const key = r.game_id ?? DELETED;
              const over = !r.game_id || r.status === 'finished';
              return (
                <li key={key}>
                  <span className="health-what">
                    <strong>{r.game_id ? r.name : 'Events you deleted'}</strong>
                    <span className="muted">
                      {sizeText(r.bytes)} · {r.files} file{Number(r.files) === 1 ? '' : 's'}
                      {r.game_id && !over && ' · not over yet'}
                      {over && r.ended_at && ` · ended ${new Date(r.ended_at).toLocaleDateString()}`}
                    </span>
                  </span>
                  {over && (
                    <button className="ghost danger" disabled={busy !== null} onClick={() => clear(r)}>
                      {busy?.key === key ? `${busy.done} of ${busy.of}…` : 'Clear'}
                    </button>
                  )}
                </li>
              );
            })}
            {rows.length === 0 && <li className="muted">No files at all.</li>}
          </ul>
        </>
      )}
    </section>
  );
}

function Errors({ confirm }) {
  const { data, error, load } = useRead(clientErrors);
  const [failed, setFailed] = useState(null);

  async function clear(id) {
    if (!id && !(await confirm(
      'The list starts empty again. An error that still happens comes back by itself.',
      { title: 'Clear the whole list?', confirmLabel: 'Clear the list' },
    ))) return;
    try { await clearClientErrors(id); setFailed(null); } catch (e) { setFailed(e.message); }
    load();
  }

  return (
    <section className="card">
      <CardHead
        title="Errors"
        lead="What went wrong on players’ screens, newest first."
        more="The same error is one line, however often it happens. Players without a connection are not counted, and neither are people who are not signed in."
      />
      {error && <p className="error">{error}</p>}
      {failed && <p className="error">{failed}</p>}
      {!data && !error && <p className="muted">Loading…</p>}
      {data?.length === 0 && <p className="muted">Nothing. Everybody’s screen is fine.</p>}
      {data?.length > 0 && (
        <>
          <ul className="health-list">
            {data.map((e) => (
              <li key={e.id}>
                <details className="health-what">
                  <summary>
                    <strong>{e.message}</strong>
                    <span className="muted">
                      {e.times}× · {e.people} {e.people === 1 ? 'person' : 'people'}
                      {e.last_name && `, last ${e.last_name}`} · {new Date(e.last_at).toLocaleString()}
                    </span>
                  </summary>
                  <p className="muted">
                    Screen: {e.place ?? 'unknown'} · version {e.version ?? 'unknown'}<br />{e.browser}
                  </p>
                  {e.detail && <pre>{e.detail}</pre>}
                </details>
                <button className="ghost" onClick={() => clear(e.id)}>Done</button>
              </li>
            ))}
          </ul>
          <button className="ghost" onClick={() => clear(null)}>Clear the list</button>
        </>
      )}
    </section>
  );
}
