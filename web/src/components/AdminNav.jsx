import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import EventSwitcher from './EventSwitcher.jsx';
import Icon from './Icon.jsx';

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
