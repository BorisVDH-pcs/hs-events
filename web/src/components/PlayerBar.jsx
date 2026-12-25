import Icon from './Icon.jsx';

/**
 * How a player gets around on a phone: Home, the three pages of the game they
 * are in, and the players' stats. Up to the width where the board stops sharing the screen with
 * the standings and the feed (player.css); above it they are all on the page
 * and this is not drawn.
 *
 *   on        'home', or the page on screen
 *   hasGame   there is a game for Board to open
 *   hasViews  and it has started, so there are standings and a feed to open
 */
export default function PlayerBar({ on, hasGame, hasViews, boardLabel = 'Board', onHome, onPlayers, onView }) {
  const items = [
    { key: 'home', label: 'Home', go: onHome },
    { key: 'board', label: boardLabel, go: () => onView('board'), off: !hasGame },
    { key: 'standings', label: 'Standings', go: () => onView('standings'), off: !hasViews },
    { key: 'activity', label: 'Activity', go: () => onView('activity'), off: !hasViews },
    { key: 'players', icon: 'clan', label: 'Players', go: onPlayers },
  ];
  return (
    <nav className="console-bar player-bar" aria-label="Pages">
      {items.map((i) => (
        <button
          key={i.key} type="button" className={i.key === on ? 'on' : ''}
          aria-current={i.key === on ? 'page' : undefined} disabled={i.off} onClick={i.go}
        >
          <Icon name={i.icon ?? i.key} />
          {i.label}
        </button>
      ))}
    </nav>
  );
}
