import assert from 'node:assert/strict';
import test from 'node:test';

import { validateGames } from '../src/domain/games.mjs';

test('validateGames accepts native and iframe entries and strips empty optional fields', () => {
  const result = validateGames([
    {
      id: 'lahai-blocks',
      name: '拉海洛方块',
      type: 'native',
      icon: '/assets/games/lahai-blocks/icon.png',
      bgmUrl: '/assets/audio/world-in-blocks.mp3',
      bgmName: '方块的世界',
      url: '',
    },
    {
      id: 'tetris-web',
      name: '网页俄罗斯方块',
      type: 'iframe',
      url: 'https://example.com/tetris/',
      icon: '',
      bgmUrl: '',
      bgmName: '',
    },
  ]);

  assert.deepEqual(result, [
    {
      id: 'lahai-blocks',
      name: '拉海洛方块',
      type: 'native',
      icon: '/assets/games/lahai-blocks/icon.png',
      bgmUrl: '/assets/audio/world-in-blocks.mp3',
      bgmName: '方块的世界',
    },
    {
      id: 'tetris-web',
      name: '网页俄罗斯方块',
      type: 'iframe',
      url: 'https://example.com/tetris/',
    },
  ]);
});

test('validateGames rejects unsafe URLs, missing iframe url, and duplicate IDs', () => {
  assert.throws(() => validateGames([
    { id: 'xss', name: 'Bad', type: 'iframe', url: 'javascript:alert(1)' },
  ]), (err) => err.statusCode === 400);

  assert.throws(() => validateGames([
    { id: 'no-url', name: 'Missing', type: 'iframe', url: '' },
  ]), (err) => err.statusCode === 400);

  assert.throws(() => validateGames([
    { id: 'dup', name: 'One', type: 'native' },
    { id: 'DUP', name: 'Two', type: 'native' },
  ]), (err) => err.statusCode === 400);

  assert.throws(() => validateGames([
    { id: '../escape', name: 'Bad ID', type: 'native' },
  ]), (err) => err.statusCode === 400);

  assert.throws(() => validateGames([
    { id: 'ok', name: 'Bad Icon', type: 'native', icon: '//evil.example/a.png' },
  ]), (err) => err.statusCode === 400);

  for (const badRef of [
    '/\\evil.example/a.png',
    '/assets/../secret.png',
    '/assets/%2e%2e/secret.png',
    '/assets/a"b.png',
    "/assets/a'b.png",
    '/assets/<script>.png',
    '/assets/a>b.png',
    'https://example.com/a/../b',
    'https://example.com/a\\b',
    'https://example.com/"x',
  ]) {
    assert.throws(() => validateGames([
      { id: 'bad-ref', name: 'Bad Ref', type: 'iframe', url: badRef },
    ]), (err) => err.statusCode === 400, `expected rejection for ${badRef}`);
  }
});

test('validateGames omits url for native entries even if stale or invalid url is present', () => {
  const result = validateGames([
    {
      id: 'native-game',
      name: '原生游戏',
      type: 'native',
      url: 'javascript:stale-invalid-url',
      icon: '/assets/game..v2/icon.png?v=1',
    },
  ]);

  assert.deepEqual(result, [
    {
      id: 'native-game',
      name: '原生游戏',
      type: 'native',
      icon: '/assets/game..v2/icon.png?v=1',
    },
  ]);
});
