import MoreMenu from './MoreMenu.jsx';
import { statusLabel } from '../lib/status.js';
import { modeLabel } from '../lib/site.js';

/**
 * The event on screen, and a press away from the others. In the header on a
 * phone, for organiser and player alike, and on top of the console's list.
 *
 *   sub   optional: a player's second line, instead of the event's status
 */
export default function EventSwitcher({ games, game, sub = null, onOpenGame, onAllGames }) {
  const open = games.filter((g) => g.status !== 'finished' || g.id === game?.id);
  return (
    <MoreMenu
      className="event-switch"
      label={game ? `${game.name}, ${sub ?? statusLabel(game.status)}. Switch event` : 'Choose an event'}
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
            {sub ?? (
              <>
                <span className="event-switch-mode">{modeLabel(game.mode)} · </span>
                <span className="event-switch-status">{statusLabel(game.status)}</span>
              </>
            )}
          </span>
        )}
      </span>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M6 9l6 6 6-6" />
      </svg>
    </MoreMenu>
  );
}
