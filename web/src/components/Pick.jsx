/**
 * One answer to a question that has a small, named set of answers.
 *
 * The admin console had two ways of asking. Step one of the wizard drew a
 * bordered box per choice -- title, a line saying what it means, gold when
 * picked -- and you pressed the box. Every other question drew a bare native
 * radio or checkbox in a flat list, with the explanation demoted to a grey
 * parenthetical. So inside one wizard the way you answer changed between
 * step one and step two, and the second way asked you to hit a 13px square.
 *
 * This is the first way, made general. The box is the hit target, the mark is
 * drawn rather than native so it can be the size of a thing you aim at, and
 * the blurb sits inside the box it belongs to instead of in brackets.
 *
 * The input stays a real radio or checkbox -- hidden, never replaced -- so the
 * group is still a group to a screen reader, still reachable by keyboard, and
 * still answers arrow keys the way a radio group should.
 */

/**
 * The box.
 *
 * `children` are the settings this answer switches on, and they render inside
 * the box, below the label, only while it is picked. They sit OUTSIDE the
 * <label> on purpose: a label forwards clicks to its control, so a text field
 * nested in one would toggle the answer it belongs to every time you clicked
 * into it.
 */
export function Pick({
  type = 'radio', name, checked, onChange, disabled = false,
  title, blurb, children,
}) {
  return (
    <div className={`pick${checked ? ' on' : ''}${children && checked ? ' open' : ''}`}>
      <label className="pick-head">
        <input
          className="pick-input"
          type={type}
          name={name}
          checked={checked}
          onChange={onChange}
          disabled={disabled}
        />
        <span className={`pick-mark pick-mark-${type}`} aria-hidden="true" />
        <span className="pick-text">
          <strong>{title}</strong>
          {blurb && <span className="muted">{blurb}</span>}
        </span>
      </label>
      {children && checked && <div className="pick-more">{children}</div>}
    </div>
  );
}

/**
 * The question above its answers.
 *
 * A fieldset and a legend rather than role="radiogroup" and an aria-label: it
 * names the group natively, it is the right element for a set of checkboxes
 * too, and the question is then on screen instead of only in the markup.
 *
 * `label` instead of `ask` where the step has already asked the question in
 * its own heading: the legend stays, and only stops being drawn.
 *
 * `even` where no box opens anything, so a row of them stands at one height
 * whatever its blurb runs to. Not the default: where a box DOES open, matching
 * its neighbour to it would leave that neighbour mostly empty.
 */
export function PickSet({ ask, label, children, wide = false, even = false }) {
  return (
    <fieldset className="pick-set">
      <legend className={ask ? 'pick-ask' : 'pick-ask-hidden'}>{ask ?? label}</legend>
      <div className={`pick-grid${wide ? ' wide' : ''}${even ? ' even' : ''}`}>
        {children}
      </div>
    </fieldset>
  );
}

/**
 * The same choice, shrunk to a tick box in a table.
 *
 * For the kinds of event a moderator runs: a row per person and a column per
 * kind. The column heading names it on a wide screen, so the words beside the
 * box only show on a phone, where the row folds out into a short list.
 */
export function PickCell({ checked, onChange, disabled = false, label, row }) {
  return (
    <label className={`pick-cell${checked ? ' on' : ''}`}>
      <input
        className="pick-input"
        type="checkbox"
        checked={checked}
        onChange={onChange}
        disabled={disabled}
        aria-label={`${label}, ${row}`}
      />
      <span className="pick-mark pick-mark-checkbox" aria-hidden="true" />
      <span className="pick-cell-label" aria-hidden="true">{label}</span>
    </label>
  );
}
