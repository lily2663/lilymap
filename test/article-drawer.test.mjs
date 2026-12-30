import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function makeElement(tagName) {
  const byId = new Map();
  const byAttr = [];
  const el = {
    tagName: tagName.toUpperCase(),
    className: '',
    isConnected: false,
    disabled: false,
    value: '',
    checked: false,
    dataset: {},
    classList: { toggle() {}, add() {}, remove() {} },
    addEventListener() {},
    click() { if (typeof this.onclick === 'function') this.onclick(); },
    remove() {
      this.isConnected = false;
      for (const child of byId.values()) child.isConnected = false;
      if (this._parent) {
        const idx = this._parent.children.indexOf(this);
        if (idx >= 0) this._parent.children.splice(idx, 1);
      }
    },
    querySelector(selector) {
      if (selector.startsWith('#')) {
        const key = selector.slice(1);
        if (byId.has(key)) return byId.get(key);
        for (const child of byId.values()) {
          const found = child.querySelector?.(selector);
          if (found) return found;
        }
        return null;
      }
      return null;
    },
    querySelectorAll(selector) {
      if (selector === '.tabs button' || selector === '[data-tab]') return byAttr;
      return [];
    },
  };

  let html = '';
  Object.defineProperty(el, 'innerHTML', {
    get: () => html,
    set: (value) => {
      html = String(value);
      byId.clear();
      byAttr.length = 0;
      for (const match of html.matchAll(/<([a-z0-9-]+)([^>]*)>/gi)) {
        const tag = match[1];
        const attrs = match[2];
        const idMatch = attrs.match(/\bid="([^"]+)"/);
        const tabMatch = attrs.match(/\bdata-tab="([^"]+)"/);
        if (idMatch) {
          const child = makeElement(tag);
          child.id = idMatch[1];
          child.isConnected = true;
          const valMatch = attrs.match(/\bvalue="([^"]*)"/);
          if (valMatch) child.value = valMatch[1];
          byId.set(child.id, child);
        } else if (tabMatch) {
          const child = makeElement(tag);
          child.dataset.tab = tabMatch[1];
          child.isConnected = true;
          byAttr.push(child);
        }
      }
      const textareaMatch = html.match(/<textarea[^>]*id="raw"[^>]*>([\s\S]*?)<\/textarea>/i);
      if (textareaMatch && byId.has('raw')) {
        byId.get('raw').value = textareaMatch[1];
      }
    },
  });
  return el;
}

function createDrawerHarness() {
  const requests = [];
  const notices = [];
  const keyListeners = new Set();
  const bodyChildren = [];
  const body = {
    children: bodyChildren,
    append(...nodes) {
      for (const n of nodes) {
        n._parent = body;
        n.isConnected = true;
        bodyChildren.push(n);
      }
    },
  };

  const fixture = {
    requests,
    notices,
    keyListeners,
    bodyChildren,
    api: async () => { throw new Error('Unexpected API call'); },
    dispatchKey(event) {
      for (const listener of [...keyListeners]) listener(event);
    },
  };

  const source = fs.readFileSync(new URL('../public/js/features/article-drawer.js', import.meta.url), 'utf8')
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\r?\n/gm, '')
    .replace(/^export /gm, '');

  const context = {
    state: { status: { blogUrl: 'http://localhost:1414/', protectionManagementEnabled: true } },
    api: (...args) => { requests.push(args); return fixture.api(...args); },
    ApiError: class ApiError extends Error {},
    trackedFetch: async () => ({ ok: true, json: async () => ({}) }),
    esc: (v) => String(v ?? ''),
    toast: (m) => notices.push(m),
    collectMetaChanges: () => ({}),
    descriptionFields: () => '',
    metaSnapshot: (p) => ({ title: p.title }),
    refreshDescriptionHint: () => {},
    refreshShareImageHint: () => {},
    document: {
      body,
      createElement: (tag) => makeElement(tag),
      querySelector: () => { throw new Error('Drawer must not use global document.querySelector'); },
    },
    window: {
      addEventListener: (type, fn) => { if (type === 'keydown') keyListeners.add(fn); },
      removeEventListener: (type, fn) => { if (type === 'keydown') keyListeners.delete(fn); },
      open: () => {},
    },
    confirm: () => true,
    URL,
  };

  vm.runInNewContext(`${source}\nglobalThis.createArticleDrawer = createArticleDrawer;`, context, {
    filename: 'article-drawer.js',
  });
  fixture.openArticle = context.createArticleDrawer({ refresh: async () => {} });
  return fixture;
}

const samplePost = (title, version = 'v1') => ({
  raw: `---\ntitle: ${title}\n---\nHello`,
  version,
  article: {
    path: `content/posts/${title}/index.md`,
    title,
    slug: title,
    date: '2026-01-01',
    tags: [],
    kind: 'bundle',
    directory: `content/posts/${title}`,
    draft: false,
    protected: false,
  },
});

test('article-drawer: concurrent openArticle calls mount only one drawer and do not leak keydown listeners', async () => {
  const h = createDrawerHarness();
  const firstReq = deferred();
  const secondReq = deferred();
  let calls = 0;
  h.api = () => (++calls === 1 ? firstReq.promise : secondReq.promise);

  const p1 = h.openArticle('content/posts/first/index.md');
  const p2 = h.openArticle('content/posts/second/index.md');

  secondReq.resolve(samplePost('second'));
  await p2;
  firstReq.resolve(samplePost('first'));
  await p1;

  // Exactly one mask + one drawer section
  assert.equal(h.bodyChildren.length, 2);
  assert.equal(h.keyListeners.size, 1);

  // Opening another article closes the existing drawer cleanly
  h.api = async () => samplePost('third');
  await h.openArticle('content/posts/third/index.md');
  assert.equal(h.bodyChildren.length, 2);
  assert.equal(h.keyListeners.size, 1);
});

test('article-drawer: ignores Escape and Ctrl+S during IME composition or with Alt key, and serializes #save-raw', async () => {
  const h = createDrawerHarness();
  const putReq = deferred();
  h.api = (url, options) => {
    if (!options || options.method === 'GET') return Promise.resolve(samplePost('alpha', 'v1'));
    if (options.method === 'PUT') return putReq.promise;
    throw new Error(`Unexpected call: ${url}`);
  };

  await h.openArticle('content/posts/alpha/index.md');
  assert.equal(h.bodyChildren.length, 2);
  const drawer = h.bodyChildren[1];

  // Switch to source tab
  const sourceTab = drawer.querySelectorAll('[data-tab]').find((b) => b.dataset.tab === 'source');
  sourceTab.click();

  // Escape while composing or with altKey must NOT close the drawer
  h.dispatchKey({ key: 'Escape', isComposing: true, altKey: false });
  h.dispatchKey({ key: 'Escape', isComposing: false, altKey: true });
  assert.equal(h.bodyChildren.length, 2);
  assert.equal(h.keyListeners.size, 1);

  // Ctrl+S while composing or with altKey must NOT trigger save
  let prevented = 0;
  h.dispatchKey({ key: 's', ctrlKey: true, isComposing: true, altKey: false, preventDefault: () => { prevented++; } });
  h.dispatchKey({ key: 's', ctrlKey: true, isComposing: false, altKey: true, preventDefault: () => { prevented++; } });
  assert.equal(prevented, 0);
  assert.equal(h.requests.filter(([, o]) => o?.method === 'PUT').length, 0);

  // Double Ctrl+S triggers only ONE PUT while in flight
  h.dispatchKey({ key: 's', ctrlKey: true, isComposing: false, altKey: false, preventDefault: () => { prevented++; } });
  h.dispatchKey({ key: 's', ctrlKey: true, isComposing: false, altKey: false, preventDefault: () => { prevented++; } });
  assert.equal(prevented, 2);
  assert.equal(h.requests.filter(([, o]) => o?.method === 'PUT').length, 1);
  assert.equal(drawer.querySelector('#save-raw').disabled, true);

  putReq.resolve({ ok: true, version: 'v2', article: samplePost('alpha', 'v2').article });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(drawer.querySelector('#save-raw').disabled, false);

  // Plain Escape closes drawer and removes keydown listener
  h.dispatchKey({ key: 'Escape', isComposing: false, altKey: false });
  assert.equal(h.bodyChildren.length, 0);
  assert.equal(h.keyListeners.size, 0);
});
