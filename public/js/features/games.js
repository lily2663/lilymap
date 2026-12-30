import { api } from '../core/api.js';
import { $, esc, toast } from '../core/dom.js';
import { state } from '../core/state.js';

export async function renderGames({ page, bindCommon, refreshStatus }) {
  if (!state.gamesData) {
    try {
      state.gamesData = await api('/api/games');
    } catch (error) {
      $('#main').innerHTML =
        page('小游戏', '') +
        `<div class="empty">${esc(error.message)}。请确认 LilyMap 后端已重启。</div>`;
      bindCommon();
      return;
    }
  }
  drawGames({ page, bindCommon, refreshStatus });
}

function drawGames({ page, bindCommon, refreshStatus }) {
  const data = state.gamesData;
  const entries = data.games;

  const field = (index, key, label, placeholder, required = false) =>
    `<label class="field"><span>${label}</span><input data-game-index="${index}" data-game-field="${key}" type="text" value="${esc(entries[index][key] || '')}" placeholder="${esc(placeholder)}" ${required ? 'required' : ''}></label>`;

  $('#main').innerHTML =
    page(
      '小游戏',
      '',
      `<button class="btn" id="game-preview" type="button">预览小游戏 ↗</button><button class="btn" id="game-add" type="button">＋ 添加游戏</button><button class="btn primary" id="game-save" type="button" ${state.gamesDirty ? '' : 'disabled'}>保存更改</button>`,
    ) +
    `<section class="section"><div class="friend-editor-list">${
      entries
        .map((entry, index) => {
          const isIframe = entry.type === 'iframe';
          return `<div class="friend-editor-card">
            <div class="friend-editor-head">
              <strong>${esc(entry.name || `新游戏 ${index + 1}`)}</strong>
              <div class="friend-editor-actions">
                <button class="btn" type="button" data-game-move="${index}" data-offset="-1" aria-label="上移" ${index === 0 ? 'disabled' : ''}>↑</button>
                <button class="btn" type="button" data-game-move="${index}" data-offset="1" aria-label="下移" ${index === entries.length - 1 ? 'disabled' : ''}>↓</button>
                <button class="btn danger" type="button" data-game-delete="${index}">删除</button>
              </div>
            </div>
            <div class="friend-editor-fields">
              ${field(index, 'name', '名称', '例如：拉海洛方块', true)}
              ${field(index, 'id', '标识 ID', '字母/数字/连字符，如 tetris', true)}
              <label class="field"><span>类型</span>
                <select data-game-index="${index}" data-game-field="type">
                  <option value="iframe" ${isIframe ? 'selected' : ''}>网页嵌入 (iframe)</option>
                  <option value="native" ${!isIframe ? 'selected' : ''}>内置原生模块 (native)</option>
                </select>
              </label>
              ${field(index, 'icon', '图标路径（可选）', '/assets/games/.../icon.png')}
              ${isIframe ? field(index, 'url', '嵌入地址', '/games/demo.html 或 https://...', true) : ''}
              ${field(index, 'bgmUrl', 'BGM 路径（可选）', '/assets/audio/world-in-blocks.mp3')}
              ${field(index, 'bgmName', 'BGM 名称（可选）', '方块的世界')}
            </div>
          </div>`;
        })
        .join('') || '<div class="empty">暂无小游戏配置</div>'
    }</div></section>`;

  $('#game-preview').onclick = () =>
    window.open(`${state.status?.blogUrl || 'http://localhost:1414'}/games/`, '_blank', 'noopener');

  $('#game-add').onclick = () => {
    entries.push({
      id: `game-${Date.now().toString(36).slice(-4)}`,
      name: '',
      type: 'iframe',
      url: '',
      icon: '',
      bgmUrl: '',
      bgmName: '',
    });
    state.gamesDirty = true;
    drawGames({ page, bindCommon, refreshStatus });
    document.querySelector(`[data-game-index="${entries.length - 1}"][data-game-field="name"]`)?.focus();
  };

  $('#game-save').onclick = async () => {
    if (entries.some((entry) => !String(entry.name || '').trim() || !String(entry.id || '').trim())) {
      return toast('每个小游戏都需要填写名称和标识 ID。');
    }
    const button = $('#game-save');
    button.disabled = true;
    try {
      state.gamesData = await api('/api/games', {
        method: 'PUT',
        body: JSON.stringify({ version: data.version, games: entries }),
        progressLabel: '正在保存小游戏配置',
      });
      state.gamesDirty = false;
      toast('小游戏配置已保存，博客预览将在构建后更新。');
      drawGames({ page, bindCommon, refreshStatus });
      await refreshStatus?.();
    } catch (error) {
      button.disabled = false;
      toast(error.message);
    }
  };

  document.querySelectorAll('[data-game-index]').forEach((control) => {
    const handler = () => {
      const idx = Number(control.dataset.gameIndex);
      const key = control.dataset.gameField;
      entries[idx][key] = control.value;
      if (key === 'type' && control.value === 'native') {
        entries[idx].url = '';
      }
      state.gamesDirty = true;
      $('#game-save').disabled = false;
      if (key === 'name') {
        control.closest('.friend-editor-card').querySelector('strong').textContent = control.value || `新游戏 ${idx + 1}`;
      }
      if (key === 'type') drawGames({ page, bindCommon, refreshStatus });
    };
    if (control.tagName === 'SELECT') control.onchange = handler;
    else control.oninput = handler;
  });

  document.querySelectorAll('[data-game-move]').forEach((button) => {
    button.onclick = () => {
      const index = Number(button.dataset.gameMove);
      const next = index + Number(button.dataset.offset);
      if (next < 0 || next >= entries.length) return;
      [entries[index], entries[next]] = [entries[next], entries[index]];
      state.gamesDirty = true;
      drawGames({ page, bindCommon, refreshStatus });
    };
  });

  document.querySelectorAll('[data-game-delete]').forEach((button) => {
    button.onclick = () => {
      const index = Number(button.dataset.gameDelete);
      if (!confirm(`移除小游戏「${entries[index].name || entries[index].id || '未命名'}」？保存后生效。`)) return;
      entries.splice(index, 1);
      state.gamesDirty = true;
      drawGames({ page, bindCommon, refreshStatus });
    };
  });

  bindCommon();
}
