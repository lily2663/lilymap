import { promises as fs } from 'node:fs';
import YAML from 'yaml';

import { isObject, parseYaml } from '../../domain/value.mjs';

export function createDrawersRoutes({
  drawersFile,
  readBody,
  send,
  fail,
  exists,
  versionFor,
  atomicWrite,
  httpError,
  listPosts,
}) {
  async function readDrawers() {
    if (!(await exists(drawersFile))) return { drawers: [], version: '' };
    const raw = await fs.readFile(drawersFile, 'utf8');
    const data = parseYaml(raw, '分类抽屉');
    if (!Array.isArray(data.drawers)) throw httpError(500, '分类抽屉文件无效：drawers 必须是数组。');
    const stat = await fs.stat(drawersFile);
    return { drawers: data.drawers, version: versionFor(raw, stat) };
  }

  function validateDrawers(value, posts) {
    if (!Array.isArray(value) || value.length > 100) throw httpError(400, '抽屉数量不能超过 100 个。');
    const available = new Set(posts.filter((post) => post.path.startsWith('content/posts/')).map((post) => post.path));
    const ids = new Set();
    return value.map((drawer, index) => {
      if (!isObject(drawer)) throw httpError(400, `第 ${index + 1} 个抽屉无效。`);
      const id = String(drawer.id || '').trim();
      const title = String(drawer.title || '').trim();
      const description = String(drawer.description || '').trim();
      if (!/^[a-z][a-z0-9-]{0,39}$/.test(id) || ids.has(id)) throw httpError(400, `第 ${index + 1} 个抽屉 ID 无效或重复。`);
      if (!title || title.length > 60 || description.length > 200) throw httpError(400, `抽屉 ${id} 的名称或说明长度无效。`);
      if (!Array.isArray(drawer.posts) || drawer.posts.length > 1000) throw httpError(400, `抽屉 ${id} 的文章列表无效。`);
      if (drawer.posts.some((postPath) => typeof postPath !== 'string' || !available.has(postPath))) throw httpError(400, `抽屉 ${id} 引用了不存在的文章。请先刷新页面。`);
      if (new Set(drawer.posts).size !== drawer.posts.length) throw httpError(400, `抽屉 ${id} 含有重复文章。`);
      ids.add(id);
      return { id, title, description, posts: drawer.posts };
    });
  }

  async function remapDrawerPostPath(previous, next = '') {
    if (!(await exists(drawersFile))) return;
    const current = await readDrawers();
    let changed = false;
    const drawers = current.drawers.map((drawer) => {
      const original = Array.isArray(drawer.posts) ? drawer.posts : [];
      const posts = original.map((item) => item === previous ? next : item).filter(Boolean);
      if (posts.length !== original.length || posts.some((item, index) => item !== original[index])) changed = true;
      return { ...drawer, posts };
    });
    if (changed) await atomicWrite(drawersFile, YAML.stringify({ drawers }), { schedule: false });
  }

  async function handleDrawersRoutes(req, res, url) {
    const { pathname } = url;
    if (req.method === 'GET' && pathname === '/api/drawers') {
      send(res, 200, await readDrawers());
      return true;
    }
    if (req.method === 'PUT' && pathname === '/api/drawers') {
      const request = JSON.parse((await readBody(req)).toString('utf8'));
      const current = await readDrawers();
      if (request.version !== current.version) {
        fail(res, 409, '抽屉已在别处修改，请刷新后重试。');
        return true;
      }
      const drawers = validateDrawers(request.drawers, await listPosts());
      await atomicWrite(drawersFile, YAML.stringify({ drawers }));
      send(res, 200, { ok: true, ...(await readDrawers()) });
      return true;
    }
    return false;
  }

  return { handleDrawersRoutes, remapDrawerPostPath };
}
