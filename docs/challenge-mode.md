# Challenge: short events

The fifth game mode. Not a board: a start time, an end time, one figure per
entrant, and a ranking.

It exists for the run of short events proposed in Discord — Clue, Boss, Raid and
Skill of the Week, twice a month, plus one larger monthly event — and the shape
is the same for all of them.

## The name

The mode value is `challenge`, not `weekly`. The events are weekly *and*
monthly, and an enum value is forever. Nothing here depends on the name; say so
and it changes, while the migration is still unapplied.

## What a challenge is

| | |
|---|---|
| Lives in | `games`, `mode = 'challenge'`, with `starts_at` and `ends_at` |
| Entrants | People opt in while it is open. No sign-up, no row on the ranking |
| Solo or teams | The organiser picks per event (`challenge_setup.solo`) |
| The figure | Up to two per event: one from Wise Old Man, one declared by the player |
| The winner | Whichever figure the organiser said ranks (`ranked_by`) |

`grid_size` is left at its default and means nothing here. The column is `not
null` on the shared table and no challenge reads it; widening that constraint
for a mode with no board would be worse than ignoring it.

## The two figures

An event has a WOM figure, a declared figure, or both. Boss of the Week is the
case that needs both: Wise Old Man counts the kills, and the loot is a number
only the player can give.

### From Wise Old Man

[WOM](https://docs.wiseoldman.net/api/competitions/competition-endpoints) reads
the OSRS hiscores, which covers every metric the proposed events use — bosses,
skills, clue tiers and raids alike.

- `POST /v2/competitions` creates one from a title, a metric, `startsAt`,
  `endsAt` and a list of RSNs. It answers with an id and a `verificationCode`.
- `GET /v2/competitions/:id` **needs no authentication** and gives every
  participant's `start`, `end` and `gained` for the metric.
- `POST /v2/competitions/:id/update-all` asks WOM to re-read the hiscores. It
  needs the verification code, and WOM does not promise it worked.

The verification code is a credential. It lives in `challenge_wom`, which has
RLS on and **no policies at all** — the same arrangement `discord_webhooks`
uses, for the same reason. It must never become a `VITE_` variable.

Organisers can read it, under Run → Wise Old Man, from a button that fetches it rather
than a field the page already holds. Nobody else can, at any level.

**That code exists in exactly one reply, and WOM will not issue another.** It
comes back from `POST /v2/competitions` and nowhere else, so losing that reply
loses the ability to edit the competition for good — the standings can still be
read, since the GET is public. Test TFA lost one this way on 2026-10-25: pg_net
timed out at its five-second default while WOM took 4.8s to answer, and WOM
created the competition regardless. Hence `challenge_wom_timeout()`, which every
sender now passes, and the two repairs beside it: link the competition WOM
already made, or ask for a new one.

**The RSN is the join key, and ours is not trustworthy.** `profiles.rsn` is
typed by the player at sign-up and has never been checked against anything. WOM
matches on the exact username. So a challenge stores the RSN **on the entry**,
snapshotted at sign-up, and refuses one WOM has never heard of. Fixing a profile
later must not silently change what a finished ranking was scored on.

### Declared by the player

A number the player types, backed by two screenshots: one at the start, one at
the finish. The site cannot read a screenshot, so the figure is the player's
word and the evidence is what makes it checkable.

**The picture is a file.** It goes to the same private `evidence` bucket the
tiles use, under `challenge/{game_id}/{entry_id}/{uuid}` — a namespace of its
own, because that bucket's original policies gate on the team folder and a solo
challenge has no team (20261026140000). `challenge_add_shot` rebuilds the
prefix server-side and refuses a path that does not start with it, so the path
is never taken on trust. Links pasted before uploads existed still open: `url`
and `storage_path` sit side by side and a screen draws whichever it is handed.

**One picture a phase.** `challenge_max_evidence()` allows five, and always
did, so that a shot cropped wrong can be taken again — it was never an ask for
five. The screen shows the newest one, with a Replace under it and any earlier
try folded away; the cap is a backstop nobody meets. Replacing supersedes
rather than deletes, because evidence is immutable for players on purpose
(`0021` grants no delete policy), so the organiser can still see what came
before.

- The model names it per event — `declared_label` and a `declared_unit` of
  `gp` or `count` — but **the form no longer asks**. There is no third thing a
  player hands in, so it writes "Loot value" in `gp` and nothing else. The
  columns stay as they are: an event made before this, or by hand, keeps its
  own label and scores exactly as it did.
- `gp` is stored in **tenths of a million**, the unit `web/src/lib/millions.js`
  already uses everywhere, so 0.5m is 5 and the existing formatting works. The
  column is `bigint`, not the `smallint` a value tile uses: that caps at 1000m,
  and a week of raids passes it.
- The organiser sees every entry with its screenshots in one list and **can
  alter the number**. An altered figure records who altered it, so a ranking
  always says whose number it is showing.

## The two events the form makes

The model carries both figures and lets `ranked_by` pick the winner, which is
more shapes than anybody runs. The New game form asks one question with two
answers:

| | What it counts | What wins it | Handed in |
| --- | --- | --- | --- |
| **Hiscores** | the metric, off WOM | the same count | nothing |
| **Loot** | the metric, off WOM | the loot value | two screenshots |

Both count a metric, so the metric is asked once, under either answer.

A loot event **shows both figures and ranks on the loot**, which is the point
rather than a detail: the WOM count keeps climbing after a player hands their
finish screenshot in, so somebody who carries on will show a count their loot
does not cover. The count is there to read; the loot decides.

This narrows the form, not the model. A declared-only event, a figure called
something else, a plain `count` and a WOM-ranked event that also collects a
number are all still valid `challenge_setup` rows and still score, draw and end
as they did — they are simply not among the things the form makes. Nothing was
migrated, so widening it again is one file.

## How it is scored

`ranked_by` is `wom` or `declared`, set when the event is created. The other
figure is still collected and still shown in its own column — it just does not
decide the winner. One ranking, one winner.

A team's figure is **the sum of its members'**, which is what a clan event
normally means and what WOM's own team competitions do.

## Fetching

Two things ask Wise Old Man for figures: an open page, every minute, and the
database's own clock (`event_clock`, `20261225130000`), every ten minutes when
no page has. Both call the same idempotent functions.

The fetch is in two phases, because `pg_net` is
fire-and-forget and we need the reply:

1. `challenge_fetch(game_id)` queues `net.http_get` and logs the request id in
   `challenge_fetch_log`, exactly as `relay_pending` logs a Discord post.
2. `challenge_reconcile(game_id)` reads `net._http_response` for that id, parses
   the participations out of the body and writes each entry's figures — the same
   trick `relay_reconcile` uses to find out what Discord did with a message.

Both are idempotent and both are rate-limited by `challenge_wom.fetched_at`, so
a room full of open browsers costs one fetch, not thirty. WOM allows 20 requests
a minute without a key.

## Starting and finishing on the clock

`20261026150000` gives an event a start time that is acted on, by
`challenge_tick(game_id)`. pg_cron calls it every minute through `event_clock`,
so an event nobody has open still starts and finishes; an open page calls it
too when a countdown reaches zero, which makes it seconds. It is granted to
`authenticated` on purpose, and that is safe because it
reads the times on the event rather than who is asking, refuses anything the
clock has not already earned, and takes `for update` on the games row so a
clan's worth of phones do between them exactly what one would.

The two transitions were split out as `challenge_do_start` and
`challenge_do_end`, with no checks in them and no grants on them. `challenge_start`
and `challenge_end` keep every check they had and call those; the tick calls
them too, having checked the clock instead. One body each, so the button's path
and the clock's path cannot drift.

Three things the clock does differently from the button:

- **It starts an event nobody has joined.** `challenge_start` refuses an empty
  event, and a team event with anybody unseated. Those are right for a person
  pressing a button too early and wrong for a Monday morning — an event that sat
  in setup because nobody had signed up is the thing this removes. Affordable
  only because sign-ups now stay open while it runs.
- **It creates the WOM competition in two places.** `challenge_wom_create`
  *raises* when nobody with a RuneScape name has joined, and the start calls it,
  so an empty scheduled start would roll itself back. The tick therefore creates
  the competition only when there is somebody to put in it — and creates it
  later, on the first tick that finds a running event with entrants and no
  competition, because `challenge_wom_add` returns null where there is no
  competition to add to and an event that opened empty would otherwise score
  nothing all week.
- **Ending takes two passes.** A ranking is settled on figures *asked for after
  the end time*, a good answer for every metric (`challenge_final_figures`,
  `20261225170000`), and `pg_net` is fire-and-forget, so queueing the fetch and
  reading its reply are different transactions. The first tick after the end
  time asks; the next one, ten seconds later on an open page and a minute later
  without one, settles it. It used to accept anything under fifteen minutes
  old, which the ten-minute fetch always was, so the last minutes were not
  counted. When Wise Old Man has given no full answer half an hour after the
  first ask, the event settles on the last figures it did give and the result
  says so (`old_figures`).
- **WOM is asked to read everybody again once**, about five minutes before the
  end (`challenge_wom_update_all`), because WOM only knows what it last read.
  Nothing waits for it. An event finishes shortly after
  its end time rather than on it, which is what the right winner costs.

**A loot event takes the last number for 15 minutes after the end.** The
finishing screenshot shows the loot at the end, so it cannot be in before it.
`challenge_closes_at` is the deadline for the number and the finish picture
(not the start picture, and not a new sign-up); the clock settles the event
then, and the button can still end it sooner. Events ranked on the hiscores
have no such wait.

**Nobody wins on nothing**, and **a correction after the end moves the winner**
(`challenge_resettle`): a second `challenge_ended` with `corrected` in it, only
when the winner is somebody else.

Both buttons stay. Start event is now "go early", End event now is "call it
early", and an organiser can move the start time while the event is waiting.

## Events

`challenge_declared` and `challenge_ended` only. Joining emits nothing: with the
whole clan opting in over a day it would bury the feed, the same judgement that
keeps `bingo_open_tile` silent.

## Sign-ups stay open while it runs

They did close at the start, and that was a limitation rather than a rule
anyone wanted: the WOM competition was created from exactly the people who had
joined, so a latecomer would have sat on our ranking and not on WOM's, scoring
zero for a week they actually played.

`20261026120500` uses WOM's add-participants endpoint, so `challenge_join`
takes somebody mid-event and `challenge_wom_add` puts them on the live
competition. `challenge_entries.wom_added_at` is null until WOM confirms it, and
the player's own screen says so in red while there is still time to fix it —
being on this ranking and being on WOM's are two different things, and the one
unacceptable outcome is finding that out at the end of the week.

WOM measures every participant from the competition's own start, so a latecomer
is credited with the days before they joined. The sign-up card says that before
they sign up, not after.

## Before it starts, it is the waiting screen

While a challenge is in `setup` or `placement` the player's screen is
`components/WaitingScreen.jsx` — the same room the four board modes wait in,
with the same radar, clock, launch line and credits. It used to be the ordinary
layout: a head card, a sign-up card and a ranking that said it opened later.
Nothing on that screen could be read yet, so three cards were three ways of
saying "not yet".

What the mode passes in is its own words (`waitingWords('challenge')`), the
metric's art and name, and the one action — sign up, or take yourself out
again. The account the entry will be scored on is stated rather than asked,
because it is already the player's main; `use another account` opens the real
`ChallengeRsnField` behind it, and it opens itself when nothing is saved,
since then there is no sensible default to state.

The screen is drawn by `ChallengeGame`, not by `App.jsx` as the board modes'
is: the entrant count, the metric and the saved accounts all come from the
challenge RPCs, which nothing else calls. `App.jsx` only puts `waiting-app`
on the page behind it.

It gives way the moment the event is live. A latecomer gets the sign-up card
on the ordinary screen instead, which is right — by then there is a ranking
behind it worth arriving to.

## The shared functions are patched, not rewritten

Bingo, snakes and territory each added their mode by copying a shared
function's latest definition **out of the ledger** and re-emitting it with
their lines added. That stopped being safe on 2026-10-25.

`20261025130000` swapped the guard on 44 functions **at runtime**, with
`pg_get_functiondef` and `regexp_replace`. The migration files never saw those
edits, so the newest `admin_new_game` in the repo still reads
`if not is_admin()` while the one in the database reads
`if not may_run_mode(p_mode)`. Re-emitting the repo's copy would have handed
every moderator's permission quietly back to admins only.

So `20261026120200` patches the five it needs the way the sweep patched its
own: read the **live** definition, change one fragment, assert it matched
exactly once, put it back. Nothing looks at the guard, so whatever it now says
is carried through untouched.

| Function | What changed |
|---|---|
| `admin_new_game` | refuses `challenge`, points at `admin_new_challenge` |
| `start_game` | refuses `challenge`, points at `challenge_start` |
| `admin_end_game` | hands `challenge` to `challenge_end` — ending a game is one button whatever the mode |
| `admin_game_readiness` | leaves challenges out; they have no board to count |
| `discord_line` | asks `challenge_discord_line`, the same hand-off snakes and territory use |

`admin_game_readiness` doubles as an integrity check. Its anchor is
`where may_manage_game(g.id)`, which exists **only** because the sweep put it
there. Run this against a database the sweep has not reached and that pattern
matches zero times, so the whole migration aborts instead of half-applying.

## Finding one

This is the one thing the player screen could not do with what was already
there. Every other mode is reached through the roster: `listMyGames`
(`web/src/lib/games.js`) reads `team_members` and answers "which games am I
in". A challenge is opt-in and a solo one has no teams at all, so there is
nothing in `team_members` to find — and an event nobody has joined yet has
nothing anywhere, which would leave the sign-up screen unreachable by the
people it is for.

So `20261026120300` adds `challenge_list()`. It answers with every event open
or running, every one this player entered in the last fortnight, and every one
they organise — each with its setup, how many have signed up, and whether this
caller is one of them. `challenge_setup` and `challenge_entries` both have RLS
on and no policies, so this is the only way in, and it carries counts rather
than names: **who** has signed up stays the organiser's business until the
event starts, which is the same rule `challenge_standings` keeps.

`listMyGames` folds those into the picker after the rostered games, joined
ones first. The order is not cosmetic. `App` opens `mine[0]` for anyone with
no stored choice, so sorting the whole list by date would move every player
off the bingo they are playing the moment an organiser creates next week's
event.

## Deleting one deletes its competition

(A Region Bingo's team competition goes the same way: `challenge_wom_destroy`
handles both. See region-bingo-rules.md, "The Wise Old Man competition".)

Only an admin can delete a challenge (`20261224230000`).

**Deleting a challenge here deletes its competition on WOM too**, when this
site holds the verification code (`20261221130000_wom_delete_with_game.sql`).
`admin_delete_game` queues `DELETE /competitions/:id` with the code in the
body, then deletes the game, in one transaction; pg_net sends nothing until
that commits. WOM issue the code once, and before this it went with the game
by cascade, so a deleted event left a competition nobody could ever delete.

The console's delete dialog says what will happen (`ChallengeDeleteWarning`):
the competition goes too, with a link to it; or, for a competition linked
without its code or a create request that is still out or was lost, what stays
behind on wiseoldman.net and why.

WOM answers after the dialog has closed, so the answer has a card of its own:
**Wise Old Man deletes**, on the Games pane, for whoever runs challenges
(`WomDeletions.jsx`). Each request is a row in `challenge_wom_deletions`, which
is not tied to `games` and so outlives the event, and `admin_wom_deletions()`
reads WOM's reply out of `net._http_response` into it:

| WOM answers | Shown as | The code |
| --- | --- | --- |
| 2xx | Deleted | dropped |
| 404 | Already gone | dropped |
| anything else, with WOM's message | Refused | kept: Try again, Show code, Set aside |
| no reply, a timeout, or nothing within pg_net's six hours | No answer | kept: the same three |

A refused or unanswered delete stays on the card until somebody tries again or
sets it aside (deleted by hand on wiseoldman.net, or to be kept there after
all); setting it aside drops the code. The rest drop off after a day. The card
reads again every few seconds while an answer is due, then once a minute.

WOM's real answers were checked on 2026-12-21 with one throwaway competition,
made for the check and deleted by it: the right code gets 200, then 404 to a
GET and to the same delete again; a wrong code gets **403**
`INCORRECT_VERIFICATION_CODE`; no body gets 400. The migration's header has
them in full. pg_net's half was checked on the local stack against a stand-in
for WOM: it does send the body with a `DELETE`, and those answers come back as
Deleted, Refused and Already gone, and an unreachable server as No answer.
`scripts/challenge-smoke-test.sql` (section 8b) checks the rest with replies
written into `net._http_response` by hand.

Ending a challenge deletes nothing: the competition is the public record of
the result. There is no "keep it on WOM" choice when deleting; Set aside is the
way to leave one there after a refusal.

### Why it was taken out once, and why that proved nothing

This was automated in `20261026170000` and taken back out in `20261026180000`,
because it did not work. "Test TFA" was deleted on 2026-10-26, the game went,
and competition 162883 was still live afterwards with its `updatedAt`
untouched.

**That test could not have passed, whatever the code did.** 162883 is the
competition whose create reply was lost on 2026-10-25 (see
`20261026130200_challenge_wom_timeout.sql`): WOM made it, and the verification
code was in the reply nobody heard. So this site never had the code. With no
`challenge_wom` row nothing was sent; with one linked by hand, the code was
empty and WOM refuses a delete without one. Either way the competition looks
exactly as it did, and an untouched `updatedAt` cannot tell "nothing arrived"
from "arrived and was refused". That version kept nothing it could check;
`challenge_wom_deletions` is the part it was missing.

Those two migrations had a second effect, found on 2026-12-21: each rewrote
`admin_delete_game` from the 0006 copy, which says "Admins only", and so undid
what the moderator sweep had done to it the day before. A moderator could not
delete a game in their own mode from 2026-10-26 until
`20261221120000_moderators_delete_games_again.sql` patched it back.
`20261224230000_only_admins_delete_games.sql` then made it admin only on
purpose, and `scripts/challenge-smoke-test.sql` checks that.

## An end time is not only a bingo's

`admin_set_end_time` has refused every mode but bingo since
`20261001120100`, and said so: *Only a bingo has an end time*. That stopped
being true when territory landed — the end time is the whole of how a conquest
finishes, and the console has offered an editor for it ever since, which has
been refused every time it was pressed. A challenge needs one too, and for a
harder reason: `challenge_start` will not start an event whose end time has
passed or is missing, and the organiser had no way to set it.

`20261026120400` patches that one check to name the three modes that have an
end time. The territory bug is fixed in the same breath rather than left in
place beside the fix for it.

## What is built, and what is not

Done:

- `20261026120200_challenge_rpcs.sql` — creating an event, joining and leaving,
  declaring a figure with the shots behind it, the organiser's review list with
  correct-and-verify, the ranking, starting, ending, and both halves of the Wise
  Old Man call.
- `20261026150000_challenge_schedule.sql` — the start time, and the clock that
  acts on both times. See *Starting and finishing on the clock*.
- The console — Challenge in New game with its own body (what it is scored on,
  rather than how big the board is), its own checklist, both times, Start event,
  End event now, and a Run group with the ranking, the review list and a Refresh
  button for the figures. Set up shows Overview and Discord only: a challenge has
  no board and no roster.
- The player screen — `components/challenge/`. Before it starts, the shared
  waiting screen with one button on it; once it is running, the RSN WOM will
  match, the number, the start and finish shots hung on it, and the ranking. It loads its own data rather than going through `board_for_me`:
  that function answers in one call because every other mode is a board, and
  teaching it a fourth shape would mean editing a shared function for the one
  mode that has nothing in common with the others.
- `scripts/challenge-smoke-test.sql` runs three events through the real
  functions as throwaway accounts and rolls everything back, Wise Old Man's
  replies included: they are written into `net._http_response` by hand, and
  nothing it queues for WOM is ever sent, because nothing commits.

Still to come:

1. Nothing outstanding. Latecomers landed in `20261026120500` and scheduling in
   `20261026150000`; what is left is whatever the first scheduled event turns up.

## Who may run one

Nothing to do. `may_run_mode('challenge')` works the day the enum value exists,
because the moderator gates are generic over `game_mode`. The Discord mod gets
`challenge` and nothing else:

```sql
insert into moderator_modes (profile_id, mode)
select p.id, 'challenge'::game_mode from profiles p
 where lower(p.display_name) = lower('REPLACE WITH USERNAME')
   and not p.is_admin;
```
