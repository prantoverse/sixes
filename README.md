# SIXES 🏏💥

> © 2026–2027 Mutakabbirul Islam (Pranto). All rights reserved. The code, art and audio are proprietary: please don't copy, reuse or re-host them. See [LICENSE](LICENSE).

6-a-side 3D stick cricket in the browser. A patiHash prototype.

**Play:** https://prantoverse.github.io/sixes/

- **Quick Smash** – bat 6 overs, post to the global leaderboard
- **vs Bot** – toss, bat/bowl, chase a target
- **Custom Room** – 1v1 online with a 4-letter room code (Supabase Realtime)
- **My Squad** – 10-player pool (2 BAT, 2 WK, 2 AR, 2 FAST, 2 SPIN), pick 6 (1 keeper + 2 bowlers min). FIFA-style cards; stats grow as you play.

Rules: powerplay overs 1–2 (max 2 fielders outside the ring), bowlers max 2 overs, batters retire at 31, 5 wickets all out.
Extras: stop the speed meter in the red = overstep **no ball** (+1, free hit next ball); past the off-side tramline or drifting down the leg side = **wide** (+1, re-bowl).

## Controls
| | Touch | Keyboard |
|---|---|---|
| Bat | drag toward where you want it, let go to swing (long drag = loft, tap = block) | ↑/W = lofted (↑+←/→ = over cover/midwicket), ←/→/↓ = along the ground, Space = block |
| Bowl | pick delivery + swing, drag the target, let go, tap to stop the meter | ←→↑↓ / WASD aim, 1–4 delivery, Q/E in/out-swing, Space start/stop meter |

## Stack
Plain ES modules + three.js from CDN, no build step. `js/sim.js` (physics + AI), `js/render.js` (three.js), `js/data.js` (squads/progression), `js/net.js` (rooms), `js/main.js` (game flow).

## Setup
1. `config.js` holds the Supabase URL + publishable key (safe in the browser; RLS protects the table).
2. Run `supabase.sql` once in the Supabase SQL editor.
3. Serve the folder statically (GitHub Pages works).

All players are fictional.

## Pause, timeouts & halls
- **❓ How to play**: a 6-page guide (touch or keyboard). Opens on the first visit, and from the menu or the pause screen.
- **⏸ / Esc / P** pauses Quick Smash and vs Bot (the game greys out and fully stops). Switching tabs pauses too.
- **Rooms:** ⏱ opens the match menu. Each side gets **one 60-second timeout per match** (not per innings). Both players freeze; only the caller can end it early.
- The next ball waits until every banner and celebration has finished, so nobody bowls through a banner.
- Celebrations: fifty / hundred (bat raised), 3-fer and 5-for (fist pump), hat-trick (team), and reverse praise for a bowler who goes for 50+ (**RUN ATM 🏧**).
- Quick Smash has a **1-over powerplay**; matches keep 2.
- **Hall of Fame / Shame:** career badges (bronze/silver/gold) on this device, plus global boards. Run `supabase_v2.sql` once to enable the global hall, keep only the top 10 scores, and block rude names in the database.

## Conditions, night mode & finale
- **Pitches play differently and change over the match** (wear goes 0 → 1 from the first to the last ball): Green Top seams and bounces early, then the grass wears off; Dusty Turner turns more every over until it rips square; Uneven Bounce has shooters and kickers that get more frequent; Flat Track stays good. At night, dew builds late and makes chasing easier. A perfect hit is still always a six.
- The bot reads the pitch: it picks spinners on a turner and pacers on a green top or under cloud, chooses to bat or bowl at the toss from the pitch report, and bats more carefully on a nasty pitch.
- Feedback: dust, grass or water puffs at the bounce, footmarks that build up with wear, flags that stream in the wind, commentary when the pitch does something, and a "PITCH UPDATE" at the innings break.
- Every match rolls a **pitch** (Flat Track 🛣️, Green Top 🌱, Dusty Turner 🌵, Uneven Bounce 🧱) and **weather** (Sunny, Overcast, Windy, Drizzle, Dew at night). They change swing, turn, bounce, timing windows, catching and wind drift. The pitch report shows on the toss screen; rooms use the host's roll.
- **Match settings** after picking your squad: choose pitch, weather and time of day (🎲 random for any). Rooms use the host's.
- **Time** setting on the menu: Auto (night after 6 pm on your clock), Day, Night, Mix. Night = floodlights on, dark sky.
- Giant screen behind the far end shows the score, sixes, wickets and milestones.
- End of match: the lights dim and fireworks spell the winner's name (Quick Smash: your score).

## Player stats (owner only)
- The game sends anonymous events to Supabase (`js/track.js`): visit, match start/end, quit, time played, guide, rooms, settings. Each device gets a random ID. When a session starts, Supabase looks up the city from the request's IP (ipinfo, cached 7 days by a salted one-way fingerprint) and throws the IP away; it is never stored. Country falls back to the time zone. A nickname is attached only if the player typed one. Players see a one-line note on the menu linking to `privacy.html`. Browsers with Do Not Track / Global Privacy Control are skipped.
- Players can only write events. The numbers are read through `sixes_stats`, `sixes_stats_more` and `sixes_feed`, which need the owner's stats key.
- Dashboard: `/stats.html` (not linked from the game, not indexed).

## Anti-cheat
- **Match tickets:** every match asks the server for a ticket (`sixes_match_begin`). At the end the game sends a ball-by-ball log (`sixes_match_end`): what the player did each ball (shot quality, timing error), the runs, extras and wickets. The server checks it: realistic time between balls and for the whole match, totals that add up, timing that fits each shot (a perfect must be a six, a miss can't score), no more balls or wickets than allowed.
- **Verdicts:** `ok`, `flagged` (suspicious: inhumanly exact timing over many perfects, player stats that jumped or are out of range) or `rejected` (impossible).
- **Leaderboard:** players can't write to `sixes_scores` any more. `sixes_post_score` only accepts a verified Quick Smash match, once, within 30 minutes, and writes the numbers from the server's own copy of the match.
- **Hall of Fame / Shame** totals are counted on the server from verified matches; the game can only set the display name.
- **Rooms:** locked to the first two players (anyone else who joins the code is ignored). Each ball carries a random seed; the bowler's side replays the batter's shot with the same seed and fielders and uses its own result if theirs doesn't match. Impossible shot speeds become dot balls; tampered deliveries are clamped; robotic timing is flagged.
- **Analytics spam:** per-connection limits (900 events and 15 new devices an hour).
- **Stats key:** long random key; 8 wrong tries from one connection locks it out for 15 minutes.

## Deploying
Run `python3 tools/bump.py` before each commit. It stamps file links with a version so players get the new files instead of cached old ones.

## Stands & stump mic
- Eight named stands (Fuchka Corner, DJ Bhai Stand, Big Screen End, Pagla Supporter Stand, Cha-Shingara Stand, Load Shedding End, Rickshaw Garage, Biye Bari Pavilion). Sixes name the stand they land in, and a fan from that stand reacts.
- Stump mic: fielding-side chatter in Bangla as a broadcast caption with a radio murmur. Real voice clips can be dropped into `audio/stump/` (see its README).
- Sledging: **Z** (or the 🗣️ button) throws a line at the other side; the bot replies. In rooms only fixed lines are sent (no typed text), and the opponent sees it over your player.

## Bot scouting (vs Bot only)
`js/scout.js` quietly learns from past balls only (never the current input), stored on the player's device, older matches fading out:
- **Bowling:** leans towards the deliveries that trouble this player, takes pace off for early swingers and hurries late ones, the odd bouncer-then-yorker. Capped: at most ~half the balls are "thought about", and it still avoids repeating itself.
- **Field:** blends the player's usual scoring zones into the deep-field choice (guarded more often, never always).
- **Batting:** reads a bowler's favourite delivery a little better (small timing bonus).
Quick Smash is not scouted (fair leaderboard); rooms are human vs human. No banners or hints by design.
