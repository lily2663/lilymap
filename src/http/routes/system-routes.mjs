import path from 'node:path';

export function safeDiffTargets(rawTarget) {
  if (typeof rawTarget !== 'string' || !rawTarget.trim()) return [];
  const parts = rawTarget.includes(' -> ') ? rawTarget.split(' -> ') : [rawTarget];
  const cleaned = parts
    .map((part) => part.trim().replace(/^"(.*)"$/, '$1').replaceAll('\\', '/'))
    .filter(Boolean);
  if (!cleaned.length) return [];
  for (const item of cleaned) {
    if (path.isAbsolute(item) || item.includes('\0') || item.split('/').includes('..')) {
      return [];
    }
  }
  return cleaned;
}

export function createSystemRoutes({
  repoRoot,
  adminDir,
  readBody,
  send,
  git,
  cancelScheduledBuild,
  runBuild,
  createLilyMapSourceArchive,
}) {
  return async function handleSystemRoutes(req, res, url) {
    const { pathname } = url;

    if (req.method === 'GET' && pathname === '/api/admin/export') {
      const archive = await createLilyMapSourceArchive({ repoRoot, adminDir });
      res.writeHead(200, {
        'content-type': 'application/gzip',
        'content-disposition': 'attachment; filename="lilymap-source.tar.gz"',
        'content-length': archive.length,
        'cache-control': 'no-store',
      });
      res.end(archive);
      return true;
    }

    if (req.method === 'GET' && pathname === '/api/git/diff') {
      const targets = safeDiffTargets(url.searchParams.get('path'));
      let result = await git(targets.length ? ['diff', 'HEAD', '--', ...targets] : ['diff', 'HEAD', '--stat']);
      if (result.code !== 0 && /ambiguous argument 'HEAD'|bad revision 'HEAD'|unknown revision/i.test(result.stderr || '')) {
        result = await git(targets.length ? ['diff', '--', ...targets] : ['diff', '--stat']);
      }
      send(res, 200, { diff: result.stdout || result.stderr, code: result.code });
      return true;
    }

    if (req.method === 'POST' && pathname === '/api/build') {
      let request = {};
      try {
        const rawBody = (await readBody(req, 4096)).toString('utf8').trim();
        if (rawBody) request = JSON.parse(rawBody);
      } catch {}
      const strict = request.strict === true;
      cancelScheduledBuild();
      const result = await runBuild(true, strict ? 'strict-check' : 'manual', { strict });
      const ok = result.code === 0;
      send(res, ok ? 200 : 500, {
        ...result,
        ok,
        strict,
        error: ok ? undefined : (strict ? '严格构建校验未通过（--panicOnWarning）。' : 'Hugo 构建失败。'),
        details: ok ? undefined : { output: result.output || '' },
      });
      return true;
    }

    return false;
  };
}
