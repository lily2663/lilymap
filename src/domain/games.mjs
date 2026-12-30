import { isObject } from './value.mjs';

function validationError(message) {
  return Object.assign(new Error(message), { statusCode: 400 });
}

function hasDotDotSegment(pathname) {
  return pathname.split('/').some((segment) => {
    if (segment === '..') return true;
    try {
      return decodeURIComponent(segment) === '..';
    } catch {
      return true;
    }
  });
}

export function validResourceRef(input) {
  if (typeof input !== 'string' || !input) return false;
  if (/[\\"'<>]/.test(input)) return false;
  if (/^\/(?![/\\])[^\s?#\\"'<>]+(?:\?[^\s#\\"'<>]*)?$/.test(input)) {
    const [pathname] = input.split('?');
    return !hasDotDotSegment(pathname);
  }
  try {
    const parsed = new URL(input);
    if (!['http:', 'https:'].includes(parsed.protocol)
      || !parsed.hostname
      || parsed.username
      || parsed.password) {
      return false;
    }
    const hostIndex = input.indexOf(parsed.host);
    const rawPath = hostIndex >= 0 ? input.slice(hostIndex + parsed.host.length).split(/[?#]/)[0] : parsed.pathname;
    if (rawPath && hasDotDotSegment(rawPath)) return false;
    return true;
  } catch {
    return false;
  }
}

export function validateGames(value) {
  if (!Array.isArray(value) || value.length > 50) {
    throw validationError('小游戏列表无效或超过 50 项。');
  }
  const ids = new Set();
  return value.map((item, index) => {
    if (!isObject(item)) throw validationError(`第 ${index + 1} 项小游戏无效。`);
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    const type = item.type === 'native' ? 'native' : item.type === 'iframe' ? 'iframe' : '';
    const url = typeof item.url === 'string' ? item.url.trim() : '';
    const icon = typeof item.icon === 'string' ? item.icon.trim() : '';
    const bgmUrl = typeof item.bgmUrl === 'string' ? item.bgmUrl.trim() : '';
    const bgmName = typeof item.bgmName === 'string' ? item.bgmName.trim() : '';

    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(id)) {
      throw validationError(`第 ${index + 1} 项小游戏 ID 仅支持字母、数字、连字符和下划线。`);
    }
    const key = id.toLowerCase();
    if (ids.has(key)) throw validationError(`小游戏 ID「${id}」重复。`);
    ids.add(key);

    if (!name || name.length > 80) {
      throw validationError(`第 ${index + 1} 项小游戏需要 1–80 字的名称。`);
    }
    if (!type) {
      throw validationError(`小游戏「${name}」的类型只能是 native 或 iframe。`);
    }
    if (type === 'iframe' && (!url || !validResourceRef(url))) {
      throw validationError(`小游戏「${name}」为网页嵌入模式，需要有效的 / 相对路径或 http(s) 地址。`);
    }
    if (icon && !validResourceRef(icon)) {
      throw validationError(`小游戏「${name}」的图标地址无效。`);
    }
    if (bgmUrl && !validResourceRef(bgmUrl)) {
      throw validationError(`小游戏「${name}」的 BGM 地址无效。`);
    }
    if (bgmName.length > 80) {
      throw validationError(`小游戏「${name}」的 BGM 名称不能超过 80 字。`);
    }

    const entry = { id, name, type };
    if (icon) entry.icon = icon;
    if (type === 'iframe' && url) entry.url = url;
    if (bgmUrl) entry.bgmUrl = bgmUrl;
    if (bgmName) entry.bgmName = bgmName;
    return entry;
  });
}
