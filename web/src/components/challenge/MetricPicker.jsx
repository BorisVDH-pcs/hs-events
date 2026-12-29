import { useEffect, useState } from 'react';
import {
  METRIC_GROUPS, WOM_METRICS, metricIcon, metricInitials, metricsLabel, searchMetrics,
} from '../../lib/challenge.js';
import TileIcon from '../TileIcon.jsx';

/** admin_challenge_set_metrics' ceiling: each one is a read of Wise Old Man a minute. */
export const MAX_METRICS = 12;

/**
 * What the event counts, chosen by looking at it.
 *
 * This replaced a `<select>` of 114 lines. A dropdown is the right control for
 * a list you already know the answer in -- and nobody knows this one: an
 * organiser deciding what to run this week is browsing, not retrieving, and a
 * list of names in a scrolling box is the worst possible shape for browsing.
 * "Zulrah" is a word; the snake is a picture they recognise without reading.
 *
 * THE ARTWORK IS THE TILE ARTWORK. `public/icons` is already 276 drawings
 * because the bingo boards need them, and a boss is a boss whichever mode is
 * asking -- so this costs no new art and gains whatever lands there next.
 * metricIcon() maps the names that differ and checks the generated manifest,
 * so a metric is never drawn as a broken image.
 *
 * Two have no art: EHP and EHB are Wise Old Man's own arithmetic, not things
 * in the game, so there is nothing to draw. They get a worded tile at the same
 * size rather than a gap or a stand-in picture of something else -- a tile
 * that admits it has no portrait is honest, and one borrowing an unrelated
 * drawing would be a lie the eye believes.
 *
 * SEARCH ABOVE, GROUPS BELOW IT. With a query the groups step aside and the
 * whole list is searched, because somebody typing "vard" wants Vardorvis and
 * not a reminder that he is filed under Bosses. With the box empty the groups
 * are how you browse, which is the case this control exists for.
 *
 * THE LIST IS THE WHOLE SET. A box under the grid used to take a name the list
 * did not carry, for the weeks between Wise Old Man adding a boss and the list
 * being brought up to date. It is gone, so an event counts what WOM_METRICS
 * holds and nothing else: a metric they know and this does not is added there,
 * in lib/challenge.js, rather than typed past the grid here.
 *
 * SEVERAL AT ONCE, with `multiple` (2026-12-07). Raid of the Week wanted
 * Theatre of Blood and its Hard Mode counted together, or every raid, so with
 * it the value is a list and a tile toggles. Two rules come with the list:
 *
 *   One group per list. Raids add to raids and bosses to bosses; a hundred
 *   kills plus a million Fishing xp means nothing, and a clue tier left over
 *   from the default is not something anyone meant to add to Theatre of Blood.
 *   Picking from another group starts a new list, and says so, rather than
 *   refusing the click.
 *
 *   Twelve at most, MAX_METRICS above.
 *
 * With `mixed` as well (Region Bingo's competition, 2026-12-29) the first rule
 * goes: there every pick is a tab of its own and nothing is added up. `max`
 * is then the ceiling.
 *
 * A group small enough to take whole gets "All N" -- the seven raids, the clue
 * tiers -- because "every raid" is the event people actually describe.
 */
export default function MetricPicker({ value, multiple = false, mixed = false, max = MAX_METRICS, disabled, onChange }) {
  const list = multiple ? (value ?? []) : (value ? [value] : []);
  const [group, setGroup] = useState(() => groupOf(list[0]));
  const [query, setQuery] = useState('');
  const [note, setNote] = useState('');

  // Follows the value the form holds, so the grid opens on the group that
  // choice sits in rather than on whichever one is the default. Only when the
  // first choice changes: toggling a second raid must not jump the tabs.
  const first = list[0];
  useEffect(() => { if (first) setGroup(groupOf(first)); }, [first]);

  const searching = query.trim().length > 0;
  const shown = searching
    ? searchMetrics(query)
    : WOM_METRICS.filter((m) => m.group === group);

  const full = multiple && list.length >= max;

  const pick = (m) => {
    setNote('');
    if (!multiple) { onChange(m.value); return; }
    if (list.includes(m.value)) { onChange(list.filter((v) => v !== m.value)); return; }
    if (!mixed && list.length && groupOf(list[0]) !== m.group) {
      setNote(`One group at a time, so that replaced ${metricsLabel(list)}.`);
      onChange([m.value]);
      return;
    }
    if (full) return;
    onChange([...list, m.value]);
  };

  // "All N" for the group on screen, when it fits the ceiling.
  const groupAll = WOM_METRICS.filter((m) => m.group === group).map((m) => m.value);
  const canTakeGroup = multiple && !mixed && !searching && groupAll.length > 1
    && groupAll.length <= MAX_METRICS;
  const hasGroup = canTakeGroup && groupAll.every((v) => list.includes(v));

  const takeGroup = () => {
    setNote('');
    // Off if they are all on; otherwise the whole group, in place of
    // anything picked from another one.
    if (hasGroup) { onChange([]); return; }
    if (list.length && groupOf(list[0]) !== group) {
      setNote(`One group at a time, so that replaced ${metricsLabel(list)}.`);
    }
    onChange(groupAll);
  };

  return (
    <div className="metric-picker">
      <input
        type="search"
        className="metric-search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={`Search ${WOM_METRICS.length} things to count`}
        aria-label="Search what is counted"
        disabled={disabled}
      />

      {!searching && (
        <div className="metric-groups-row">
          <div className="metric-groups" role="tablist" aria-label="Kind of metric">
            {METRIC_GROUPS.map((g) => {
              const n = multiple
                ? list.filter((v) => WOM_METRICS.find((m) => m.value === v)?.group === g).length
                : 0;
              return (
                <button
                  key={g}
                  type="button"
                  role="tab"
                  aria-selected={g === group}
                  className={`metric-group${g === group ? ' on' : ''}`}
                  disabled={disabled}
                  onClick={() => setGroup(g)}
                >
                  {g}
                  {n > 0 && <span className="metric-group-count">{n}</span>}
                </button>
              );
            })}
          </div>
          {canTakeGroup && (
            <button
              type="button"
              className="metric-take-group"
              disabled={disabled}
              onClick={takeGroup}
            >
              {hasGroup
                ? `Clear ${group.toLowerCase()}`
                : `Pick all ${groupAll.length} ${group.toLowerCase()}`}
            </button>
          )}
        </div>
      )}

      {shown.length === 0 ? (
        <p className="muted metric-empty">
          Nothing matches that — try a shorter word.
        </p>
      ) : (
        <div className="metric-grid">
          {shown.map((m) => {
            const on = list.includes(m.value);
            return (
              <MetricTile
                key={m.value}
                metric={m}
                on={on}
                check={multiple}
                disabled={disabled || (full && !on)}
                onPick={() => pick(m)}
              />
            );
          })}
        </div>
      )}

      {multiple && (
        <div className="metric-tally" aria-live="polite">
          {list.length === 0 ? (
            <span className="muted">{mixed ? 'Nothing picked yet.' : 'Nothing picked yet. Pick one, or several to add together.'}</span>
          ) : (
            <span className="metric-tally-head">
              <span className="metric-tally-what">
                {mixed ? `${list.length} ${list.length === 1 ? 'tab' : 'tabs'}`
                  : list.length === 1 ? 'Counting' : `Counting ${list.length}, added together`}
              </span>
              {!mixed && <strong>{metricsLabel(list)}</strong>}
            </span>
          )}
          {(mixed ? list.length > 0 : list.length > 1) && (
            <span className="metric-chips">
              {list.map((v) => {
                const m = WOM_METRICS.find((x) => x.value === v);
                return (
                  <button
                    key={v}
                    type="button"
                    className="metric-chip"
                    disabled={disabled}
                    onClick={() => onChange(list.filter((x) => x !== v))}
                    aria-label={`${mixed ? 'Remove' : 'Stop counting'} ${m?.name ?? v}`}
                  >
                    {m?.name ?? v}<span aria-hidden="true">×</span>
                  </button>
                );
              })}
            </span>
          )}
          {note && <span className="metric-note">{note}</span>}
          {full && <span className="metric-note">{max} is the most{mixed ? '.' : ' one event can count.'}</span>}
        </div>
      )}
    </div>
  );
}

function MetricTile({ metric, on, check, disabled, onPick }) {
  const slug = metricIcon(metric.value);
  return (
    <button
      type="button"
      className={`metric-choice${on ? ' on' : ''}`}
      aria-pressed={on}
      disabled={disabled}
      onClick={onPick}
      title={metric.label}
    >
      {check && <span className="metric-check" aria-hidden="true">{on ? '✓' : ''}</span>}
      <span className="metric-choice-art">
        {slug
          ? <TileIcon slug={slug} fallback={null} />
          : <span className="metric-choice-word" aria-hidden="true">{metricInitials(metric.name)}</span>}
      </span>
      <span className="metric-choice-name">{metric.name}</span>
    </button>
  );
}

/** Which group a metric sits in, defaulting to where most events start. */
function groupOf(value) {
  return WOM_METRICS.find((m) => m.value === value)?.group ?? 'Bosses';
}
