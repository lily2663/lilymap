import { api, ApiError, trackedFetch } from '../core/api.js';
import { esc, toast } from '../core/dom.js';
import { state } from '../core/state.js';
import {
  collectMetaChanges,
  descriptionFields,
  metaSnapshot,
  refreshDescriptionHint,
  refreshShareImageHint,
} from './article-meta.js';

export function createArticleDrawer({ refresh }) {
  let activeClose = null;
  let openSequence = 0;

  return async function openArticle(path) {
    const seq = ++openSequence;
    if (activeClose) {
      activeClose();
      activeClose = null;
    }

    let d = await api('/api/post?path=' + encodeURIComponent(path));
    if (seq !== openSequence) return;
    if (activeClose) {
      activeClose();
      activeClose = null;
    }

    let p = d.article;
    const m = document.createElement('div');
    m.className = 'drawer-mask';
    const w = document.createElement('section');
    w.className = 'drawer';
    w.innerHTML = `<div class="drawer-head"><div><h2>${esc(p.title)}</h2><span class="path">${esc(p.path)}</span></div><div class="actions"><button class="btn" id="open-local" type="button" title="用本机默认编辑器打开 .md">本地打开</button><button class="btn" id="open-folder" type="button" title="在资源管理器中定位文件">所在目录</button><button class="btn" id="preview">预览</button><button class="btn" id="copy-path">复制路径</button><button class="btn danger" id="trash">删除</button><button class="btn" id="close">×</button></div></div><div class="tabs"><button class="on" data-tab="meta">博客属性</button><button data-tab="assets">图片</button><button data-tab="source">源码</button><button data-tab="diff">Diff</button></div><div id="drawer-body"></div>`;
    document.body.append(m, w);

    const q = (selector) => w.querySelector(selector);
    let tab = 'meta';
    let closed = false;

    // 打开面板时的不可变基线：与后端返回的**显式**字段值一一对应。
    // 保存时只提交与它不同的键，未触碰的日期/slug/summary/description 不进 changes。
    let metaBaseline = metaSnapshot(p);
    // 回退文本只用于“解释为什么公开页面显示这句”，绝不写进输入框。
    // 保存后要跟着最新 article 更新，否则清空描述后预览的还是旧值。
    let metaFallbackText = String(p.effectiveDescription || '');

    function refreshMetaHint() {
      metaFallbackText = String(p.effectiveDescription || '');
      refreshDescriptionHint(q('#description-source-hint'), {
        description: q('#f-description')?.value ?? '',
        summary: q('#f-summary')?.value ?? '',
        isProtected: p.protected === true,
        fallbackText: metaFallbackText,
      });
      refreshShareImageHint(q('#share-image-source-hint'), {
        shareImage: q('#f-shareImage')?.value ?? '',
        cover: q('#f-cover')?.value ?? '',
        isProtected: p.protected === true,
        savedSource: p.shareImageSource,
        savedEffective: p.effectiveShareImage,
      });
    }

    function draw() {
      w.querySelectorAll('.tabs button').forEach((x) =>
        x.classList.toggle('on', x.dataset.tab === tab),
      );
      const b = q('#drawer-body');
      if (tab === 'meta') {
        const protectionEnabled = state.status?.protectionManagementEnabled !== false;
        const protectionControls = protectionEnabled
          ? `<p class="muted">${p.protected ? '已加密；解除保护将使正文公开。' : '可设置密码，把正文转为加密内容。若旧版本已公开，Git 历史中的明文仍需另行处理。'}</p><input id="protection-password" type="password" autocomplete="new-password" placeholder="${p.protected ? '输入当前密码' : '至少 8 个字符'}"><button class="btn" id="toggle-protection" type="button">${p.protected ? '解除保护' : '设置密码并加密'}</button>`
          : '<p class="muted">加密功能维护中。已存在的密文、私有原文和密码记录均不会被修改；修复完成前不可加密或解除保护。</p>';
        b.innerHTML = `<div class="form"><label class="field full"><span>标题</span><input id="f-title" value="${esc(p.title)}"></label><label class="field"><span>日期</span><input id="f-date" type="date" value="${esc(String(p.date).slice(0, 10))}"></label><label class="field"><span>Slug</span><input id="f-slug" value="${esc(p.slug)}"></label><label class="field full"><span>标签（逗号分隔）</span><input id="f-tags" value="${esc((p.tags || []).join(', '))}"></label>${descriptionFields(p)}<label class="field full"><span>Cover</span><input id="f-cover" value="${esc(p.cover || '')}"></label><label class="switch"><span><b>草稿</b><p>暂不发布到生产构建</p></span><input id="f-draft" type="checkbox" ${p.draft ? 'checked' : ''}></label><div class="field"><span>受保护文章</span>${protectionControls}</div></div><p><button class="btn primary" id="save-meta">保存属性</button></p>`;
      } else if (tab === 'assets') {
        b.innerHTML = `<h2>文章资源</h2><p class="muted">图片上传与引用属于 Page Bundle；不会改写正文。</p><div class="asset-group"><b>${p.kind === 'bundle' ? '可上传图片到此 Bundle' : '现有单 Markdown 文件；请在 Typora 或 Explorer 中整理资源。'}</b><span class="path">${esc(p.directory)}</span></div>${p.kind === 'bundle' ? '<div class="asset-grid" id="bundle-imgs"></div><input id="asset-upload" type="file" accept="image/*"><pre id="asset-ref" class="path"></pre>' : ''}`;
        async function loadBundleImgs() {
          try {
            const r = await api('/api/files');
            if (closed || tab !== 'assets') return;
            const imgs = r.files.filter(
              (f) =>
                f.path.startsWith(p.directory + '/') &&
                /(jpe?g|png|webp|gif|svg|avif)$/i.test(f.path),
            );
            const g = q('#bundle-imgs');
            if (!g) return;
            g.innerHTML = imgs.length
              ? imgs
                  .map(
                    (f) =>
                      `<div class="asset-card"><div class="asset-prev"><img src="${esc('/' + f.path)}" alt="" loading="lazy"></div><div class="asset-meta"><b>${esc(f.path.split('/').pop())}</b><div class="asset-actions"><button class="btn mini" data-copy-name="${esc(f.path.split('/').pop())}">复制文件名</button></div></div></div>`,
                  )
                  .join('')
              : '<div class="empty">Bundle 内暂无图片，可从下方上传。</div>';
            g.querySelectorAll('[data-copy-name]').forEach(
              (x) =>
                (x.onclick = () =>
                  navigator.clipboard
                    .writeText(x.dataset.copyName)
                    .then(() => toast('文件名已复制。'))),
            );
          } catch (e) {
            toast(e.message);
          }
        }
        if (p.kind === 'bundle') loadBundleImgs();
        q('#asset-upload')?.addEventListener('change', async (e) => {
          const f = e.target.files[0];
          if (!f) return;
          const r = await trackedFetch(
            '/api/post/upload?path=' +
              encodeURIComponent(p.path) +
              '&name=' +
              encodeURIComponent(f.name),
            {
              method: 'POST',
              headers: { 'content-type': f.type },
              body: f,
            },
            '正在上传文章图片',
          );
          const j = await r.json();
          if (!r.ok) return toast(j.error);
          const refEl = q('#asset-ref');
          if (refEl) refEl.textContent = j.markdown;
          toast('已上传；复制引用到 Typora 正文。');
          loadBundleImgs();
        });
      } else if (tab === 'source') {
        b.innerHTML = `<p class="muted">仅供应急查看和极小修正；日常正文请使用 Typora。</p><label class="field"><textarea id="raw">${esc(d.raw)}</textarea></label><p><button class="btn" id="save-raw">保存源码</button></p>`;
      } else {
        b.innerHTML = '<p class="muted">读取本地 Git Diff…</p>';
        api('/api/git/diff?path=' + encodeURIComponent(p.path)).then((r) => {
          if (closed || tab !== 'diff') return;
          b.innerHTML = `<pre class="path">${esc(r.diff || '该文件暂无 diff。')}</pre>`;
        });
      }

      if (tab === 'meta') {
        for (const id of ['f-description', 'f-summary', 'f-shareImage', 'f-cover']) {
          const input = q(`#${id}`);
          if (input) input.addEventListener('input', refreshMetaHint);
        }
        const saveMetaBtn = q('#save-meta');
        saveMetaBtn.onclick = async () => {
          if (saveMetaBtn.disabled) return;
          const current = {
            title: q('#f-title').value,
            date: q('#f-date').value,
            slug: q('#f-slug').value,
            tags: q('#f-tags')
              .value.split(/[,，]/)
              .map((x) => x.trim())
              .filter(Boolean),
            description: q('#f-description') ? q('#f-description').value : undefined,
            summary: q('#f-summary') ? q('#f-summary').value : undefined,
            shareImage: q('#f-shareImage') ? q('#f-shareImage').value : undefined,
            cover: q('#f-cover').value,
            draft: q('#f-draft').checked,
          };
          const ch = collectMetaChanges(metaBaseline, current);
          if (!Object.keys(ch).length) {
            toast('没有检测到修改，未发送保存请求。');
            return;
          }
          saveMetaBtn.disabled = true;
          try {
            const r = await api('/api/article?path=' + encodeURIComponent(p.path), {
              method: 'PATCH',
              body: JSON.stringify({ changes: ch, version: d.version }),
            });
            Object.assign(p, r.article);
            d.version = r.version;
            for (const key of Object.keys(ch)) metaBaseline[key] = ch[key];
            refreshMetaHint();
            toast('已最小化更新 Front Matter。');
            await refresh();
            if (!closed && saveMetaBtn.isConnected) saveMetaBtn.disabled = false;
          } catch (e) {
            if (!closed && saveMetaBtn.isConnected) saveMetaBtn.disabled = false;
            toast(
              e instanceof ApiError && e.isConflict
                ? '文章已在别处被修改，本次没有写入任何文件；你刚才的输入仍保留，请重新载入后比较差异。'
                : e.message,
            );
          }
        };
        const toggleBtn = q('#toggle-protection');
        if (toggleBtn) {
          toggleBtn.onclick = async () => {
            const password = q('#protection-password').value;
            const action = p.protected ? 'decrypt' : 'encrypt';
            if (!password || password.length > 256 || (action === 'encrypt' && password.length < 8)) {
              return toast(action === 'encrypt' ? '新密码至少需要 8 个字符。' : '请输入有效的当前密码。');
            }
            if (p.protected && !confirm('解除保护后正文会公开显示；确定继续？')) return;
            if (!p.protected && !confirm('加密后原文章的历史版本仍可能含有明文；确定继续？')) return;
            try {
              const result = await api('/api/protected', {
                method: 'POST',
                body: JSON.stringify({ path: p.path, version: d.version, password, action }),
                progressLabel: action === 'encrypt' ? '正在加密文章' : '正在解除文章保护',
              });
              const latest = await api('/api/post?path=' + encodeURIComponent(p.path));
              if (closed) return;
              d = latest;
              p = latest.article;
              toast(result.note || '文章保护状态已更新。');
              draw();
              await refresh();
            } catch (error) {
              toast(error.message);
            }
          };
        }
      }

      if (tab === 'source') {
        const saveRawBtn = q('#save-raw');
        let savingRaw = false;
        saveRawBtn.onclick = async () => {
          if (savingRaw || saveRawBtn.disabled) return;
          savingRaw = true;
          saveRawBtn.disabled = true;
          const rawValue = q('#raw').value;
          try {
            const r = await api('/api/post?path=' + encodeURIComponent(p.path), {
              method: 'PUT',
              body: JSON.stringify({
                raw: rawValue,
                version: d.version,
              }),
            });
            d.raw = rawValue;
            d.version = r.version;
            if (r.article) {
              Object.assign(p, r.article);
              metaBaseline = metaSnapshot(p);
            }
            toast('源码已保存。');
            await refresh();
          } catch (e) {
            toast(e.message);
          } finally {
            savingRaw = false;
            if (!closed && saveRawBtn.isConnected) saveRawBtn.disabled = false;
          }
        };
      }
    }

    draw();

    w.querySelectorAll('[data-tab]').forEach(
      (x) =>
        (x.onclick = () => {
          tab = x.dataset.tab;
          draw();
        }),
    );

    const onKeyDown = (e) => {
      if (e.isComposing || e.keyCode === 229 || e.altKey) return;
      if (e.key === 'Escape') {
        closeDrawer();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 's') {
        e.preventDefault();
        if (tab === 'meta') q('#save-meta')?.click();
        else if (tab === 'source') q('#save-raw')?.click();
      }
    };

    const closeDrawer = () => {
      if (closed) return;
      closed = true;
      if (activeClose === closeDrawer) activeClose = null;
      window.removeEventListener('keydown', onKeyDown);
      m.remove();
      w.remove();
    };
    activeClose = closeDrawer;

    window.addEventListener('keydown', onKeyDown);
    q('#close').onclick = closeDrawer;
    m.onclick = (e) => {
      if (e.target === m) closeDrawer();
    };

    const openInSystem = async (mode) => {
      try {
        await api('/api/post/open', {
          method: 'POST',
          body: JSON.stringify({ path: p.path, mode }),
          silentProgress: true,
        });
        toast(mode === 'folder' ? '已在资源管理器中定位。' : '已调用本机默认应用打开。');
      } catch (error) {
        toast(error.message);
      }
    };
    q('#open-local').onclick = () => openInSystem('file');
    q('#open-folder').onclick = () => openInSystem('folder');
    q('#preview').onclick = () => {
      const base = (state.status && state.status.blogUrl) || 'http://localhost:1414/';
      const parts = p.path
        .replace(/^content\//, '')
        .replace(/(?:\/index)?\.md$/i, '')
        .split('/')
        .filter((part) => part !== '_index');
      if (p.slug && parts.length) parts[parts.length - 1] = p.slug;
      window.open(new URL(parts.map(encodeURIComponent).join('/') + '/', base).href, '_blank', 'noopener');
    };
    q('#copy-path').onclick = () =>
      navigator.clipboard
        .writeText(p.path)
        .then(() => toast('路径已复制。'));
    q('#trash').onclick = async () => {
      if (!confirm(`将「${p.title}」移入 .admin-trash？`)) return;
      await api('/api/post?path=' + encodeURIComponent(p.path), {
        method: 'DELETE',
      });
      closeDrawer();
      toast('已移入回收区。');
      refresh();
    };
  };
}
