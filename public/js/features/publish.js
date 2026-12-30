import { api } from '../core/api.js';
import { $, esc, toast } from '../core/dom.js';
import { state } from '../core/state.js';

let publishTracker = 0;
let publishRevision = 0;

export async function renderPublish({ page, bindCommon }) {
  const revision = ++publishRevision;
  const current = () => revision === publishRevision && state.view === 'publish';
  const s = await api('/api/publish/status');
  if (!current()) return;
  // Only a successfully mounted refresh takes over the existing polling loop.
  ++publishTracker;
  const ok = s.tokenPresent && s.remoteOk && s.workflowPresent;
  const chg = s.changes.length;
  const card = (value, label) => {
    const on = value === true;
    const className = value === false ? 'danger' : '';
    return `<div><b class="${className}" title="${label}">${label}</b><small>${on ? '已就绪' : value === false ? '未就绪' : value}</small></div>`;
  };

  const tokenUpdated = s.tokenUpdatedAt ? new Date(s.tokenUpdatedAt).toLocaleString('zh-CN') : '';
  if (state.status) state.status.changes = s.changes;
  const navBadge = $('#publish-nav-badge');
  if (navBadge) {
    navBadge.hidden = chg <= 0;
    navBadge.textContent = chg > 99 ? '99+' : String(chg);
  }
  const changeRows = s.changes.length
    ? `<div class="change-list" id="pub-change-list">${s.changes
        .map(
          (x) =>
            `<button type="button" class="change-row" data-diff-path="${esc(x.path)}" data-diff-status="${esc(x.status)}"><span class="change-status">${esc(x.status)}</span><span class="change-path">${esc(x.path)}</span><span class="change-hint">查看 Diff</span></button>`,
        )
        .join('')}</div><div class="change-diff" id="pub-diff-panel" hidden><div class="change-diff__head"><strong id="pub-diff-title"></strong><button type="button" class="btn mini" id="pub-diff-close">收起</button></div><pre class="path" id="pub-diff-body"></pre></div>`
    : '<p class="muted" style="margin:0">工作区干净</p>';

  $('#main').innerHTML =
    page(
      '发布上线',
      '',
      '<button class="btn" id="pub-refresh">刷新状态</button>',
    ) +
    `<section class="section"><div class="status">${card(ok, '状态')}${card(s.remoteOk, esc(s.allowedRemote.replace(/^https:\/\/github\.com\//, '')))}${card(s.tokenPresent, 'Token')}${card(s.systemProxyDetected ? '代理' : '直连', '网络')}${card(s.workflowPresent, 'Actions')}${card(esc(s.branch), '分支')}${card(chg + ' 项', '变更')}</div></section>` +
    `<section class="section"><h2>发布</h2><label class="field"><span>提交信息（可选）</span><input id="pub-msg" placeholder="chore: publish blog updates"></label><p class="publish-actions"><button class="btn primary" id="pub-go">发布</button> <button class="btn" id="pub-strict-check" type="button">严格校验</button> <button class="btn danger" id="pub-force">强制替换</button></p><div class="strict-check-box" id="pub-check-output" hidden></div><div class="publish-progress" id="pub-progress" role="status" aria-live="polite" aria-atomic="true" hidden><div class="publish-progress__head"><b id="pub-stage">正在准备发布</b><span id="pub-percent">0%</span></div><div class="publish-progress__track" id="pub-track" role="progressbar" aria-label="发布进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i class="publish-progress__bar" id="pub-bar"></i></div><p id="pub-detail">正在连接发布服务…</p></div></section>` +
    `<section class="section"><h2>待推送变更${chg ? ` · ${chg} 项` : ''}</h2>${changeRows}</section>` +
    `<div class="publish-setup"><section class="section feature-card"><div class="token-card__head"><h2>令牌管理</h2><span class="state-chip ${s.tokenPresent ? 'state-chip--ok' : ''}">${s.tokenPresent ? `已配置${tokenUpdated ? ` · ${esc(tokenUpdated)}` : ''}` : '未配置'}</span></div><label class="field"><span>GitHub Token</span><div class="token-input-row"><input id="pub-token" type="password" autocomplete="new-password" spellcheck="false" placeholder="粘贴新令牌（保存至本机 .token，不入库）"><button class="btn" id="pub-token-eye" type="button">显示</button></div></label><div class="token-actions"><button class="btn primary" id="pub-token-save" type="button">保存令牌</button><button class="btn" id="pub-token-verify" type="button" ${s.tokenPresent ? '' : 'disabled'}>测试连通</button><button class="btn danger" id="pub-token-delete" type="button" ${s.tokenPresent ? '' : 'disabled'}>清除令牌</button></div><p class="token-verify-result" id="pub-token-status" role="status" aria-live="polite"></p></section><section class="section feature-card"><div class="token-card__head"><h2>仓库目标</h2></div><label class="field"><span>GitHub 仓库地址</span><input id="pub-target" value="${esc(s.allowedRemote)}" placeholder="https://github.com/owner/repo.git" autocomplete="off" spellcheck="false"></label><label class="field"><span>目标分支</span><input id="pub-branch" value="${esc(s.allowedBranch || 'main')}" autocomplete="off" spellcheck="false" placeholder="main"></label><div class="token-actions"><button class="btn" id="pub-target-save" type="button">保存目标</button></div></section></div>`;

  bindCommon();

  const progressBox = $('#pub-progress');
  const mounted = () => state.view === 'publish' && $('#pub-progress') === progressBox;
  const setBusy = (busy) => {
    if (!mounted()) return;
    $('#pub-go').disabled = busy;
    $('#pub-force').disabled = busy;
    $('#pub-msg').disabled = busy;
    const strictCheckBtn = $('#pub-strict-check');
    if (strictCheckBtn) strictCheckBtn.disabled = busy;
    if (!busy) {
      $('#pub-force').dataset.armed = '';
      $('#pub-force').textContent = '强制替换';
    }
  };

  // Click any changed file to inspect its Git diff inline
  let activeDiffPath = '';
  const diffPanel = $('#pub-diff-panel');
  const diffTitle = $('#pub-diff-title');
  const diffBody = $('#pub-diff-body');
  $('#pub-diff-close')?.addEventListener?.('click', () => {
    activeDiffPath = '';
    if (diffPanel) diffPanel.hidden = true;
    (document.querySelectorAll?.('.change-row.on') || []).forEach((el) => el.classList.remove('on'));
  });
  (document.querySelectorAll?.('[data-diff-path]') || []).forEach((rowBtn) => {
    rowBtn.onclick = async () => {
      const filePath = rowBtn.dataset.diffPath;
      const status = rowBtn.dataset.diffStatus || '';
      if (activeDiffPath === filePath && diffPanel && !diffPanel.hidden) {
        activeDiffPath = '';
        diffPanel.hidden = true;
        rowBtn.classList.remove('on');
        return;
      }
      activeDiffPath = filePath;
      (document.querySelectorAll?.('.change-row.on') || []).forEach((el) => el.classList.remove('on'));
      rowBtn.classList.add('on');
      if (diffPanel && diffTitle && diffBody) {
        diffPanel.hidden = false;
        diffTitle.textContent = `${status} ${filePath}`;
        diffBody.textContent = '读取 Diff 中…';
        try {
          const res = await api('/api/git/diff?path=' + encodeURIComponent(filePath), { silentProgress: true });
          if (activeDiffPath !== filePath) return;
          diffBody.textContent = res.diff || (status.includes('?') ? '新增未跟踪文件（推送时将随本次提交纳入）。' : '暂无文本差异（可能为二进制文件或仅权限变更）。');
        } catch (error) {
          if (activeDiffPath !== filePath) return;
          diffBody.textContent = `无法读取 Diff：${error.message}`;
        }
      }
    };
  });

  // Strict pre-publish Hugo build (--gc --minify --panicOnWarning)
  const strictBtn = $('#pub-strict-check');
  const checkBox = $('#pub-check-output');
  if (strictBtn) {
    strictBtn.onclick = async () => {
      if (!mounted() || strictBtn.disabled) return;
      setBusy(true);
      strictBtn.textContent = '校验中…';
      if (checkBox) {
        checkBox.hidden = false;
        checkBox.className = 'strict-check-box';
        checkBox.innerHTML = '<span>正在执行严格构建（--gc --minify --panicOnWarning）…</span>';
      }
      try {
        const res = await api('/api/build', {
          method: 'POST',
          body: JSON.stringify({ strict: true }),
          progressLabel: '正在执行发布前严格校验',
        });
        if (!mounted()) return;
        if (checkBox) {
          checkBox.className = 'strict-check-box is-ok';
          checkBox.innerHTML = `<strong>✓ 严格校验通过（0 警告、0 报错）</strong>${res.output ? `<pre class="path">${esc(res.output.trim())}</pre>` : ''}`;
        }
        toast('严格校验通过，可以放心发布。');
      } catch (error) {
        if (!mounted()) return;
        const output = error.details?.output || error.message;
        if (checkBox) {
          checkBox.className = 'strict-check-box is-err';
          checkBox.innerHTML = `<strong>✕ 严格校验未通过</strong><pre class="path">${esc(output)}</pre>`;
        }
        toast('严格校验未通过，请先修复报错。');
      } finally {
        if (mounted()) {
          setBusy(false);
          strictBtn.textContent = '严格校验';
        }
      }
    };
  }
  $('#pub-refresh').onclick = async () => {
    const button = $('#pub-refresh');
    button.disabled = true;
    try { await renderPublish({ page, bindCommon }); }
    catch (error) { if (state.view === 'publish') toast(error.message); }
    finally { button.disabled = false; }
  };

  $('#pub-target-save').onclick = async () => {
    const remote = $('#pub-target').value.trim();
    const branch = $('#pub-branch').value.trim();
    if (!confirm(`将 LilyMap 发布目标改为 ${remote} 的 ${branch} 分支？`)) return;
    try {
      await api('/api/publish/target', { method: 'PUT', body: JSON.stringify({ remote, branch }) });
      toast('发布目标已保存到本机。');
      if (mounted()) await renderPublish({ page, bindCommon });
    } catch (error) {
      toast(error.message);
    }
  };

  $('#pub-token-save').onclick = async () => {
    const tokenInput = $('#pub-token');
    const token = tokenInput.value.trim();
    if (!token) return toast('请先输入新的认证令牌。');
    if (!confirm('替换本机的 GitHub 认证令牌？旧令牌将被覆盖。')) return;
    try {
      await api('/api/publish/token', { method: 'PUT', body: JSON.stringify({ token }) });
      tokenInput.value = '';
      toast('认证令牌已保存到本机。');
      if (mounted()) await renderPublish({ page, bindCommon });
    } catch (error) {
      tokenInput.value = '';
      toast(error.message);
    }
  };

  const tokenEye = $('#pub-token-eye');
  if (tokenEye) {
    tokenEye.onclick = () => {
      const input = $('#pub-token');
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      tokenEye.textContent = show ? '隐藏' : '显示';
    };
  }

  const tokenVerify = $('#pub-token-verify');
  if (tokenVerify) {
    tokenVerify.onclick = async () => {
      const out = $('#pub-token-status');
      tokenVerify.disabled = true;
      tokenVerify.textContent = '检测中…';
      if (out) { out.className = 'token-verify-result'; out.textContent = '正在连接 GitHub 验证令牌…'; }
      try {
        const res = await api('/api/publish/token/verify', { method: 'POST' });
        if (!mounted()) return;
        if (out) {
          out.className = `token-verify-result ${res.valid ? 'is-ok' : 'is-err'}`;
          out.textContent = res.valid ? `✓ ${res.message}` : `✕ ${res.message}`;
        }
        toast(res.valid ? res.message : `验证失败：${res.message}`);
      } catch (error) {
        if (!mounted()) return;
        if (out) { out.className = 'token-verify-result is-err'; out.textContent = `✕ ${error.message}`; }
        toast(error.message);
      } finally {
        if (mounted()) {
          tokenVerify.disabled = false;
          tokenVerify.textContent = '测试连通';
        }
      }
    };
  }

  const tokenDelete = $('#pub-token-delete');
  if (tokenDelete) {
    tokenDelete.onclick = async () => {
      if (!confirm('确定清除本机保存的 GitHub Token（.token）？')) return;
      try {
        await api('/api/publish/token', { method: 'DELETE' });
        toast('认证令牌已清除。');
        if (mounted()) await renderPublish({ page, bindCommon });
      } catch (error) {
        toast(error.message);
      }
    };
  }

  const showProgress = (job) => {
    if (!job || !mounted()) return;
    const progress = Math.max(0, Math.min(100, Number(job.progress) || 0));
    progressBox.hidden = false;
    progressBox.classList.toggle('is-complete', job.status === 'complete');
    progressBox.classList.toggle('is-failed', job.status === 'failed');
    $('#pub-stage').textContent = job.stage || '正在发布';
    $('#pub-percent').textContent = `${Math.round(progress)}%`;
    $('#pub-track').setAttribute('aria-valuenow', String(Math.round(progress)));
    $('#pub-bar').style.transform = `scaleX(${progress / 100})`;
    $('#pub-detail').textContent = job.status === 'unknown'
      ? '发布可能仍在后台继续。请刷新状态确认后再操作。'
      : job.status === 'failed'
      ? job.error || '发布未完成，请检查配置后重试。'
      : job.status === 'complete'
        ? `${job.message || '源码已推送。'} GitHub Actions 已接手线上构建。`
        : job.force
          ? '首次上线模式：完成前请不要关闭 LilyMap。'
          : `正在安全提交并同步 ${s.allowedBranch || 'main'} 分支，请不要重复点击。`;
  };

  const track = async (id) => {
    const tracker = ++publishTracker;
    const tracking = () => tracker === publishTracker && mounted();
    let failures = 0;
    while (tracking()) {
      try {
        const job = await api(`/api/publish/progress?id=${encodeURIComponent(id)}`, { silentProgress: true });
        if (!tracking()) return;
        failures = 0;
        showProgress(job);
        if (job.status !== 'running') {
          setBusy(false);
          toast(job.status === 'complete' ? '发布完成，GitHub Actions 正在构建。' : `发布失败：${job.error || '未知错误'}`);
          if (job.status === 'complete' && tracking()) {
            try { await renderPublish({ page, bindCommon }); } catch {}
          }
          return;
        }
      } catch (error) {
        if (!tracking()) return;
        if (++failures < 3) {
          await new Promise((resolve) => setTimeout(resolve, 450 * 2 ** failures));
          continue;
        }
        showProgress({
          status: 'unknown',
          progress: Number($('#pub-track').getAttribute('aria-valuenow')),
          stage: '进度暂不可用，请刷新状态',
          error: error.message,
        });
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 450));
    }
  };

  async function run(force) {
    if (!mounted() || $('#pub-go').disabled) return;
    const msg = $('#pub-msg').value.trim();
    if (force && !confirm(`这会把线上 ${s.allowedBranch || 'main'} 强制替换为当前 Hugo 源码。\n确定要继续吗？`)) return;
    if (force && $('#pub-force').dataset.armed !== '1') {
      $('#pub-force').dataset.armed = '1';
      $('#pub-force').textContent = '再次点击确认强制替换';
      return;
    }
    setBusy(true);
    showProgress({ status: 'running', progress: 1, stage: '正在连接发布服务', force });
    try {
      const job = await api('/api/publish', {
        method: 'POST',
        body: JSON.stringify({ commit: msg, force }),
        silentProgress: true,
      });
      if (!mounted()) return;
      showProgress(job);
      void track(job.id);
    } catch (error) {
      if (!mounted()) return;
      showProgress({ status: 'unknown', progress: 1, stage: '启动结果未确认，请刷新状态', error: error.message });
      toast(`启动结果未确认：${error.message}。请刷新状态确认，暂勿重复发布。`);
    }
  }

  $('#pub-go').onclick = () => run(false);
  $('#pub-force').onclick = () => run(true);
  if (s.publishJob) {
    showProgress(s.publishJob);
    if (s.publishJob.status === 'running') {
      setBusy(true);
      void track(s.publishJob.id);
    }
  }
}
