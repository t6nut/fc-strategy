import { get, put, BlobNotFoundError } from '@vercel/blob';

/**
 * Shared board storage: short codes, named boards, and live sync.
 *
 *   GET  /api/board?id=<id>[&rev=<rev>]   -> 200 {id, rev, updatedAt, state} | 304 | 404
 *   GET  /api/board?name=<name>           -> the same, looked up by name
 *   POST /api/board  {state, id?, name?, rev?}  -> 200 {id, rev, updatedAt}
 *
 * Boards live in Vercel Blob as `boards/<id>.json`. The blob's ETag is handed
 * out as `rev`, which buys two things for free: a poll that sends the last rev
 * gets a bodiless 304 while nothing has changed, and a write that sends the rev
 * it was based on is rejected when someone else got there first.
 *
 * Blobs are private on purpose. Public blobs are served from the CDN and their
 * cache cannot be set below a minute, so a live board would hand out stale
 * positions; private blobs can be read straight from origin storage instead.
 */

const MAX_BYTES = 192 * 1024;

// No 0/O/1/l/i - these codes get read aloud and typed in by hand.
const CODE_ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz';
const CODE_LEN = 7;
const CODE_RE = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LEN}}$`);

// Named boards are chosen by people, so they are looser - but they still have
// to be a plausible path segment, and must not shadow a route of our own.
const NAME_RE = /^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/;
const RESERVED = new Set([
  'api', 's', 'index', 'sw', 'assets', 'js', 'css', 'icon', 'manifest',
  'board', 'boards', 'new', 'null', 'undefined', 'favicon',
]);

const pathFor = (id) => `boards/${id}.json`;

function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LEN));
  return [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

/** Turns whatever someone typed into a usable board name, or null. */
export function slugify(raw) {
  const slug = String(raw ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '') // Öösalu -> Oosalu
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  if (!NAME_RE.test(slug) || RESERVED.has(slug)) return null;
  return slug;
}

const validId = (id) => CODE_RE.test(id) || (NAME_RE.test(id) && !RESERVED.has(id));

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (body === undefined) return res.end();
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.end(JSON.stringify(body));
}

async function readJson(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body);
  let size = 0;
  let over = false;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BYTES) {
      // Stop buffering, but keep draining: answering before the upload has
      // finished resets the socket, and the caller sees a network error
      // instead of the 413 that would have told them what was wrong.
      over = true;
      chunks.length = 0;
    }
    if (!over) chunks.push(chunk);
  }
  if (over) throw new RangeError('too large');
  if (!size) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

/** A board is only worth storing if it looks like one of ours. */
const looksLikeBoard = (state) =>
  state && typeof state === 'object' && !Array.isArray(state)
  && Array.isArray(state.tokens) && Array.isArray(state.draws);

async function handleGet(req, res, url) {
  // Looking a board up by name lets the client join one without having to
  // know how a name becomes an id - that rule lives here and only here.
  const raw = url.searchParams.get('name');
  const id = raw ? (slugify(raw) ?? '') : (url.searchParams.get('id') ?? '');
  if (!validId(id)) return send(res, 400, { error: 'bad_id' });

  const rev = url.searchParams.get('rev') ?? undefined;
  let hit;
  try {
    hit = await get(pathFor(id), { access: 'private', useCache: false, ifNoneMatch: rev });
  } catch (err) {
    if (err instanceof BlobNotFoundError) return send(res, 404, { error: 'not_found' });
    throw err;
  }
  if (!hit) return send(res, 404, { error: 'not_found' });
  if (hit.statusCode === 304) {
    res.setHeader('ETag', hit.blob.etag);
    return send(res, 304);
  }

  const stored = JSON.parse(await new Response(hit.stream).text());
  res.setHeader('ETag', hit.blob.etag);
  return send(res, 200, {
    id,
    rev: hit.blob.etag,
    updatedAt: stored.updatedAt ?? hit.blob.uploadedAt,
    state: stored.state,
  });
}

async function handlePost(req, res) {
  let payload;
  try {
    payload = await readJson(req);
  } catch (err) {
    return send(res, err instanceof RangeError ? 413 : 400, { error: 'bad_body' });
  }

  const { state, rev } = payload;
  if (!looksLikeBoard(state)) return send(res, 400, { error: 'bad_state' });

  const body = JSON.stringify({ v: 1, updatedAt: new Date().toISOString(), state });
  if (Buffer.byteLength(body) > MAX_BYTES) return send(res, 413, { error: 'too_large' });

  // A name joins (or starts) the board of that name; an id updates one we were
  // already handed; neither given means mint a fresh code.
  let id = payload.name ? slugify(payload.name) : payload.id;
  if (payload.name && !id) return send(res, 400, { error: 'bad_name' });
  if (id && !validId(id)) return send(res, 400, { error: 'bad_id' });

  const options = {
    access: 'private',
    contentType: 'application/json',
    addRandomSuffix: false,
    cacheControlMaxAge: 60,
  };

  if (!id) {
    // Fresh code: never clobber an existing board, just try another code.
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const candidate = newCode();
      try {
        const blob = await put(pathFor(candidate), body, { ...options, allowOverwrite: false });
        return send(res, 200, { id: candidate, rev: blob.etag });
      } catch {
        // taken (or a transient write race) - fall through and pick another
      }
    }
    return send(res, 503, { error: 'no_code' });
  }

  try {
    const blob = rev
      ? await put(pathFor(id), body, { ...options, ifMatch: rev })
      : await put(pathFor(id), body, { ...options, allowOverwrite: true });
    return send(res, 200, { id, rev: blob.etag });
  } catch (err) {
    // Someone else wrote since this board was last pulled. Hand back theirs so
    // the client can decide whether to adopt it or push over the top.
    const current = await get(pathFor(id), { access: 'private', useCache: false }).catch(() => null);
    if (!current) {
      // The board this rev belongs to is gone; treat the write as a fresh one
      // rather than failing a save the user cannot do anything about.
      const blob = await put(pathFor(id), body, { ...options, allowOverwrite: true });
      return send(res, 200, { id, rev: blob.etag });
    }
    if (current.statusCode === 200) {
      const stored = JSON.parse(await new Response(current.stream).text());
      return send(res, 409, {
        error: 'conflict',
        id,
        rev: current.blob.etag,
        updatedAt: stored.updatedAt,
        state: stored.state,
      });
    }
    throw err;
  }
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'content-type');
    res.setHeader('Access-Control-Max-Age', '86400');
    return send(res, 204);
  }

  try {
    const url = new URL(req.url, `https://${req.headers.host}`);
    if (req.method === 'GET') return await handleGet(req, res, url);
    if (req.method === 'POST') return await handlePost(req, res);
    res.setHeader('Allow', 'GET, POST, OPTIONS');
    return send(res, 405, { error: 'method' });
  } catch (err) {
    console.error('board handler failed', err);
    return send(res, 500, { error: 'server' });
  }
}
