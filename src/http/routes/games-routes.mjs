import { promises as fs } from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';

import { validateGames } from '../../domain/games.mjs';
import { isObject, parseYaml } from '../../domain/value.mjs';
import { openLocalTarget } from '../../services/local-open-service.mjs';

export function createGamesAndOpenRoutes({
  repoRoot,
  readBody,
  send,
  fail,
  exists,
  versionFor,
  atomicWrite,
  httpError,
  repoPath,
  relativeToRepo,
  openTarget = openLocalTarget,
}) {
  const gamesFile = path.join(repoRoot, 'data', 'games.yaml');
  let gamesQueueTail = Promise.resolve();

  function exclusiveGames(task) {
    const result = gamesQueueTail.then(task);
    gamesQueueTail = result.then(() => {}, () => {});
    return result;
  }

  async function readJsonObject(req, limit) {
    let parsed;
    try {
      parsed = JSON.parse((await readBody(req, limit)).toString('utf8'));
    } catch (error) {
      if (Number.isInteger(error?.statusCode)) throw error;
      throw httpError(400, '请求体不是合法的 JSON。');
    }
    if (!isObject(parsed)) {
      throw httpError(400, '请求体必须是 JSON 对象。');
    }
    return parsed;
  }

  async function readGames() {
    if (!(await exists(gamesFile))) return { games: [], version: '' };
    const raw = await fs.readFile(gamesFile, 'utf8');
    const data = parseYaml(raw, '小游戏配置');
    if (data.games !== undefined && !Array.isArray(data.games)) {
      throw httpError(500, '小游戏配置文件无效：games 必须是数组。');
    }
    const stat = await fs.stat(gamesFile);
    return { games: Array.isArray(data.games) ? data.games : [], version: versionFor(raw, stat) };
  }

  return async function handleGamesAndOpenRoutes(req, res, url) {
    const { pathname } = url;

    if (req.method === 'GET' && pathname === '/api/games') {
      send(res, 200, await readGames());
      return true;
    }

    if (req.method === 'PUT' && pathname === '/api/games') {
      let request;
      try {
        request = await readJsonObject(req);
      } catch (error) {
        fail(res, Number.isInteger(error.statusCode) ? error.statusCode : 400, error.message || '请求格式无效。');
        return true;
      }
      await exclusiveGames(async () => {
        const current = await readGames();
        if (request.version !== current.version) {
          fail(res, 409, '小游戏配置已在别处修改，请刷新后重试。');
          return;
        }
        try {
          const games = validateGames(request.games);
          await atomicWrite(gamesFile, YAML.stringify({ games }));
          send(res, 200, { ok: true, ...(await readGames()) });
        } catch (error) {
          fail(res, Number.isInteger(error.statusCode) ? error.statusCode : 500, error.message || '无法保存小游戏配置。');
        }
      });
      return true;
    }

    if (req.method === 'POST' && pathname === '/api/post/open') {
      let request;
      try {
        request = await readJsonObject(req, 8192);
      } catch (error) {
        fail(res, Number.isInteger(error.statusCode) ? error.statusCode : 400, error.message || '请求格式无效。');
        return true;
      }
      if (typeof request.path !== 'string' || !request.path.trim()) {
        fail(res, 400, '文章路径必须是有效的字符串。');
        return true;
      }
      const mode = request.mode === 'folder' ? 'folder' : 'file';
      const target = repoPath(request.path);
      if (!target || !/\.md$/i.test(target)) {
        fail(res, 404, '文章不存在。');
        return true;
      }
      let isFile = false;
      try {
        isFile = (await fs.stat(target)).isFile();
      } catch {
        isFile = false;
      }
      if (!isFile) {
        fail(res, 404, '文章不存在。');
        return true;
      }
      try {
        await openTarget(target, mode);
      } catch (error) {
        fail(res, 500, `无法在本地打开：${error.message}`);
        return true;
      }
      send(res, 200, { ok: true, path: relativeToRepo(target), mode });
      return true;
    }

    return false;
  };
}
