import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { promises as fsp } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { resolveInside } from '../src/fs/path-security.mjs';
import { createGamesAndOpenRoutes } from '../src/http/routes/games-routes.mjs';

function makeHarness(t, { openTarget = async () => {}, writeDelayMs = 0 } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lilymap-games-routes-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const contentRoot = path.join(root, 'content');
  fs.mkdirSync(path.join(contentRoot, 'posts'), { recursive: true });
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });

  const exists = async (target) => fsp.access(target).then(() => true).catch(() => false);
  const versionFor = (raw, stat) => `${stat.size}:${createHash('sha256').update(raw).digest('hex').slice(0, 16)}`;
  const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });
  const atomicWrite = async (target, content) => {
    if (writeDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, writeDelayMs));
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.writeFile(target, content, 'utf8');
  };
  const repoPath = (relative) => {
    if (!relative || path.isAbsolute(relative)) return null;
    const target = path.resolve(root, relative);
    return resolveInside(contentRoot, path.relative(contentRoot, target));
  };
  const relativeToRepo = (target) => path.relative(root, target).split(path.sep).join('/');

  const responses = [];
  const handle = createGamesAndOpenRoutes({
    repoRoot: root,
    readBody: async (req) => Buffer.from(req.body ?? '', 'utf8'),
    send: (res, status, data) => { res.status = status; res.data = data; responses.push(res); },
    fail: (res, status, error) => { res.status = status; res.data = { error }; responses.push(res); },
    exists,
    versionFor,
    atomicWrite,
    httpError,
    repoPath,
    relativeToRepo,
    openTarget,
  });

  async function call(method, pathname, body = '') {
    const res = {};
    const handled = await handle({ method, body }, res, new URL(`http://127.0.0.1${pathname}`));
    assert.equal(handled, true);
    return res;
  }

  return { root, contentRoot, call };
}

test('PUT /api/games returns 400 on malformed JSON or non-object body', async (t) => {
  const { call } = makeHarness(t);
  for (const body of ['{broken', 'null', '[]', '"text"', '42']) {
    const res = await call('PUT', '/api/games', body);
    assert.equal(res.status, 400, `expected 400 for body ${body}`);
  }
});

test('PUT /api/games serializes concurrent writes so the second stale-version write gets 409', async (t) => {
  const { call } = makeHarness(t, { writeDelayMs: 40 });
  const initial = await call('GET', '/api/games');
  assert.equal(initial.status, 200);
  const version = initial.data.version;

  const payload1 = JSON.stringify({
    version,
    games: [{ id: 'g1', name: 'First', type: 'native' }],
  });
  const payload2 = JSON.stringify({
    version,
    games: [{ id: 'g2', name: 'Second', type: 'native' }],
  });

  const [first, second] = await Promise.all([
    call('PUT', '/api/games', payload1),
    call('PUT', '/api/games', payload2),
  ]);

  assert.equal(first.status, 200);
  assert.equal(second.status, 409);

  const after = await call('GET', '/api/games');
  assert.deepEqual(after.data.games, [{ id: 'g1', name: 'First', type: 'native' }]);
});

test('POST /api/post/open validates body, rejects directories named *.md, and opens real files', async (t) => {
  const opened = [];
  const { contentRoot, call } = makeHarness(t, {
    openTarget: async (target, mode) => { opened.push({ target, mode }); },
  });

  // Malformed JSON and non-object body -> 400
  assert.equal((await call('POST', '/api/post/open', '{bad')).status, 400);
  assert.equal((await call('POST', '/api/post/open', '[]')).status, 400);
  // Non-string path -> 400
  assert.equal((await call('POST', '/api/post/open', JSON.stringify({ path: 123 }))).status, 400);
  assert.equal((await call('POST', '/api/post/open', JSON.stringify({ path: '' }))).status, 400);

  // Directory named foo.md -> 404 (must be a regular file)
  fs.mkdirSync(path.join(contentRoot, 'posts', 'foo.md'), { recursive: true });
  assert.equal(
    (await call('POST', '/api/post/open', JSON.stringify({ path: 'content/posts/foo.md' }))).status,
    404,
  );

  // Real .md file -> 200
  const postFile = path.join(contentRoot, 'posts', 'real', 'index.md');
  fs.mkdirSync(path.dirname(postFile), { recursive: true });
  fs.writeFileSync(postFile, '---\ntitle: Hello\n---\n', 'utf8');
  const okRes = await call('POST', '/api/post/open', JSON.stringify({
    path: 'content/posts/real/index.md',
    mode: 'folder',
  }));
  assert.equal(okRes.status, 200);
  assert.equal(opened.length, 1);
  assert.equal(opened[0].target, postFile);
  assert.equal(opened[0].mode, 'folder');
});
