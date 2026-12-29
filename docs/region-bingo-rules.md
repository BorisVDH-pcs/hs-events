# Region Bingo — rules sheet

Agreed with Boris, 2026-11-16, from an idea raised in the clan Discord. A
game mode on High Society Events, next to Battleships, Bingo, Snakes &
Ladders, Territory and Challenge. **Status: built** (section 7); first live
game still to come.

**In one line:** every OSRS region holds its own pool of tasks. Score enough
points in a region and you unlock another one of your choice. Most points wins.

How it differs from the modes we already have:

- **Bingo** has one card with every tile open from the start, one point each.
  Here tiles are worth different points, and most of the map starts locked.
- **Territory** has teams fighting over places and stealing them from each
  other. Here no team can touch another team's progress, or see which regions
  it has opened.

Decisions made by Boris are marked **(decided)**. Everything else is a default
picked so the game can be played. Each one is easy to change.

---

## 1. The map

- **The real OSRS world map**, as Territory uses. **(decided)**
- **All 11 Leagues regions are in play, each one outlined on the map.**
  **(decided)** Misthalin, Asgarnia, Kandarin, Fremennik Provinces,
  Wilderness, Morytania, Kharidian Desert, Karamja, Tirannwn, Kourend & Kebos
  and Varlamore.
- For each team, a region is **locked**, **open** or **complete**.
- A locked region shows only its name and outline: no tiles, no tile count, no
  points.
- Territory's places, links and homes are not used.

## 2. Setting up a game (organiser)

- **Teams**: any number, as in bingo. Every team needs a captain, because the
  captain picks the first region.
- **Build the roster from the sign-ups**, as in every other mode.
- **Tiles**: every region gets its own pool of tiles. Pools can be different
  sizes: the Wilderness might hold 6, a bigger region more. **(decided)**
  - Tiles use the platform's five completion rules (`points`, `value`,
    `one_set`, `each_set`, `points_per_set`).
- **Points per tile**: the organiser sets them. Harder tiles are worth more.
  **(decided)**
- **The unlock threshold, x%**: the organiser sets it for each game.
  **(decided)**
- **Timer**: an end time, as in bingo.
- **Up to 100 tiles per region.** The organiser builds the board on the map:
  press a region, it zooms in like it does for a team, and its tiles lie over
  it as cards with an **Add a task** card at the end. Add as many as you like,
  up to 100 in a region. A region needs at least one tile before the game can
  start. There is no random deal for this mode, and a saved board only loads
  into another Region Bingo game.

## 3. Playing

### The first region

1. When the game starts, every region is locked for every team.
2. **The team's captain picks its first region, after the game has started.**
   **(decided)** Until then the team can't do anything.
3. If a captain isn't around, the organiser can pick for the team with *act as
   team*.

### A region open to everyone

The organiser can name one region that every team has open from the moment the
game starts (Set up → Points), such as Karamja. **(decided,
2026-12-29)**

- It comes next to the first region: the captain still picks one.
- Its points count for the score, but reaching the line there earns no pick.
  It has no line, so it is never "complete".
- It is no secret, so the feed and Discord name it once, when the game starts.
  Its tiles stay hidden until then, like all others.
- It is fixed once the game has started.

### Tiles

4. A team can work any tile in any region it has open, in any order, as many at
   once as it likes. There is no claim step: the first screenshot opens a tile,
   as in bingo.
5. **Tiles in a region a team hasn't opened are hidden from that team.**
   **(decided)**
6. Every team plays the same tiles with its own progress. No team can take,
   lock or block a tile for another.
7. A tile scores its points when it is completed. Part-done tiles score
   nothing.
8. **Pressing a region the team has opened zooms the map into it**: the rest
   of the world goes dark, the region takes its own colour and its tiles lie
   over it as cards. "World map" (or Esc) zooms back out. A region the team
   hasn't opened stays on the world map, with the pick button beside it.

### Drops from Dink

If an organiser has switched on Drops from Dink for the game, players who run
Dink can have drops handed in for them: a drop one open tile wants counts at
once, with Dink's screenshot; a drop two tiles want waits an hour for anyone
on the team to choose. Uploading on the site works as always.

A tile can name the monsters its drop must come from; a drop from any other
monster then doesn't count for it.

On a tile with a set per boss, a drop that is in several sets counts for the
set named after the boss it came from, and for no other: a Chromium ingot
from Duke Sucellus counts for Duke's set only.

### XP and EHB tiles

A tile can ask for XP in a skill, or for EHB, gained by the whole team together.
**(decided, 2026-12-29)** The organiser turns it on under Set up → XP & GP tiles, and
the site then counts it and completes the tile by itself.

- **Counting starts when the team opens the region.** Every account of everyone
  on the team is read through Wise Old Man at that moment, and what they gain
  after it counts. A skill the hiscores do not rank starts at 0.
- Two tiles on the same skill share one count: the bigger one finishes both.
- Players are read again about every two hours, when anyone on the team presses
  **Update team**, and once in the last twenty minutes. A press reads the whole
  team: a teammate's account at most once in fifteen minutes, one's own once in
  five. Thirty accounts take two to three minutes.
- **The hiscores only change when a player logs out**, so a session already
  running when the region opened counts whole, and the last one counts only if
  its player logs out before the end.
- Where the XP came from cannot be seen. A tile that says how to earn it trusts
  its players.
- No screenshots are asked for. Only a player whose own account cannot be read is
  offered to hand them in.

### The Wise Old Man competition

**(decided, 2026-12-29)** Every region bingo has a public team competition on Wise Old Man,
so that players can follow boss kills and XP themselves. It is there to look at: no tile
uses it. The link is under the standings; the organiser's page is Set up → Wise Old Man.

- The site makes it within a minute or so of the start, with every account of
  everybody on a team, and it counts from then. It needs the game to have an end time.
- The organiser picks the tabs (bosses, skills, EHB; 40 at most, total XP and EHB
  unless changed). Players can look up any other there with "Preview another metric".
- Teams, team names, tabs and the end time are compared every minute and sent when
  they changed. Ending the game early ends it too.
- **XP and EHB per team** are tabs in the standings, next to the points, for everyone. They come
  from this competition, read every ten minutes, and score nothing. Only total XP and EHB: a
  boss or a single skill would give away what the tasks are.
- A name that Wise Old Man refuses, such as a player who opted out there, is left out and
  shown to the organiser.
- A reset, deleting the game or switching it off deletes the competition.
- When a create gets no answer, the site does not try again by itself: there may be
  a competition already, and its code cannot be had again.
- It shows how much the other teams gain, and so roughly where they play. The site
  itself still keeps opened regions secret.

### GP tiles

A tile with the rule "Total value in millions" adds up what drops were worth. A region can have
several, each with a higher target. **(decided, 2026-12-29)** Under Set up → XP &
GP tiles the organiser can give the GP tiles of one region **one shared total**:

- A drop handed in on any of them counts for all. Each tile is completed when the
  total reaches its target, so the biggest one finishes the smaller ones.
- The page always hands in on the open tile with the highest target, whichever
  tile the player has in front of them.
- **Dink can add drops by itself**, from a smallest value the organiser sets (10M
  unless changed). Dink gives a price per item; a stack counts as a whole, and
  items under the minimum are left out. Only a team that has the region open gets
  it. The drop may come from **anywhere in the game**: Dink does not say where.
- A drop that also is what another tile asks for counts for both.
- One screenshot counts for 1000M at most.
- A drop handed in by hand that Dink sent as well counts twice. The organiser
  takes one back under Evidence; tiles the total no longer reaches open again.
- Once the game runs, a shared total cannot be switched off. Dink can.
- Tiles in a region where this is off each keep their own total, by hand.

### Unlocking a region

8. A region is **complete** for a team when that team has at least **x% of the
   region's total points**. Uneven numbers round up: 50% of 15 points is 8.
   **(decided)**
9. **Each completed region earns one pick.** **(decided)** A team can keep a
   pick and spend it later.
10. **Anyone on the team** can spend a pick, on **any region they choose**. It
    doesn't have to be next door: there are no bridges or links. **(decided)**
11. **Picking always asks for confirmation first**, naming the region, so a
    region can't be picked by accident. **(decided)**
12. **An opened region stays open.** Its unfinished tiles keep counting.
    **(decided)**
13. Once all 11 regions are open, a completed region earns nothing more.

### Revoked screenshots

14. Revoking a screenshot undoes the tile and its points, as in every mode.
15. If that drops a region below x%, the region is no longer complete. **The
    region it opened stays open.** **(decided)**
16. A region earns its pick only once per game. If a revoke drops it below x%
    before the pick is spent, the pick is taken back until the region gets
    there again.

## 4. Scoring and winning

- **Score = the points of every completed tile, across all regions.**
  **(decided)**
- **No bonus for completing a region, for now.** **(decided)** This may be
  added later.
- **The game ends when the end time passes**, or when the organiser ends it.
  Finishing every tile doesn't end it early.
- **The highest score wins.** A tie goes to the team that reached its score
  first. If nobody scored, nobody wins.

## 5. The feed

**Which regions a team has opened is secret from the other teams until the game
is over** **(decided, 2026-12-26)**: on the map, in the standings and in the
feed. Its points and picks stay public. Organisers see every team's regions on
the console. Tile names are never in a public line.

| Your own team reads | Everyone else |
|---|---|
| Lumby Lads starts in Misthalin. | Lumby Lads picked a first region. |
| Lumby Lads completed a tile in Misthalin (+5) — 10 points. | Lumby Lads completed a tile (+5) — 10 points. |
| Lumby Lads reached 50% of Misthalin and can pick a new region. | Lumby Lads reached 50% of a region and can pick a new one. |
| Lumby Lads opened Karamja. | Lumby Lads opened a new region. |

"Time's up! Lumby Lads wins with 42 points." reads the same everywhere.

**Discord's shared channel gets no tiles, but does name regions**
**(decided, 2026-12-29)**. During play it only says "Lumby Lads starts in
Misthalin.", "Lumby Lads reached 50% of Misthalin and can pick a new region."
and "Lumby Lads opened Karamja." Completed tiles are not sent. The start, a
reset, the winner, announcements and reminders are.

## 6. For later

- A bonus for completing a region.
- After playing it once: is the organiser's x% about right, and are 11 regions
  too many for the clan's team sizes?

## 7. How it is built

Following "Adding another mode" in [multi-game-plan.md](multi-game-plan.md):

- **Mode**: `game_mode` `regions`, with the feed events `region_opened` and
  `region_completed`
  (`supabase/migrations/20261116120000_regions_enums.sql`).
- **Everything else in one migration**,
  `supabase/migrations/20261116120100_regions_mode.sql`:
  - **The map**: its own picture and 11 region outlines in
    `web/public/regions/`, built by `tools/region_map.py`. The outlines follow
    the Leagues region the OSRS Wiki gives each place, islands included.
    Territory keeps its own, as its places are game rules. Islands the wiki
    gives no region (the Sailing ones), or two (Lithkren), have no outline.
  - **A tile's region is its square**: region *k* (in map order) owns squares
    100(k−1)+1 to 100k, ten to a row, so a region game's rows run to 110.
    **Its points** are `tiles.worth`, the threshold is
    `games.region_threshold`. The board builder sets both.
    (The first cut gave each region 9 squares;
    `supabase/migrations/20261116150000_regions_room_to_grow.sql` moved to
    blocks of 100, moved the tiles already placed, and marks saved boards as
    region boards or cards.)
  - **Opened regions** are a log, `region_unlocks`: who opened what, when, and
    which complete region paid for it. Picks are never stored; they are the
    complete regions that have not paid for one yet, so a revoked screenshot
    takes an unspent pick back by itself.
  - **The region open to everyone** is `games.region_passive`
    (`20261229210000_regions_passive.sql`). `start_game` writes a
    `region_unlocks` row marked `passive` for every team; `regions_totals`
    gives it no `need`, which is what keeps it from earning a pick.
  - **The rules live in the database**: `regions_pick` checks the captain
    (first pick) and that the team has a pick. `add_evidence` refuses a tile in
    a region the team hasn't opened. `tiles_for_team` hides those tiles, and
    the public feed never names one.
  - **Other teams' regions** stay out of what the server sends
    (`20261226230000_regions_keep_choices_secret.sql`): `regions_standings_for`
    empties their lists, and a trigger moves the secret half of a feed row to
    `region_event_details`, which the board joins back for the team itself.
  - **From Bingo**: own progress with no claim step, the timer and
    `regions_settle`, and how the winner is chosen (most points, the earliest
    to reach them on a tie).
- **Front end**: `web/src/lib/regions.js` (rules, wording; `npm run
  test:regions`) and `web/src/components/regions/`. The organiser's board is
  `RegionBuilderMap.jsx` inside the usual `BoardBuilder` (try it on
  `/preview-admin.html`, game "Region Bingo — Leagues", Set up → Board). Try it without a database
  on `npm run preview:evidence` at `/preview-regions.html`.
- **XP and EHB tiles**: `supabase/migrations/20261229220000_region_xp_tiles.sql`
  says how they are read and counted; `web/src/lib/xpTiles.js`,
  `XpCounter.jsx` (players) and `RegionCounters.jsx` (organiser) show them. A
  team's start hangs on its row in `region_unlocks`, so a region opened any
  other way must still write one. Tests: `scripts/xp-tiles-smoke-test.sql` and
  `runelite-plugin/server/test/xptiles.test.mjs`.
- **Crown**: a region whose tasks are all done gets a crown on the map, and the
  whole team sees it land once. Only the look: it is worth no points. The
  practice game plays it too, with **Finish a whole region**.
- **Practice game**: Events → **Practise a game** opens the players' screen on
  a made-up game, at a random point, for admins and Region
  Bingo moderators only. It has the tiles, points and threshold of the newest
  Region Bingo that is not over, read each time it is opened, and made-up ones
  when no board is complete. Never copy those tiles into this public
  repository: unopened regions are secret. It lives in the page (`web/src/lib/regionsPractice.js`): nothing
  is sent, saved or announced. `web/src/lib/practice.js` says what stops it. A
  change to the rules above has to be made there too.
- **Celebrations** (`lib/regionMoments.js`, `RegionMoments.jsx`,
  `moments.css`): each board is compared with the one before it. What a player
  did themselves takes the stage (a region opening on the map, a task's
  medal); a teammate's is a slip at the top. A region earned is shown large to
  the whole team, except to a player with a task open. No name is shown.
- **The replay** (`lib/regionReplay.js`, `RegionReplay.jsx`): once the game is
  over, `regions_replay` (`20261227000000_regions_replay.sql`) hands over every
  region opened and task completed. It plays once per browser, and the banner
  and awards wait for it, as they name the winner.
- **Tests**: `scripts/regions-smoke-test.sql`. Migrations reach the live
  database when they are merged to `main`, so run them on a spare Supabase
  project first.
