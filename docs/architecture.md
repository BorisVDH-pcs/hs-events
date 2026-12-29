# Architecture

> **Game modes.** Since `feat/game-modes`, every game has a `mode`:
> `battleships` (everything below) or `bingo`. Bingo reuses tiles, claims,
> evidence and the feed. It hides its claims from players, stores a finished
> tile as `status = 'completed'` rather than a shot, and ends on a full card or
> on `games.ends_at`. See [multi-game-plan.md](multi-game-plan.md) for what
> changes per mode and how to add another one.

## Data model

```
profiles ──< team_members >── teams ──< ships ──< ship_cells
                                │
games ──────────────────────────┤
  │                             │
  ├──< tiles ──< tile_options   │
  │      ↑ │                    │
  │      │ └──< tile_claims >───┘
  │      │            └──< tile_evidence >── tile_options
  │      │
  │   (copied from, not linked to)
  │      │
  │   tile_library ──< tile_library_options
  │
  ├──< game_events
  └──< score_events (via teams)
```

| Table | Holds |
|---|---|
| `profiles` | One row per logged-in user, mirrors `auth.users` |
| `games` | A single match: status, grid size, fleet composition, active-tile limit, winner |
| `teams` | Exactly two per game (enforced by trigger), plus the Discord role to ping |
| `team_members` | Who plays for whom, and who is captain (captains place the fleet) |
| `game_signups` | Who put their hand up for a board event, before anybody was put on a team |
| `profile_accounts` | The RuneScape names a player says are theirs; the primary one is mirrored into `profiles.rsn` |
| `tiles` | The 100 tasks — coordinate, name, icon, target, and the **completion rule** |
| `tile_options` | The drops a tile lists, their points, and the set (`grp`) each belongs to |
| `tile_claims` | Claim → fire. A completed claim *is* a shot |
| `tile_evidence` | One row per screenshot: which option it shows, what it scored |
| `tile_library` / `..._options` | The reusable tile catalogue the board builder draws from |
| `ships` / `ship_cells` | Each team's placement. **Secret from the opponent** |
| `game_events` | Append-only feed: powers Realtime and the Discord relay |
| `score_events` | Legacy manual-adjustment history, retained but no longer used by scoring |

### The catalogue is copied onto a board, not joined to it
`tiles.library_id` records where a square came from, and nothing more. The name,
the target, the rule and every option are **copied** at placement time. A board
that has started must not change under the players because someone tidied a
catalogue entry — so editing a live board means writing both sides, and
`library_id` is how you find the squares to write.

### A tile says when it is finished, and the database decides
`tiles.completion` picks between five rules (`points`, `one_set`, `each_set`,
`points_per_set`, `value`) and `claim_is_complete()` is the sole authority on
whether a claim may become `fired` — called by both `add_evidence` and the table
trigger that guards the transition, so the two cannot drift. `tileProgress.js`
mirrors the same logic client-side purely so the Submit button can say "Submit &
fire" before the round trip; nothing it computes is trusted. The rules are
tabulated in [v4-handover.md](v4-handover.md).

### The tile grid is shared
Both teams see the same task at the same coordinate — that is how the original
worked, and both `Enemy` tabs confirmed identical tile names at identical positions.
So `tiles` hangs off `games`, not off a team. Each team claims and fires them
independently against the opponent's board.

### A shot is a completed claim
There is deliberately no separate `shots` table. In this game you fire *by*
completing a tile's task, so `tile_claims` going `active → fired` with a
`result` carries everything a shot needs. One table, one source of truth.

### Ship-sunk is derived, never stored
The view `ship_status` counts, per ship, how many of its cells the *opponent* has
hit and compares that to the ship's size. The Sheets version diffed a snapshot
kept in `PropertiesService`, which drifted on reset and could miss concurrent
sinks — this cannot.

### Score is derived too
`team_scores` counts each team's fired hits directly from `tile_claims`. One hit
is one point; tiles completed, misses, sinkings and manual adjustments are worth
zero. Nothing stores a running total, so it cannot drift from the board.

The earlier configurable weights and manual-adjustment endpoints were retired
in 0020. Their columns and `score_events` rows remain only as inactive migration
history. A database constraint fixes the old weight columns at `0,1,0`, and
`team_scores` ignores `score_events`, so neither can affect a score.

### Tile suggestions
Players suggest tiles into `tile_submissions` (20261004120000), never into
`tile_library` directly. Accepting a suggestion **copies** it into the
catalogue through `admin_save_library_tile`, so there is still one definition
of a valid catalogue entry, and sets the entry's `created_by` to the player.

- **Players cannot read the catalogue.** It is the pool boards are filled
  from, and bingo hides its card until Start so nobody works ahead. Reading
  the catalogue would give away most of that card. Duplicates are caught by name
  instead: `tile_name_status` answers only "taken or not" for a name the player
  has already typed. The organiser sees near-misses at review, where the
  catalogue is already loaded.
- **Players delete nothing.** The table has no client grants at all. A player
  can edit or withdraw their own suggestion while it is pending. Withdrawing
  sets a status and keeps the row. Refused suggestions stay with their note.
  The only thing that removes rows is `admin_delete_account`, which takes a
  troll's suggestions with it (`on delete cascade`).
- At most 10 pending suggestions per player.

Checked by [scripts/submissions-smoke-test.sql](../scripts/submissions-smoke-test.sql).

### Signing up for a board event
A challenge has always been opt-in: players sign themselves up and
`challenge_entries` is the list an organiser works from. The other four modes
had nothing of the kind, so making teams meant working through `profiles` —
every account that has ever registered — whether or not that person was playing
this week. `game_signups` (20261026160000) is the same step for the modes that
have a board: one row per person per event, with the RSN snapshotted as
`challenge_entries` snapshots it, and nothing else.

- **It is a shortlist, not a gate.** No mode's rules read it and `start_game`
  does not look at it. An organiser can put anybody on a team, signed up or not
  — the events that were running when this was added have rosters and no
  sign-ups at all, and somebody who asked in Discord still has to be addable.
  So the Roster picker opens on who signed up and keeps every other account one
  press behind a disclosure, rather than refusing the ones who did not.
- **A challenge is refused, by trigger.** A sign-up row for a challenge would
  be a second, emptier answer to a question `challenge_entries` already
  answers, and the two would drift apart the first time anybody read the wrong
  one. Widening `challenge_entries` to cover five modes was the alternative:
  four modes' worth of null columns on the one table a finished ranking is
  scored from.
- **A count, never a list.** `game_signup_list` tells every player how many
  have signed up and whether they themselves have, the same line
  `challenge_list` draws. Who signed up comes from `admin_game_signups`, gated
  on `may_manage_game`.
- **Sign-ups close when the game starts**, unlike a challenge's, which stay
  open for the whole event. A board game is played by teams formed before it
  began, so a latecomer is an organiser's decision rather than a stranger's.
- **A player takes their own name off; an organiser takes anybody's.**
  `game_signup_leave` refuses once the caller is on a team, so that nobody
  quietly leaves the list while staying in the game — but that left rows
  nobody could clear at all, since removing somebody from a team only drops
  them back into the shortlist. `admin_game_signup_remove` (20261027120000)
  clears one row on `may_manage_game`. It carries no status guard, because a
  list is worth tidying precisely once it has gone stale, and it leaves
  `team_members` alone: somebody already rostered stays on their team and goes
  on playing.
- The table has RLS on, no policies, and every grant revoked; the five
  functions above are the only way in.

Checked by [scripts/game-signups-smoke-test.sql](../scripts/game-signups-smoke-test.sql),
and rolled back by [scripts/rollback-game-signups.sql](../scripts/rollback-game-signups.sql)
— or, for the organiser's remove alone,
[scripts/rollback-admin-signup-remove.sql](../scripts/rollback-admin-signup-remove.sql).

### Hidden games
Asked for by Boris on 2026-11-21, to play-test on the live site without the
clan coming across a test game. `games.hidden` (20261121140000), set by
`admin_set_game_hidden` on `may_manage_game`, from a switch in the console's
Set up pages or in the new-event form.

- **Off two lists, nothing more.** A hidden game is left off "Now running"
  on the login page, which reads `games` and asks for `hidden = false`, and
  off `game_signup_list` for everyone but its organisers, its roster and the
  people who signed up. Every other screen already shows a game only to the
  people in it: Home's own games come from `team_members`, and the console is
  for organisers.
- **Only an organiser signs up for one.** `game_signup_join` answers a
  hidden game the way it answers one that does not exist, unless the caller
  may manage it. An organiser still puts anybody on a team by hand.
- **Hidden, not secret.** `games` stays `for select using (true)`, so its
  name, mode and times can be read by anyone who asks the API directly, as
  for every game. Narrowing that would mean narrowing `teams` and
  `team_members` with it, which much of the site reads directly.
- **Playing is unchanged.** Nothing but the switch and the two sign-up
  functions reads the column; a hidden Region Bingo still takes Drops from
  Dink.
- **Board modes only.** A challenge's list is the only way into it, so
  `admin_set_game_hidden` refuses to hide one.

Checked by `runelite-plugin/server/test/hidden.test.mjs` on a replay of every
migration, and on the local Supabase stack by `stack.test.mjs`.

### The names a player plays under

`profile_accounts` (20261026130000) is the one table here with real policies
rather than none, and its read policy has always said:

```sql
using (profile_id = auth.uid() or is_admin() or is_moderator())
```

The owner, and organisers. **Not the clan** — people hide their alts, and a
settings screen should not publish them. A player's *primary* name stays as
visible as it ever was, because `profiles.rsn` is mirrored from it and
`profiles_read` answers that to every signed-in player. Signed out, the table
is closed, and nobody writes to it directly (`20261225130200`).

For a year the organiser half of that policy had nowhere to happen. The only
function over the table was `my_accounts()`, filtered to `auth.uid()`, so the
console showed one name at a time and never a list — `profiles.rsn` wherever
players are listed, `admin_challenge_entries.rsn` on an entry,
`admin_game_signups.rsn` on a sign-up. None of them answers the question
somebody actually asks, which is *which accounts does this player have, and
has Wise Old Man ever found them*.

`admin_profile_accounts` (20261027130000) does, on `is_admin() or
is_moderator()` — the policy's own words, not `may_manage_game`, because this
is not about an event.

- **It is read only.** Every insert, update and delete policy on the table is
  `profile_id = auth.uid()`. The list belongs to the player; an organiser
  reads it and tells them if a name is wrong.
- **The WOM columns are the point.** `wom_found` is three-valued, and `false`
  is the one worth acting on: WOM's `addParticipants` validates a name's
  format and nothing else, so a typo is accepted with a 200 and then scores
  zero for a week. Those columns are why this is a function rather than the
  client reading a table it is already allowed to read — they come from
  `challenge_entries`, which has RLS on with no policies at all.
- **One body, two gates.** `profile_accounts_for(profile)` holds the query;
  `my_accounts()` passes `auth.uid()` and `admin_profile_accounts(profile)`
  passes anything, after its check. The helper asks nobody anything, so it is
  revoked from `authenticated` as well as from `anon` — only the two wrappers
  may run it, which they do as the owner.

Rolled back by
[scripts/rollback-admin-profile-accounts.sql](../scripts/rollback-admin-profile-accounts.sql),
which puts `my_accounts()` back to its standalone body before dropping the
helper.

## Game rules, and where each is enforced

| Rule | Enforced by |
|---|---|
| No turn order — fire whenever a slot is free | Nothing to enforce; no rule exists |
| At most **2 active tiles** per team | `before insert` trigger on `tile_claims`, reading `games.max_active_tiles` |
| A team claims a given tile at most once | `unique (team_id, tile_id)` |
| A team's ships may not overlap | `unique (team_id, row, col)` on `ship_cells` |
| Fleet must be exactly `2,3,3,4,5`, straight and contiguous | `place_fleet()` |
| **Fleets frozen once the game starts** | `before insert/update/delete` triggers on `ships` and `ship_cells` |
| Game ends when one fleet is fully sunk | `fire_tile()`, off the `ship_status` view |

### Why fleets are frozen by trigger, not just in the RPC
"Once the game starts, fleets cannot be moved by anyone" is a rule about *everyone* —
so it cannot live in the RPC alone, or a service-role call, an admin script or a
manual SQL edit would slip past it. The triggers sit on the tables themselves and
reject any write while the game is not in `placement`. (They allow cascade deletes,
so a game can still be torn down cleanly.)

## The two secrets

Everything else about this design follows from these:

1. **Enemy ship placement.** `ships` and `ship_cells` are readable only by members of
   the owning team. The opponent learns a cell's contents only as the result of
   their own shot.
2. **Unclaimed tile contents.** Teams pick tiles blind — a coordinate, not a task.
   So `tiles` has an RLS policy of `using (false)`: no client reads it directly. The
   app reads the `tiles_for_me` function, which returns `name` and `icon` only for
   tiles the viewer's own team has already claimed, and nulls for the rest.

   The icon is redacted for the same reason the name is: a Dragon warhammer on an
   unclaimed square gives it away. That redaction is also what keeps the image
   files out of reach — with no slug there is no filename, so an unclaimed tile
   generates no request and appears nowhere in the network log.

Because both are enforced in the database rather than the UI, there is no request a
determined player can craft to get around them — unlike the spreadsheet, where the
tile data sat in a reachable tab and placement was one `IMPORTRANGE` away.

### The event feed is the back door to secret #2
`game_events.payload` is world-readable, so it must never carry a tile's `name` or
`icon`. If it did, a team could read the opponent's claimed tiles out of the feed
and so learn what those same tiles are on its own board — the grid is shared.
Events therefore store `tile_id` and `position` only, and each client resolves the
name through `tiles_for_me`. The spreadsheet had the identical rule: its private
webhook named the tile, its general webhook deliberately did not.

## Game logic as RPCs

Clients hold **no** insert/update/delete rights. Narrow `security definer`
functions are the entire write surface for game actions:

| Function | Does |
|---|---|
| `place_fleet(team_id, ships)` | Captain-only, placement phase only. Validates each ship is straight, contiguous and in bounds, and that the fleet matches `2,3,3,4,5` |
| `start_game(game_id)` | Checks two teams with complete fleets, then flips to `active` — the point after which fleets are frozen |
| `claim_tile(tile_id)` | Reveals the tile to the claiming team and takes one of its two slots. No question — the pick *is* the move |
| `fire_tile(claim_id)` | Resolves HIT/MISS **synchronously**, frees the slot, and emits `shot_fired`, `ship_sunk`, `game_won` events as warranted |
| `rename_team(team_id, name)` | Lets an admin rename either team or a captain rename only their own; validates the name and emits `team_renamed` for live refresh |

## No more polling

The Apps Script ticked a checkbox and then polled a cell for up to 120 seconds
waiting for spreadsheet formulas to recalculate. Here `fire_tile()` returns the
result directly, and every other client learns about it through Supabase Realtime
subscribed to `game_events`.

Two limits sit behind that, both found by rehearsing an event with 60 simulated
players on a local copy (2026-12-24):

- **Realtime drops rows above its messages-a-second cap**, averaged over about a
  minute, and the channel goes on saying it is live. One public row is one
  message for every open page. So every page also re-reads by itself every 30 to
  40 seconds (`livePollMs` in `lib/liveWatch.js`), and that is what guarantees a
  board is never older than that.
- **Realtime runs the read policy on `game_events` once per row per open page.**
  Whatever that policy calls has to be quick: a missing index on
  `team_members (profile_id)` made it slower with every event ever held, until
  Realtime timed out and nothing arrived (`20261225120200`).

- **A page asks only for what changed.** `board_if_new` (`20261225140000`) is
  `board_for_me` or `admin_board_for_team` with fingerprints: the page sends the
  ones it has, and gets the parts, and the tiles, that differ. A quiet re-read
  is 25 bytes instead of 200 KB. It runs with the caller's rights and only
  leaves things out, so it changes nothing about who sees what. `lib/boardDelta.js`
  puts the board together again. Something new in a board needs nothing here.

Reloads go through `lib/refreshGate.js`, on the organiser's screens as well as
the players': one for a burst of rows, and further apart while the server is slow.

## Discord relay

`game_events` rows are written first and relayed second, with `relayed_at` marking
what has been sent. A failed webhook therefore leaves a replayable backlog instead of
losing the message.

Discord takes about thirty messages a minute per channel, so a channel is posted
to at most every 2.5 seconds (`20261225120100`). The first event after a quiet
moment goes out at once. What follows is sent by `relay_sweep()`, which pg_cron
runs every ten seconds (job `hs-relay`), up to twenty lines in one message. The
sweep also puts back what Discord refused. Lines older than an hour are not sent.
Without pg_cron nothing is paced, and every event is posted as it happens.

Webhook URLs live in server-side env vars — never in source,
which is how the originals leaked.

## Group fun and hosting

Added 2026-12-25, `20261225100000` to `20261225100600`. Everything optional is
off until an organiser turns it on.

- **Announcements** are `game_events` rows of type `host_announcement`, so they
  reach open pages, the feed and Discord by the paths that were already there.
  The banner (`Announcements.jsx`) shows the newest per game, for a day at most.
  Taking one down deletes the row; Discord keeps what it was sent.
- **"I'm on this"** lives in `tile_marks` and writes **no** event: the feed is
  public, and which tile a team is working on is that team's business. Only
  `tile_marks_for_me` reads it, for the caller's own team. Pages poll it every
  30 seconds. A mark goes when the tile is done, or after a day. Bingo and
  Territory only: Region Bingo dropped it on 2026-12-29 (the database would
  still accept a mark there, but the site offers none).
- **Awards** (`game_awards`) are worked out when asked for, never stored, so a
  screenshot revoked after the end moves them. Empty until the game is over.
- **Dealing teams** (`admin_deal_signups`) evens out team sizes at random. It
  knows nothing about how strong a player is.
- **Reminders** were the first thing here to run on a schedule: pg_cron calls
  `send_due_reminders()` every five minutes. `game_reminders` records each one
  sent, so none goes out twice. Without pg_cron the migration still applies and
  `admin_set_reminders` refuses with the reason.

## The clock

pg_cron runs `event_clock()` every minute (job `hs-event-clock`,
`20261225130000`). It starts and finishes challenges whose time has come, keeps
their Wise Old Man figures moving, and finishes bingo, Territory and Region
Bingo at their end time. It holds no rules: it calls `challenge_tick` and the
`*_settle` functions, which open pages call as well and which do each thing
once. Each event has its own exception block, so one that fails is a warning in
the log and the rest go on. Without pg_cron the pages still do it.

## Notifications on a phone

`20261225140200`, `supabase/functions/push`, `web/src/lib/push.js` and
`web/public/sw.js`. Off until a player switches it on, per device. A trigger on
`game_events` puts announcements, reminders and starts in `push_outbox`; pg_net
wakes the function, which takes the messages, encrypts them per device and hands
them to the phone maker's push service. pg_cron wakes it again (job `hs-push`)
if one is left waiting. The signing key is made on first use and lives in
`push_setup`, which only the function can read. The service worker shows
notifications and caches nothing, so it is never why a page is old.

An iPhone allows this only for an app on the Home Screen, which is what
`manifest.webmanifest` is for.

## Keeping it healthy

- **Clan > Health** in the console (`Health.jsx`): the age of the nightly
  backup, asked of GitHub itself; what each event's files take up, with a way to
  clear the ones of a finished event through the Storage API (`old_files_delete`
  allows an admin those files and no others); and the errors players ran into
  (`report_error`), one line per fault.
- **A new version**: the build writes its name into the page and into
  `version.json`, and `NewVersion.jsx` offers a refresh when they differ.
- **Parts on demand**: each kind of game, the console and the guide are files
  of their own (`components/part.jsx`). A deploy removes the old files, so an
  open page that misses one reloads once.
- **Restoring a backup**: [restore.md](restore.md).

## Handing in a screenshot

The file goes to storage first, then a function registers it. Since
`20261225130100`:

- **It may be sent again.** The page keeps one file name per picture for every
  try (`web/src/lib/sendOnce.js`), and `add_evidence`, `submit_pet_jar`,
  `snakes_trade_pet`, `challenge_add_shot` and `buyin_send` answer a name they
  already have without counting it again. A new way to hand something in needs
  the same.
- **The file has to be there.** A trigger on the five tables refuses a row whose
  file is not in storage. A test that registers a screenshot has to put a row in
  `storage.objects` first (`smoke_file` in the smoke tests).
- **The same file twice is marked** on the organiser's evidence screen
  (`admin_same_pictures`), by the MD5 storage keeps. It is not refused: one
  picture can show two drops.

## Dropped from the spreadsheet version

- **The trivia gate.** Tiles no longer have a question or an answer to fuzzy-match,
  so the Levenshtein matcher and the `answer_variants` column are gone. Claiming a
  tile is now the whole unlock step.
- **The BFS flood-fill.** It existed to *discover* ships from a dumb TRUE/FALSE grid.
  The web UI already knows which cells belong to which ship, so `place_fleet` only
  has to validate.
- **The HIT/MISS polling loop**, and the **`PropertiesService` snapshot diff**.

## Open questions

- Do claimed-but-unfired tiles survive a game reset?
- ~~Should there be an admin override to end or roll back a game mid-flight?~~
  Yes — `admin_reset_game` (0013). Rolls back to `placement`, keeping the tiles
  and roster and optionally the fleets. Status is reset *before* the ships are
  deleted, because the freeze triggers reject ship writes outside `placement`.
- ~~Per-player scoring: derive purely from `tile_claims`, or keep manual adjustments?~~
  Fixed in 0020: team score is the count of hits, with no manual adjustments.
