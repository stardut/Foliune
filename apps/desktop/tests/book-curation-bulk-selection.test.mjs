import './fixtures/chinese-interface.mjs';
import { photoWallWorkerPlugin } from './fixtures/photo-wall-worker-plugin.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const require = createRequire(resolve('apps/desktop/package.json'));
const { Window } = require('happy-dom');
const window = new Window({ url: 'https://foliune.test' });
for (const key of ['window', 'document', 'HTMLElement', 'HTMLDialogElement', 'Element', 'Node', 'Event', 'MouseEvent', 'KeyboardEvent', 'ResizeObserver', 'IntersectionObserver']) {
  Object.defineProperty(globalThis, key, { configurable: true, value: key === 'window' ? window : key === 'document' ? window.document : window[key] });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };

const { createElement: h, act, useState } = require('react');
const { createRoot } = require('react-dom/client');
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const bundle = await build({
  stdin: {
    contents: `export { BookPool } from './apps/desktop/src/features/books/BookPool';
      export { CurationWorkspace } from './apps/desktop/src/features/CurationWorkspace';
      export { ToastProvider } from './apps/desktop/src/components/ToastProvider';`,
    resolveDir: process.cwd(),
  },
  bundle: true, platform: 'node', format: 'cjs', jsx: 'automatic', packages: 'external',
  write: false, logLevel: 'silent', loader: { '.css': 'empty' }, plugins: [photoWallWorkerPlugin],
});
const module = { exports: {} };
new Function('require', 'module', 'exports', bundle.outputFiles[0].text)(require, module, module.exports);
const { BookPool, CurationWorkspace, ToastProvider } = module.exports;
const thumbnailUrl = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const photo = (id) => ({
  id, library: 'collection', title: id, originalName: `${id}.jpg`,
  originalAvailable: true, thumbnailAvailable: true, originalUrl: thumbnailUrl, thumbnailUrl,
  width: 16, height: 12, tags: [],
});
const photos = Array.from({ length: 63 }, (_, index) => photo(`match-${index + 1}`));
const snapshotOf = photos => ({
  photos,
  groups: ['collection', 'work'].map(library => ({ id: `${library}-album`, library, name: `${library}-album`, description: '', capacity: null, createdAt: '' })),
  memberships: photos.map((item, position) => ({ groupId: `${item.library}-album`, photoId: item.id, status: 'active', position })),
});

async function scenario(Component, props, run) {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const button = (text) => [...document.querySelectorAll('button')].find((item) => item.textContent === text);
  const click = async (target) => {
    const element = typeof target === 'string' ? button(target) : target;
    assert.ok(element, `存在操作 ${target}`);
    assert.equal(Boolean(element.disabled), false);
    await act(async () => element.click());
  };
  try {
    await act(async () => root.render(h(ToastProvider, null, h(Component, props))));
    await run({ container, button, click });
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
}

test('照片池全选跨页追加筛选结果，保留原选片顺序与分组，清除跨筛选', async () => {
  const changed = [];
  const allPhotos = [...photos, photo('outside'), photo('unselected')];
  function Pool() {
    const [pool, setPool] = useState([
      { id: 'first', title: '', photoIds: ['match-2', 'outside'] },
      { id: 'second', title: '第二组', photoIds: ['match-5'] },
    ]);
    return h(BookPool, { pool, snapshot: snapshotOf(allPhotos), photos: allPhotos, busy: false,
      onSnapshot() {}, onBusyChange() {}, onChange(next) { changed.push(next); setPool(next); } });
  }
  await scenario(Pool, {}, async ({ button, click }) => {
    await click('添加照片');
    await click('收藏');
    await click([...document.querySelectorAll('.photo-picker-album')].find(item => item.querySelector('.photo-picker-album-name')?.textContent === 'collection-album'));
    const query = document.querySelector('[aria-label="搜索当前相簿照片"]');
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(query, 'match');
      query.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click('全选');
    assert.match(document.querySelector('.photo-picker-selection [role="status"]').textContent, /已选 64 张/);
    assert.equal(button('全选').disabled, true);
    await click('下一页');
    assert.equal(document.querySelectorAll('.photo-picker-item[aria-pressed="true"]').length, 3);
    assert.deepEqual(changed, []);
    await click('确认选择');
    assert.deepEqual(changed.at(-1).map((group) => group.photoIds), [
      ['match-2', 'outside', ...photos.map(({ id }) => id).filter((id) => !['match-2', 'match-5'].includes(id))],
      ['match-5'],
    ]);
    await click('添加照片');
    await click('取消全选');
    assert.match(document.querySelector('.photo-picker-selection [role="status"]').textContent, /已选 0 张/);
    await click('确认选择');
    assert.deepEqual(changed.at(-1).map((group) => group.photoIds), [[], []]);
  });
});

test('照片池键盘跨组移动及自由坐标互不改写业务顺序', async () => {
  let current;
  const selectedPhotos = photos.slice(0, 3);
  function Pool() {
    const [pool, setPool] = useState([
      { id: 'first', title: '第一组', photoIds: ['match-1', 'match-2'] },
      { id: 'second', title: '第二组', photoIds: ['match-3'] },
    ]);
    current = pool;
    return h(BookPool, { pool, snapshot: snapshotOf(selectedPhotos), photos: selectedPhotos, busy: false,
      onSnapshot() {}, onBusyChange() {}, onChange: setPool });
  }
  await scenario(Pool, {}, async ({ container, click }) => {
    const first = container.querySelector('[data-book-pool-photo="match-1"]');
    await act(async () => first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, shiftKey: true, bubbles: true })));
    assert.deepEqual(current.map((group) => group.photoIds), [['match-2'], ['match-3', 'match-1']]);
    await click('自由');
    const grip = container.querySelector('[aria-label="移动分组"]');
    await act(async () => grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
    assert.equal(current[0].x, 20);
    assert.deepEqual(current.map((group) => group.id), ['first', 'second']);
    assert.deepEqual(current.map((group) => group.photoIds), [['match-2'], ['match-3', 'match-1']]);
    await click('整理');
    assert.equal(current[0].x, 0);
    assert.equal(current[0].y, 0);
    await click('顺序');
    assert.deepEqual(current.map((group) => group.id), ['first', 'second']);
  });
});

test('取舍批量保留跨页，容量与确认门槛继续生效', async () => {
  const committed = [];
  const draft = {
    id: 'draft', groupId: 'album', groupName: '候选', capacity: 62, candidates: photos,
    activeIds: ['match-1'], pendingIds: photos.slice(1).map(({ id }) => id), failures: [],
  };
  await scenario(CurationWorkspace, {
    draft, onCancel: async () => {}, onCommit: async (ids) => committed.push(ids),
  }, async ({ container, button, click }) => {
    assert.equal(button('查看变更').disabled, true);
    await click('下一页');
    await click('全部不保留');
    assert.equal(container.querySelectorAll('.candidate-keep input:checked').length, 0);
    await click('上一页');
    assert.equal(container.querySelectorAll('.candidate-keep input:checked').length, 0);
    await click('全部保留');
    assert.equal(container.querySelectorAll('.candidate-keep input:checked').length, 60);
    await click('下一页');
    assert.equal(container.querySelectorAll('.candidate-keep input:checked').length, 3);
    assert.equal(button('查看变更').disabled, true);
    assert.deepEqual(committed, []);

    await click('全部不保留');
    await click('查看变更');
    assert.equal(button('全部保留'), undefined);
    assert.match(container.querySelector('.curation-summary').textContent, /从当前相簿废弃/);
    assert.deepEqual(committed, []);
    await click('确认并保存');
    assert.deepEqual(committed, [[]]);
  });
});
