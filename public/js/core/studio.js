import { esc } from './dom.js';

export function studioOverview(posts, status, row) {
  const drafts = posts.filter((post) => post.draft).length;
  const changes = status.changes?.length || 0;
  const lan = status.blogLanUrl || status.preview?.lanUrl || '';
  const preview = status.blogUrl || 'http://localhost:1414/';
  return `<section class="studio-metrics" aria-label="站点状态">
    <button type="button" class="studio-metric" data-go="articles">
      <span>文章</span>
      <strong>${posts.length}<small>篇</small></strong>
    </button>
    <button type="button" class="studio-metric" data-go="articles">
      <span>草稿</span>
      <strong>${drafts}<small>篇</small></strong>
    </button>
    <button type="button" class="studio-metric" data-go="publish">
      <span>未提交变更</span>
      <strong>${changes}<small>项</small></strong>
    </button>
    <div class="studio-metric studio-runtime">
      <span>本地预览</span>
      <strong><i class="studio-dot ${status.blogRunning ? 'is-live' : ''}"></i>${status.blogRunning ? '运行中' : '未运行'}</strong>
      <small>${esc(status.branch || 'main')} · ${esc(preview.replace(/^https?:\/\//, '').replace(/\/$/, ''))}${lan ? ` · <button type="button" class="studio-link-btn" id="copy-lan">复制手机地址</button>` : ''}</small>
    </div>
  </section>
  <section class="section studio-recent">
    <div class="studio-section-head">
      <h2>最近文章</h2>
      <button class="btn" data-go="articles">全部文章 ↗</button>
    </div>
    <div class="list">${posts.slice(0, 8).map(row).join('') || '<div class="empty">暂无文章</div>'}</div>
  </section>`;
}
