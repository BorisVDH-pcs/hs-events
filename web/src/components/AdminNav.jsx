import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import MoreMenu from './MoreMenu.jsx';
import { statusLabel } from '../lib/status.js';
import { modeLabel } from '../lib/site.js';

const ICONS = {
  events: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  configure: <><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></>,
  track: <path d="M5 20v-9M12 20V4M19 20v-7" />,
  clan: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.6-4 3-6 6.5-6s5.9 2 6.5 6M16 5a3.5 3.5 0 0 1 0 6.5M18 14.5c2 .8 3.2 2.7 3.5 5.5" /></>,
};

/**
 * How an organiser gets around the console.
 *
 * Every page is one press away and has one name. There used to be two menus
 * on top of each other -- five sections, and under two of them a row of tabs
 * -- which on a phone filled half the screen before the page began.
 *
 *   wide   one list down the side: the event's pages, then the clan's
 *   phone  the open group's pages in a row on top, the groups in a bar at the
 *          bottom, and the event switcher in the site header (`headerSlot`)
 *
 * Both are drawn and admin.css shows one, so turning a phone never loses the
 * page. `groups` is [{ key, label, pages: [{ key, label, badge, done, on, go }] }].
 */
export default function AdminNav({ groups, group, sections, games, game, onOpenGame, onAllGames, headerSlot }) {
  const here = groups.find((g) => g.key === group);
  // "All events" is the bar's own Events button, so it is not in the row.
  const row = (here?.pages ?? []).filter((p) => p.key !== 'games');
  const switcher = <EventSwitcher games={games} game={game} onOpenGame={onOpenGame} onAllGames={onAllGames} />;

  return (
    <>
      <nav className="console-side" aria-label="Console pages">
        {switcher}
        {groups.map((g) => (
          <section key={g.key}>
            <h2><Icon name={g.key} size={18} />{g.label}</h2>
            <ul>
              {g.pages.map((p) => (
                <li key={p.key}>
                  <button
                    type="button"
                    className={p.on ? 'on' : ''}
                    aria-current={p.on ? 'page' : undefined}
                    onClick={p.go}
                  >
                    <span>{p.label}</span>
                    <Count n={p.badge} />
                    {p.done && !p.badge && <span className="console-done" title="Done">✓</span>}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </nav>

      {headerSlot && createPortal(switcher, headerSlot)}
      {row.length > 0 && <PageRow label={here.label} pages={row} />}

      <nav className="console-bar" aria-label="Console sections">
        {sections.map((s) => (
          <button
            key={s.key}
            type="button"
            className={s.on ? 'on' : ''}
            aria-current={s.on ? 'true' : undefined}
            disabled={s.disabled}
            onClick={s.go}
          >
            <span className="console-bar-icon">
              <Icon name={s.key} />
              <Count n={s.badge} />
            </span>
            {s.label}
          </button>
        ))}
      </nav>
    </>
  );
}

function Icon({ name, size = 24 }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
    >
      {ICONS[name]}
    </svg>
  );
}

/** The open group's pages, on a phone. Scrolls sideways when they do not fit. */
function PageRow({ label, pages }) {
  const rowRef = useRef(null);
  const current = pages.find((p) => p.on)?.key;
  // Bring the open page into the row without moving the page itself, which
  // scrollIntoView would.
  useEffect(() => {
    const row = rowRef.current;
    const on = row?.querySelector('.on');
    if (!on) return;
    const left = on.offsetLeft - row.offsetLeft;
    if (left < row.scrollLeft || left + on.offsetWidth > row.scrollLeft + row.clientWidth) {
      row.scrollLeft = left - 24;
    }
  }, [current]);
  return (
    <nav className="console-row" aria-label={label} ref={rowRef}>
      {pages.map((p) => (
        <button
          key={p.key}
          type="button"
          className={p.on ? 'on' : ''}
          aria-current={p.on ? 'page' : undefined}
          onClick={p.go}
        >
          {p.label}
          <Count n={p.badge} />
        </button>
      ))}
    </nav>
  );
}

function Count({ n }) {
  if (!(n > 0)) return null;
  return <span className="console-count">{n}<span className="sr-only"> to do</span></span>;
}

function EventSwitcher({ games, game, onOpenGame, onAllGames }) {
  const open = games.filter((g) => g.status !== 'finished' || g.id === game?.id);
  return (
    <MoreMenu
      className="event-switch"
      label={game ? `${game.name}, ${statusLabel(game.status)}. Switch event` : 'Choose an event'}
      title="Switch event"
      items={[
        ...open.map((g) => ({
          key: g.id, label: g.name, on: g.id === game?.id,
          note: `${modeLabel(g.mode)} · ${statusLabel(g.status)}`,
          onSelect: () => onOpenGame(g),
        })),
        { key: 'all', label: 'All events', onSelect: onAllGames },
      ]}
    >
      <span className="event-switch-text">
        <span className="event-switch-name">{game ? game.name : 'Choose an event'}</span>
        {game && (
          <span className="event-switch-sub">
            <span className="event-switch-mode">{modeLabel(game.mode)} · </span>
            <span className="event-switch-status">{statusLabel(game.status)}</span>
          </span>
        )}
      </span>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M6 9l6 6 6-6" />
      </svg>
    </MoreMenu>
  );
}
