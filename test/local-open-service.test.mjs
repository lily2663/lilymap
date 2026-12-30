import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';

import { openLocalTarget } from '../src/services/local-open-service.mjs';

function fakeSpawner(behavior = 'spawn') {
  const calls = [];
  let unrefCalled = false;
  const spawnProcess = (command, args, options) => {
    calls.push({ command, args, options });
    const child = new EventEmitter();
    child.unref = () => { unrefCalled = true; };
    queueMicrotask(() => {
      if (behavior === 'spawn') child.emit('spawn');
      else if (behavior === 'error') child.emit('error', Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' }));
    });
    return child;
  };
  return { spawnProcess, calls, get unrefCalled() { return unrefCalled; } };
}

test('openLocalTarget uses Invoke-Item -LiteralPath on Windows file mode and waits for spawn', async () => {
  const fake = fakeSpawner('spawn');
  const target = 'C:\\blog\\content\\posts\\my post [1]\\index.md';
  await openLocalTarget(target, 'file', {
    spawnProcess: fake.spawnProcess,
    platform: 'win32',
    baseEnv: { PATH: 'C:\\Windows' },
  });

  assert.equal(fake.calls.length, 1);
  assert.equal(fake.calls[0].command, 'powershell.exe');
  assert.deepEqual(fake.calls[0].args, [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    'Invoke-Item -LiteralPath $env:LILY_OPEN_TARGET',
  ]);
  assert.equal(fake.calls[0].options.env.LILY_OPEN_TARGET, target);
  assert.equal(fake.unrefCalled, true);
});

test('openLocalTarget uses explorer.exe with windowsVerbatimArguments for Windows folder mode', async () => {
  const fake = fakeSpawner('spawn');
  const target = 'C:\\blog\\content\\posts\\hello, world\\index.md';
  await openLocalTarget(target, 'folder', {
    spawnProcess: fake.spawnProcess,
    platform: 'win32',
    baseEnv: {},
  });

  assert.equal(fake.calls.length, 1);
  assert.equal(fake.calls[0].command, 'explorer.exe');
  assert.deepEqual(fake.calls[0].args, [`/select,"${target}"`]);
  assert.equal(fake.calls[0].options.windowsVerbatimArguments, true);
  assert.equal(fake.unrefCalled, true);
});

test('openLocalTarget rejects targets with quotes, newlines, or null bytes before spawning', async () => {
  for (const bad of [
    '',
    'C:\\a\\"evil.md',
    'C:\\a\\b\rc.md',
    'C:\\a\\b\nc.md',
    'C:\\a\\b\0c.md',
  ]) {
    const fake = fakeSpawner('spawn');
    await assert.rejects(
      () => openLocalTarget(bad, 'folder', { spawnProcess: fake.spawnProcess, platform: 'win32' }),
      /非法字符/,
    );
    assert.equal(fake.calls.length, 0);
  }
});

test('openLocalTarget rejects when spawn fails asynchronously with ENOENT', async () => {
  const fake = fakeSpawner('error');
  await assert.rejects(
    () => openLocalTarget('C:\\blog\\content\\posts\\a\\index.md', 'file', {
      spawnProcess: fake.spawnProcess,
      platform: 'win32',
    }),
    /ENOENT/,
  );
  assert.equal(fake.unrefCalled, false);
});
