# FC Strategy Board

A drag-and-drop tactics board for our Sunday league side. Built for a phone at
the side of the pitch: open it, drag the dots, talk. No build step, no
dependencies, no account.

Open `index.html` — that's the whole app.

## What it does

- **Real pitch.** Drawn to proper proportions (105 x 68 m) with penalty areas,
  goal areas, penalty spots and arcs, centre circle, corner arcs and goals.
  It flips between portrait and landscape automatically, or you can pin it.
- **Our squad.** Light blue dots carrying each player's shirt number, with the
  name from the jersey underneath. The roster lives in `js/players.js`.
- **Who's available.** The mark on the right of each squad card cycles
  ✓ fit → ✚ injured → ✕ not playing. Anyone unavailable is skipped when the
  side lines up, and comes off the pitch when you rule them out. They stay
  visible in the list rather than disappearing — seeing the hole in a position
  is half the point. It travels in the share link, so a lineup nobody can field
  never reaches anyone. Anyone unavailable who is still on the pitch — from a
  lineup drawn up before they were ruled out — is drawn faded, with a dashed
  red edge and a red cross, so the board says it too.
- **Opponents.** Red dots — add them one at a time, or drop in a full mirrored
  team in the selected shape.
- **Line up.** Pick a size and a shape and the pitch follows immediately — no
  button to press. It opens on 8v8 / 4-1-2; 9v9 and 7v7 are the other sizes.
  Changing the shape leaves a hand-placed red team alone, but changing the size
  re-forms both, since the number of players changes. *Line up* is still there
  for a manual re-apply, along with *Add on map* and *Remove all* in the squad
  sheet, for our side and for the opponents.
- **Drawings.** Solid arrow for a run, dashed arrow for a pass, freehand for
  everything else, in four colours. Erase taps a line away; undo steps back.
- **The ball.** One tap to put it on. Drop it next to someone and they take it
  — a gold ring marks who has it, and it travels with them when you drag them.
  **Double tap the player holding it** and they play the ball to the nearest
  team-mate with a clear lane: an opponent standing within about three metres
  of the line blocks it, so the ball goes to whoever is actually free, and the
  ball travels to them, and the pass is drawn as a dashed arrow. Double tap
  anyone else and they take the ball instead. If every lane is shut, it says so
  and nothing moves.
- **Live pass options.** Drag the player holding the ball and every lane out of
  him is drawn as you move:
  - **clear** — dashed in the current colour, fading with the real distance, so
    a lane brightens as you carry the ball towards someone and dies away as the
    gap opens. The nearest one is at full strength and carries the head; that
    is the one a double tap plays.
  - **shut by one of our own** — the same dashed line in black. A team-mate in
    the way blocks a pass just as well as an opponent, and seeing which of your
    own players is in the road is usually the point.
  - **covered by an opponent** — not drawn at all.

  The lines are only a preview: they vanish on release and are never saved.
- **Saves itself.** Every move is written to the device straight away, so
  closing the tab or locking the phone loses nothing.
- **Saved plays.** Name a set-up ("Corner — near post") and load it back later.
- **Works offline.** It installs as a home-screen app and caches itself, which
  matters on a pitch with one bar of signal.

## Getting a board onto someone else's phone

There are two mechanisms, and they cover different needs:

**Auto-save (on by default)** uses `localStorage`. It is per browser, per
device. Your phone remembers your board; it does not travel.

**Copy share link** packs the entire board — every dot, every arrow, every
setting — into the URL itself. Send that link over WhatsApp and whoever opens
it sees exactly your board, on any device, with no server and no sign-in. It is
a snapshot, not a live link: if you move a dot afterwards, they still see the
version you sent, and you send a fresh one.

The link is short because `js/share.js` earns it. Anything derivable is left
out — token ids are regenerated on open, and shirt names are looked up from the
squad by number — and what remains is written as fixed-width base64url fields
that need no separators. A full board with both teams, the ball and two arrows
comes to about 190 characters, against roughly 1900 for the base64'd JSON it
replaced. Links handed out in the old format still open.

**Short links and live boards** need a server to remember something, so there
is now one: a single function, `api/board.js`, with one JSON blob per board.

*Copy share link* publishes the board under a seven-character code and copies
`…/s/k7m2p9q`. The board is stored, so the link stays short however complicated
the pitch gets. It is still a snapshot — it shows the board as it was when you
sent it.

*Live board* asks for a name and publishes under it: `…/s/sunday-xi`. Everyone
who opens that link sees the pitch change as you drag, and can drag too. Typing
a name that already exists **joins** that board rather than overwriting it, so
two phones can meet on the same name.

Which of the two you get is readable straight from the link: a seven-character
code is a snapshot, a name is live. Nothing else distinguishes them, and there
is no extra state in the app to get out of step.

Under the hood each board is a private blob, and its ETag is handed to the
client as a `rev`. That one value does two jobs: a poll that sends the rev it
last saw gets a bodiless `304` while nothing has changed, and a save that sends
the rev it was based on is refused if someone else got there first. Blobs are
private deliberately — public ones are served from the CDN and their cache
cannot be set below a minute, which is useless for a board you are watching.

Two people editing at once cannot be merged sensibly, so the rule is plain: a
*pull* only replaces your board when you have no unsaved changes of your own,
and a *push* that hits a conflict wins and tells you it did. Nobody loses a drag
they were in the middle of.

**None of this is required.** Every call is optional and every failure is
survivable: with the function unreachable — no signal, or a copy of the app
hosted somewhere without it — sharing falls back to the original
self-contained `#s=…` link that carries the whole board in the URL, and the
board itself keeps working offline exactly as before.

**Anyone with a link can read and write that board.** There are no accounts. A
seven-character code is unguessable enough for a team's tactics; a named board
is guessable on purpose, because that is what makes the name shareable. Don't
put anything in it you'd mind a stranger seeing.

## Updates and the offline cache

The service worker is **network first**: it always tries the server, and only
falls back to its cache when there's no signal. That's deliberate. The first
version cached first and only fell back to the network, which meant a deploy
never reached anyone who already had the app open — you had to hard-refresh to
see new code.

So a normal reload picks up a deploy. The one exception is the reload that
carries this change itself: a browser still running the old cache-first worker
serves the old page once while the new worker installs, and the reload after
that is current. From then on it's a single reload, every time.

If you ever need to be certain, DevTools → Application → Service Workers →
Unregister, or Empty Cache and Hard Reload.

## Hosting it

Any static host works — it's plain files, and the app runs fine with nothing
behind it. GitHub Pages: push this branch and point Pages at it. On the phone,
use *Add to Home Screen* so it opens full-screen and works without signal.

Short links and live boards need the function, which means Vercel:

1. **Import the repo** at vercel.com → Add New → Project → `t6nut/fc-strategy`.
   There is no build step; the defaults are right.
2. **Add Blob storage**: project → Storage → Create → Blob. Connecting it sets
   `BLOB_READ_WRITE_TOKEN` on the project, which is all `api/board.js` needs.
3. **Redeploy** once the token exists.

That's it — `/s/<id>` and `/api/board` come from `vercel.json` and `api/`.

To keep using the GitHub Pages copy *and* get short links, put the deployment's
URL in the `fcstrat-api` meta tag in `index.html`; empty means "same origin",
which is what the Vercel copy wants. The function sends permissive CORS headers,
so both copies can share one set of boards.

Locally:

```sh
python3 -m http.server 8777    # then open http://localhost:8777
```

Open it over `http://`, not `file://` — the app uses ES modules and a service
worker, and both need a real origin.

## Editing the squad

`js/players.js` is one array. Add, remove or renumber a player and the roster
sheet, the shirt labels and the auto line-up all follow:

```js
{ nr: 9, name: 'Kaspar Kaal', shirt: 'Kapa', pos: ['ST'] },
```

`pos` drives the auto line-up. Recognised codes: `GK`, `LB`, `RB`, `CB`, `LCB`,
`RCB`, `LWB`, `RWB`, `CDM`, `CM`, `CAM`, `LM`, `RM`, `LW`, `RW`, `ST`, `LS`,
`RS`, `CF`. Put the position someone actually plays first — it decides where
they land when you tap them onto the pitch from the squad list.

The order of the array is the depth chart: where two players suit a slot
equally well, whoever is listed first gets it, which is how the first-choice
keeper is chosen. An optional `status: 'injured'` or `status: 'out'` marks a
long-term absence — but it only seeds a board nobody has touched yet. Week to
week, use the marks in the squad sheet instead; those live on the board, so
they survive a reload, undo like anything else, and travel in a share link
without a code change.

Formations live in `js/formations.js`, as slot lists in normalised pitch
coordinates (`x` from our goal line to theirs, `y` across the pitch). The file
still holds 11v11 and 5v5 shapes; `SIZES` at the top of `js/app.js` decides
which sizes the picker offers, so putting them back is a one-line change.

## Layout

| File | What's in it |
| --- | --- |
| `index.html` | Markup and controls |
| `css/app.css` | All styling |
| `js/app.js` | State, rendering, dragging, drawing, wiring |
| `js/pitch.js` | Pitch geometry and the coordinate mapping |
| `js/players.js` | The squad |
| `js/formations.js` | Shapes, and the best-fit line-up |
| `js/store.js` | Auto-save and saved plays |
| `js/share.js` | Packing a board into a link, and back out |
| `js/remote.js` | Talking to the board API |
| `api/board.js` | Stored boards: short codes, names, live sync |
| `vercel.json` | The `/s/<id>` redirect and cache headers |
| `sw.js` | Offline cache |

Positions are stored normalised to the pitch (0–1 along its length and width),
never in pixels, so a board looks the same on a phone, a tablet and a laptop,
and survives flipping between portrait and landscape.
