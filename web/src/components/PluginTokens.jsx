import { useCallback, useEffect, useState } from 'react';
import {
  pluginTokens, makePluginToken, revokePluginToken, pluginDinkUrl,
} from '../lib/supabase.js';
import {
  MAX_TOKENS, MAX_TOKEN_LABEL, tokenLabelClean, tokenLabelError, tokenMadeText, tokenUsedText,
} from '../lib/pluginTokens.js';

/** One step of a setup: a number, or a tick once the site knows it is done. */
export function SetupStep({ title, done = false, children }) {
  return (
    <li className={done ? 'done' : undefined}>
      <h4>{title}</h4>
      {children}
    </li>
  );
}

// The settings that matter, named and grouped as Dink names them. A drop under
// Min Loot value is never sent; under Screenshot Min Value it comes without
// the screenshot it needs (DinkPluginConfig).
const SETTINGS = [
  ['Loot', [['Enable loot', 'On'], ['Send Image', 'On'], ['Min Loot value', '0'], ['Screenshot Min Value', '0']]],
  ['Pets', [['Enable pets', 'On'], ['Send Image', 'On']]],
];

/** The two steps done in Dink itself, for a list of SetupSteps. */
export function DinkSteps() {
  return (
    <>
      <SetupStep title="Paste it in Dink">
        <p>Open Dink&apos;s settings and paste your link into <strong>Primary Webhook URLs</strong>, on a new line.</p>
        {/* From Dink's own code (BaseNotifier): an override that holds
            anything replaces the primary list for that kind of drop, and
            every box takes one link per line. */}
        <p className="setup-note">
          Is there already a link in <strong>Loot Webhook Override</strong> or <strong>Pet Webhook Override</strong>?
          {' '}Then add yours there too, on a new line. If it is empty, leave it empty.
        </p>
      </SetupStep>
      <SetupStep title="Check these settings">
        <div className="setup-settings">
          {SETTINGS.map(([group, rows]) => (
            <dl key={group}>
              <div className="setup-group">{group}</div>
              {rows.map(([name, value]) => (
                <div key={name}><dt>{name}</dt><dd className={value === 'On' ? 'on' : undefined}>{value}</dd></div>
              ))}
            </dl>
          ))}
        </div>
      </SetupStep>
    </>
  );
}

/** A link just made: the only time it is on screen. */
export function FreshLink({ url, copied, onCopy }) {
  return (
    <>
      <div className="token-once-link">
        <input readOnly value={url} aria-label="Your Dink link" onFocus={(e) => e.target.select()} />
        <button type="button" onClick={onCopy}>{copied ? 'Copied ✓' : 'Copy'}</button>
      </div>
      <p className="setup-note">
        You only see this link once. Keep it to yourself: anyone who has it can hand in drops as you.
      </p>
    </>
  );
}

/**
 * Plugin tokens, at the foot of My Account.
 *
 * WHAT IT IS FOR. Dink, a RuneLite plugin many players already run, can post
 * each drop to a link. A token is what makes that link this player's: the
 * intake function hands a drop in as them, for tiles their team has opened,
 * and for nothing else (runelite-plugin/README.md).
 *
 * SHOWN ONCE. Only the token's hash is stored, so the link exists in the
 * answer to "Make a token" and in this component's state, and nowhere else.
 * Closing the dialog loses it for good; the way back is a new token.
 *
 * HIDDEN, NOT BROKEN, while the database has no plugin tokens: pluginTokens()
 * answers null until the plugin migrations are applied, and then this renders
 * nothing at all, and My accounts shows no tab for it (onAvailable).
 *
 * It stays mounted behind the other tab: a new link is shown only once.
 */
export default function PluginTokens({ hidden = false, onAvailable, onDemo = null }) {
  const [tokens, setTokens] = useState(undefined);
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [confirming, setConfirming] = useState(null);
  const [fresh, setFresh] = useState(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const rows = await pluginTokens();
      setTokens(rows);
      onAvailable(rows !== null);
    } catch (err) {
      setError(err.message);
      setTokens([]);
      onAvailable(true);
    }
  }, [onAvailable]);

  useEffect(() => { load(); }, [load]);

  // Nothing until the first answer, so the live site never flashes a section
  // it is about to hide.
  if (tokens === undefined || tokens === null) return null;

  async function run(fn, message) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      await load();
      if (message) setNotice(message);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const problem = tokenLabelError(label);
  const full = tokens.length >= MAX_TOKENS;
  // The row the link on screen belongs to: the one that was not there before.
  const freshId = fresh ? tokens.find((t) => !fresh.before.has(t.id))?.id : undefined;

  function make() {
    const name = tokenLabelClean(label);
    const before = new Set(tokens.map((t) => t.id));
    run(async () => {
      const token = await makePluginToken(name);
      setFresh({ name: name ?? 'Your new token', url: pluginDinkUrl(token), before });
      setCopied(false);
      setLabel('');
    });
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(fresh.url);
      setCopied(true);
    } catch {
      // Refused over plain http or with the window out of focus. The link is
      // on screen and selectable, so say so rather than look like a dead button.
      setError('Could not copy it. Select the link and copy it by hand.');
    }
  }

  return (
    <section className="plugin-tokens" role="tabpanel" aria-label="Plugin tokens" hidden={hidden}>
      <p className="confirm-message">
        Dink, a RuneLite plugin, can hand in your drops for you. Keep your link to
        yourself: anyone who has it can hand in drops as you.
      </p>

      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}

      {fresh && (
        <div className="token-once" role="status">
          <p className="token-once-title">
            {fresh.name}: your Dink link
          </p>
          <FreshLink url={fresh.url} copied={copied} onCopy={copy} />
          <ol className="setup-steps"><DinkSteps /></ol>
          <p className="muted">
            Drops count for tiles your team has opened, on your own RuneScape names, not on
            Leagues worlds. Lost the link? Revoke it and make a new one.
          </p>
        </div>
      )}

      {tokens.length > 0 && (
        <ul className="rsn-list token-list">
          {tokens.map((t) => {
            const name = t.label ?? 'Unnamed token';
            return (
              <li key={t.id} className="rsn-row">
                <div className="rsn-name">
                  <strong>{name}</strong>
                  {t.id === freshId && <span className="badge">new</span>}
                </div>
                <p className="muted">
                  {tokenMadeText(t.created_at)} · {tokenUsedText(t.last_used_at)}
                </p>
                <div className="row">
                  {/* Two presses, like removing an account: a revoked token
                      cannot be brought back, only replaced. */}
                  {confirming === t.id ? (
                    <>
                      <button
                        className="danger"
                        disabled={busy}
                        onClick={() => {
                          setConfirming(null);
                          // Its link is dead from now on, so it leaves the screen.
                          if (t.id === freshId) setFresh(null);
                          run(
                            () => revokePluginToken(t.id),
                            `${name} revoked. Dink holding it can no longer hand anything in.`,
                          );
                        }}
                      >
                        Really revoke {name}
                      </button>
                      <button className="ghost" disabled={busy} onClick={() => setConfirming(null)}>
                        Keep it
                      </button>
                    </>
                  ) : (
                    <button className="ghost" disabled={busy} onClick={() => setConfirming(t.id)}>
                      Revoke
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {!full ? (
        <div className="rsn-add">
          <label className="field-name">Name it, so you know which computer it is on
            <input
              value={label}
              maxLength={MAX_TOKEN_LABEL}
              placeholder="Laptop"
              disabled={busy}
              onChange={(e) => setLabel(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !problem && !busy) make(); }}
            />
          </label>
          {problem && <p className="field-error">{problem}</p>}
          <div className="row">
            <button disabled={busy || Boolean(problem)} onClick={make}>
              {busy ? 'Making…' : 'Make a token'}
            </button>
          </div>
        </div>
      ) : (
        <p className="muted">
          {MAX_TOKENS} tokens is the limit. Revoke one to make another.
        </p>
      )}

      {/* Always here, for a link made earlier too. While a new link is on
          screen they sit in its box instead, so they never show twice. */}
      {onDemo && (
        <div className="row"><button className="ghost" onClick={onDemo}>Test it in the Dink demo</button></div>
      )}
      {!fresh && (
        <div className="dink-steps">
          <h3>Setting up Dink</h3>
          <ol className="setup-steps"><DinkSteps /></ol>
          {tokens.length > 0 && (
            <p className="muted">
              Made your link earlier? Copy it from the box in Dink where you pasted it.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
