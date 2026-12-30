import assert from 'node:assert/strict';
import test from 'node:test';

import { createSystemRoutes, safeDiffTargets } from '../src/http/routes/system-routes.mjs';

test('safeDiffTargets handles single files, renamed paths, and rejects traversal', () => {
  assert.deepEqual(safeDiffTargets('content/posts/a/index.md'), ['content/posts/a/index.md']);
  assert.deepEqual(
    safeDiffTargets('content/posts/old/index.md -> content/posts/new/index.md'),
    ['content/posts/old/index.md', 'content/posts/new/index.md'],
  );
  assert.deepEqual(
    safeDiffTargets('"content/posts/old name.md" -> "content/posts/new name.md"'),
    ['content/posts/old name.md', 'content/posts/new name.md'],
  );
  assert.deepEqual(safeDiffTargets('../secret.txt'), []);
  assert.deepEqual(safeDiffTargets('a/../../b'), []);
  assert.deepEqual(safeDiffTargets('old.md -> ../escape.md'), []);
});

test('POST /api/build includes details.output on strict-check failure and omits details on success', async () => {
  let nextResult = { code: 1, output: 'WARN 2026/01/01 deprecated param\nError: panic on warning' };
  const handle = createSystemRoutes({
    repoRoot: '/repo',
    adminDir: '/repo/tools/admin',
    readBody: async (req) => Buffer.from(req.body || '', 'utf8'),
    send: (res, status, data) => { res.status = status; res.data = data; },
    git: async () => ({ code: 0, stdout: '', stderr: '' }),
    cancelScheduledBuild: () => {},
    runBuild: async () => nextResult,
    createLilyMapSourceArchive: async () => Buffer.alloc(0),
  });

  const failRes = {};
  await handle(
    { method: 'POST', body: JSON.stringify({ strict: true }) },
    failRes,
    new URL('http://127.0.0.1/api/build'),
  );
  assert.equal(failRes.status, 500);
  assert.equal(failRes.data.ok, false);
  assert.equal(failRes.data.strict, true);
  assert.equal(failRes.data.details?.output, nextResult.output);

  nextResult = { code: 0, output: 'Total in 42 ms' };
  const okRes = {};
  await handle(
    { method: 'POST', body: JSON.stringify({ strict: true }) },
    okRes,
    new URL('http://127.0.0.1/api/build'),
  );
  assert.equal(okRes.status, 200);
  assert.equal(okRes.data.ok, true);
  assert.equal(okRes.data.details, undefined);
});

test('GET /api/git/diff diffs against HEAD, supports rename paths, and falls back on unborn HEAD', async () => {
  const gitCalls = [];
  let unborn = false;
  const handle = createSystemRoutes({
    repoRoot: '/repo',
    adminDir: '/repo/tools/admin',
    readBody: async () => Buffer.alloc(0),
    send: (res, status, data) => { res.status = status; res.data = data; },
    git: async (args) => {
      gitCalls.push(args);
      if (unborn && args.includes('HEAD')) {
        return { code: 128, stdout: '', stderr: "fatal: ambiguous argument 'HEAD': unknown revision" };
      }
      return { code: 0, stdout: 'diff --git a/x b/y', stderr: '' };
    },
    cancelScheduledBuild: () => {},
    runBuild: async () => ({ code: 0, output: '' }),
    createLilyMapSourceArchive: async () => Buffer.alloc(0),
  });

  const singleRes = {};
  await handle(
    { method: 'GET' },
    singleRes,
    new URL('http://127.0.0.1/api/git/diff?path=' + encodeURIComponent('data/games.yaml')),
  );
  assert.deepEqual(gitCalls.at(-1), ['diff', 'HEAD', '--', 'data/games.yaml']);
  assert.equal(singleRes.status, 200);

  const renameRes = {};
  await handle(
    { method: 'GET' },
    renameRes,
    new URL('http://127.0.0.1/api/git/diff?path=' + encodeURIComponent('a.md -> b.md')),
  );
  assert.deepEqual(gitCalls.at(-1), ['diff', 'HEAD', '--', 'a.md', 'b.md']);

  unborn = true;
  gitCalls.length = 0;
  const unbornRes = {};
  await handle(
    { method: 'GET' },
    unbornRes,
    new URL('http://127.0.0.1/api/git/diff?path=' + encodeURIComponent('a.md')),
  );
  assert.deepEqual(gitCalls, [
    ['diff', 'HEAD', '--', 'a.md'],
    ['diff', '--', 'a.md'],
  ]);
  assert.equal(unbornRes.data.diff, 'diff --git a/x b/y');
});
