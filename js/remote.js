/**
 * Talks to /api/board - short links, named boards, and live sync.
 *
 * The board stays a static, offline-first app: every call here is optional and
 * every failure is survivable. When there is no API (opened from a file, or
 * from a host that only serves the static copy) `remoteReady` is false and the
 * app falls back to the self-contained `#s=` links it has always made.
 */

const meta = document.querySelector('meta[name="fcstrat-api"]')?.content?.trim();

// Same origin is the normal case: the app and the function ship together. A
// meta tag points a separately hosted copy (GitHub Pages) at the deployment.
const API_BASE = meta && meta !== '{{API}}'
  ? meta.replace(/\/+$/, '')
  : (location.protocol.startsWith('http') && !location.hostname.endsWith('github.io') ? '' : null);

export const remoteReady = API_BASE !== null;

/** Where share links point - the origin that can actually serve /s/<id>. */
export const linkOrigin = () => (API_BASE ? new URL(API_BASE).origin : location.origin);

/**
 * The short, pretty form. `/s/<id>` is a redirect to `?b=<id>`: index.html
 * links its assets relatively, so a board served at a deeper path would look
 * for css/ and js/ inside /s/ and come up empty. The redirect keeps the link
 * tidy while the app always runs at the root it was built for - which is also
 * what lets the GitHub Pages copy work from a subdirectory.
 */
export const boardUrl = (id) => `${linkOrigin()}/s/${id}`;

/** The working form, for the address bar once a board is open. */
export const boardPath = (id) => `${location.pathname.replace(/\/s\/[^/]*$/, '/')}?b=${id}`;

// Codes are minted by the server; anything else was named by a person, and a
// named board is the one that syncs.
const CODE_RE = /^[23456789abcdefghjkmnpqrstuvwxyz]{7}$/;
export const isLiveId = (id) => !!id && !CODE_RE.test(id);

/** Reads the board id we were opened with, from ?b=<id> or a /s/<id> path. */
export function idFromLocation() {
  const q = new URLSearchParams(location.search).get('b');
  if (q && /^[A-Za-z0-9-]{3,40}$/.test(q)) return q.toLowerCase();
  const m = /\/s\/([A-Za-z0-9-]{3,40})\/?$/.exec(location.pathname);
  return m ? m[1].toLowerCase() : null;
}

const timeout = (ms) => {
  const c = new AbortController();
  setTimeout(() => c.abort(), ms);
  return c.signal;
};

/**
 * Stores a board. `name` starts or joins a named board, `id` updates a known
 * one, neither mints a fresh code. Passing the `rev` a board was last seen at
 * turns the write into a conditional one.
 */
export async function publish(state, { id, name, rev } = {}) {
  if (!remoteReady) throw new Error('offline');
  const res = await fetch(`${API_BASE}/api/board`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ state, id, name, rev }),
    signal: timeout(10000),
  });
  if (res.status === 409) return { ...(await res.json()), conflict: true };
  if (!res.ok) throw new Error(`publish failed (${res.status})`);
  return res.json();
}

async function fetchBoard(qs) {
  const res = await fetch(`${API_BASE}/api/board?${qs}`, {
    headers: { accept: 'application/json' },
    signal: timeout(10000),
  });
  if (res.status === 304) return { unchanged: true };
  if (res.status === 404) return { missing: true };
  if (!res.ok) throw new Error(`pull failed (${res.status})`);
  return res.json();
}

/** Fetches a board; `rev` makes it a cheap "anything new?" poll. */
export function pull(id, rev) {
  if (!remoteReady) throw new Error('offline');
  return fetchBoard(new URLSearchParams({ id, ...(rev ? { rev } : {}) }));
}

/**
 * Looks a board up by the name someone typed. The server decides how a name
 * becomes an id, so the answer also tells us what the board is actually called.
 */
export function pullNamed(name) {
  if (!remoteReady) throw new Error('offline');
  return fetchBoard(new URLSearchParams({ name }));
}
