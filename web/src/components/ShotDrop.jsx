import { useEffect, useRef, useState } from 'react';
import { TOUCH } from '../lib/touch.js';

// The picture-taking pieces of the challenge evidence sheet, shared since the
// buy-in sheet (BuyIn.jsx) asks for a screenshot the same way.

/**
 * A small picture of the shot that counts, so "Submitted" can be checked at a
 * glance. A link pasted before uploads existed may not be a picture at all, and
 * a file is signed on a round trip, so anything that will not draw becomes a
 * plain frame rather than a broken-image icon.
 */
export function ProofThumb({ href }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [href]);
  if (!href || broken) {
    return (
      <span className="proof-thumb empty" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6">
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <circle cx="9" cy="10" r="1.8" />
          <path d="M21 16l-5-5-8 8" />
        </svg>
      </span>
    );
  }
  return (
    <a className="proof-thumb" href={href} target="_blank" rel="noreferrer">
      <img src={href} alt="Your screenshot" onError={() => setBroken(true)} />
    </a>
  );
}

/**
 * Where a screenshot goes in. Drag it, paste it, or pick it.
 *
 * All three, because people hand a screenshot over three ways and the one they
 * reach for is not ours to choose. Paste is the one that matters most: a fresh
 * screenshot is already on the clipboard, and asking someone to save it to
 * disk first is asking them not to bother.
 *
 * It lives in a sheet (ProofDialog, BuyInSheet) that also catches a paste anywhere in it.
 * The zone keeps its own listener and is focusable so it still takes a paste
 * from the keyboard alone, and the sheet focuses it on open.
 */
export function ShotDrop({ file, onFile, disabled, label = 'Add a screenshot' }) {
  const [over, setOver] = useState(false);
  const [preview, setPreview] = useState(null);
  const input = useRef(null);

  // Revoked on the way out: an object URL holds the whole image in memory
  // until it is, and a player who tries four screenshots would hold all four.
  useEffect(() => {
    if (!file) { setPreview(null); return undefined; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const take = (list) => {
    const picked = [...(list ?? [])].find((f) => f && f.type.startsWith('image/'));
    if (picked) onFile(picked);
  };

  return (
    <div className="shot-drop-field">
      <span className="shot-drop-label">The picture</span>
      <div
        className={`shot-drop${over ? ' over' : ''}${file ? ' has' : ''}`}
        tabIndex={disabled ? -1 : 0}
        role="button"
        aria-label={label}
        aria-disabled={disabled || undefined}
        onClick={() => { if (!disabled) input.current?.click(); }}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.current?.click(); }
        }}
        onPaste={(e) => {
          if (disabled) return;
          const files = [...(e.clipboardData?.files ?? [])];
          if (files.length) { e.preventDefault(); take(files); }
        }}
        onDragOver={(e) => { if (!disabled) { e.preventDefault(); setOver(true); } }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          if (disabled) return;
          e.preventDefault();
          setOver(false);
          take(e.dataTransfer?.files);
        }}
      >
        {preview ? (
          <>
            <img className="shot-drop-shot" src={preview} alt="" />
            <span className="shot-drop-say">
              {file.name || 'That one'} — {TOUCH ? 'tap' : 'click'} to pick another
            </span>
          </>
        ) : (
          <span className="shot-drop-say">
            {TOUCH ? <u>Choose a picture</u> : <>Drop or paste a screenshot, or <u>pick a file</u></>}
          </span>
        )}
        <input
          ref={input}
          type="file"
          accept="image/*"
          className="shot-drop-input"
          disabled={disabled}
          onChange={(e) => { take(e.target.files); e.target.value = ''; }}
        />
      </div>
    </div>
  );
}
