import './fixtures/chinese-interface.mjs';
import { photoWallWorkerPlugin } from './fixtures/photo-wall-worker-plugin.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { inputOf, newPart, newShot } from '../src/features/planning/plan-content.ts';

const require = createRequire(resolve('apps/desktop/package.json'));
const { Window } = require('happy-dom');
const window = new Window({ url: 'https://foliune.test' });
for (const key of ['document', 'HTMLElement', 'HTMLInputElement', 'HTMLTextAreaElement', 'Event', 'KeyboardEvent', 'ResizeObserver']) {
  Object.defineProperty(globalThis, key, { configurable: true, value: window[key] });
}
globalThis.window = window;
globalThis.requestAnimationFrame = window.requestAnimationFrame.bind(window);
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.isTauri = true;

const { createElement: h, act, StrictMode } = require('react');
const { createRoot } = require('react-dom/client');
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const bundle = await build({
  plugins: [photoWallWorkerPlugin],
  stdin: {
    contents: `export { PlanningWorkspace } from './src/features/planning/PlanningWorkspace';
      export { ToastProvider } from './src/components/ToastProvider';`,
    resolveDir: resolve('apps/desktop'),
  },
  bundle: true, platform: 'node', format: 'cjs', jsx: 'automatic', packages: 'external', write: false, loader: { '.css': 'empty' },
});
const module = { exports: {} };
new Function('require', 'module', 'exports', bundle.outputFiles[0].text)(require, module, module.exports);
const { PlanningWorkspace, ToastProvider } = module.exports;

const initial = {
  ...inputOf(), id: 'plan-1', title: '晨雾', executionDate: '2026-11-20', visualDirection: '林间散射光', styling: '灰色大衣',
  createdAt: '2026-11-11T03:00:00Z', updatedAt: '2026-11-11T03:00:00Z',
};
const photo = (id, title) => ({
  id, library: 'collection', title, originalName: `${id}.jpg`, originalPath: '/test.jpg', thumbnailPath: '/test.jpg',
  originalUrl: '/test.jpg', thumbnailUrl: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  originalAvailable: true, thumbnailAvailable: true, width: 100, height: 150, tags: [],
});
const photos = [photo('one', '山谷'), photo('two', '树林'), photo('three', '雾原')];
const snapshot = { photos, groups: [], memberships: [] };
const conflict = '记录已被修改，请重新读取后再保存';
const noop = () => {};

function button(container, label) {
  const item = [...container.querySelectorAll('button')].find((node) => node.textContent === label || node.getAttribute('aria-label') === label);
  assert.ok(item, `找不到按钮 ${label}`);
  return item;
}
const click = (item) => act(async () => { assert.equal(item.disabled, false); item.focus(); item.click(); });
const dialog = () => document.querySelector('dialog[open]');
const enter = (field, value) => act(async () => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
});

async function scenario(check) {
  let record = structuredClone(initial);
  let callbackId = 0;
  const callbacks = new Map();
  const saves = [];
  const deletes = [];
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: (_, id) => callbacks.delete(id) };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' } },
    transformCallback: (callback) => { callbacks.set(++callbackId, callback); return callbackId; },
    invoke: async (command, args) => {
      if (command === 'plugin:event|listen') {
        assert.equal(args.event, 'tauri://focus');
        assert.deepEqual(args.target, { kind: 'Window', label: 'main' });
        return args.handler;
      }
      if (command === 'plugin:event|unlisten') return;
      if (command === 'plans_list') return record ? [structuredClone(record)] : [];
      if (command === 'plans_save') {
        saves.push(args);
        assert.equal(args.id, record.id);
        if (args.expectedRevision !== record.updatedAt) throw conflict;
        record = { ...record, ...args.input, updatedAt: '2026-11-13T03:00:00Z' };
        return structuredClone(record);
      }
      if (command === 'plans_delete') {
        deletes.push(args);
        if (!record) throw '拍摄策划不存在';
        assert.equal(args.id, record.id);
        if (args.expectedRevision !== record.updatedAt) throw conflict;
        record = null;
        return { photos: [], groups: [], memberships: [] };
      }
      assert.fail(`unexpected IPC ${command}`);
    },
  };
  const focusWindow = () => act(async () => { for (const callback of callbacks.values()) callback({ event: 'tauri://focus' }); });
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  try {
    await act(async () => root.render(h(StrictMode, null, h(ToastProvider, null, h(PlanningWorkspace, {
      snapshot, photos, onSnapshot: noop, onDirtyChange: noop, onBusyChange: noop,
    })))));
    await click(container.querySelector('.plan-list-item'));
    await check({ container, saves, deletes, focusWindow, record: () => record, replace: (next) => { record = next; } });
  } finally {
    await act(async () => root.unmount());
    container.remove();
    assert.equal(dialog(), null);
    assert.equal(callbacks.size, 0);
  }
}

test('直接编辑名称，改动后显示保存，隐藏历史资料保持原值', async () => {
  await scenario(async ({ container, saves }) => {
    assert.equal([...container.querySelectorAll('button')].some((node) => node.textContent === '编辑'), false);
    assert.equal(container.querySelector('.plan-preparation'), null);
    assert.equal([...container.querySelectorAll('button')].some((node) => node.textContent === '保存策划'), false);
    assert.equal(container.querySelector('[name="title"]').value, initial.title);
    await enter(container.querySelector('[name="title"]'), '新的晨雾');
    await click(button(container, '保存策划'));
    assert.equal(saves.length, 1);
    assert.equal(saves[0].expectedRevision, initial.updatedAt);
    assert.equal(saves[0].input.visualDirection, initial.visualDirection);
    assert.equal(saves[0].input.styling, initial.styling);
    assert.equal(container.querySelector('[name="title"]').value, '新的晨雾');
    assert.equal([...container.querySelectorAll('button')].some((node) => node.textContent === '保存策划'), false);
  });
});

test('空选填项按需添加并聚焦，删空后失焦才收起', async () => {
  await scenario(async ({ container, saves }) => {
    assert.equal(container.querySelector('[data-plan-field="props"]'), null);
    await click(button(container, '道具'));
    await act(async () => { await new Promise(requestAnimationFrame); });
    const field = container.querySelector('[data-plan-field="props"] textarea');
    assert.equal(document.activeElement, field);
    await enter(field, '透明伞');
    await enter(field, '');
    assert.equal(container.querySelector('[data-plan-field="props"] textarea'), field);
    await enter(field, '旧书');
    await click(button(container, '保存策划'));
    assert.equal(saves[0].input.props, '旧书');
    await act(async () => field.focus());
    await enter(field, '');
    assert.equal(container.querySelector('[data-plan-field="props"] textarea'), field);
    await act(async () => container.querySelector('[name="title"]').focus());
    assert.equal(container.querySelector('[data-plan-field="props"]'), null);
  });
});

test('焦点回归刷新无修改内容，保留草稿原修订，冲突后可放弃并重读', async () => {
  await scenario(async ({ container, saves, focusWindow, record, replace }) => {
    const current = '2026-11-11T04:00:00Z';
    replace({ ...record(), title: 'CLI 首次更新', updatedAt: current });
    await focusWindow();
    assert.equal(container.querySelector('[name="title"]').value, 'CLI 首次更新');
    await enter(container.querySelector('[name="title"]'), '本地草稿');
    const latest = '2026-11-11T05:00:00Z';
    replace({ ...record(), title: 'CLI 后续更新', updatedAt: latest });
    await focusWindow();
    assert.equal(container.querySelector('[name="title"]').value, '本地草稿');
    await click(button(container, '保存策划'));
    assert.equal(saves[0].expectedRevision, current);
    assert.equal(record().title, 'CLI 后续更新');
    assert.equal(container.querySelector('.plan-error').textContent, conflict);
    await click(button(container, '返回策划列表'));
    await click(button(dialog(), '继续编辑'));
    assert.equal(container.querySelector('[name="title"]').value, '本地草稿');
    await click(button(container, '返回策划列表'));
    await click(button(dialog(), '放弃修改'));
    await click(container.querySelector('.plan-list-item'));
    assert.equal(container.querySelector('[name="title"]').value, 'CLI 后续更新');
    await enter(container.querySelector('[name="title"]'), '基于最新版本编辑');
    await click(button(container, '保存策划'));
    assert.equal(saves[1].expectedRevision, latest);
  });
});

test('删除确认固定标题和修订，冲突后可重新确认', async () => {
  await scenario(async ({ container, deletes, focusWindow, record, replace }) => {
    await click(button(container, '删除策划'));
    const latest = '2026-11-11T04:00:00Z';
    replace({ ...record(), title: 'CLI 改写标题', updatedAt: latest });
    await focusWindow();
    assert.match(dialog().textContent, /晨雾/);
    await click(button(dialog(), '删除策划'));
    assert.equal(deletes[0].expectedRevision, initial.updatedAt);
    assert.equal(container.querySelector('[name="title"]').value, 'CLI 改写标题');
    assert.equal(container.querySelector('.plan-error').textContent, conflict);
    await click(button(container, '删除策划'));
    assert.match(dialog().textContent, /CLI 改写标题/);
    await click(button(dialog(), '删除策划'));
    assert.equal(deletes[1].expectedRevision, latest);
    assert.equal(record(), null);
  });
});

for (const dirty of [false, true]) {
  test(`外部删除后${dirty ? '保留草稿直到显式放弃' : '停用详情操作'}`, async () => {
    await scenario(async ({ container, saves, focusWindow, replace }) => {
      if (dirty) await enter(container.querySelector('[name="title"]'), '保留这份草稿');
      replace(null);
      await focusWindow();
      assert.match(container.textContent, /拍摄策划已删除/);
      if (dirty) {
        assert.equal(container.querySelector('[name="title"]').value, '保留这份草稿');
        assert.equal(button(container, '保存策划').disabled, true);
        assert.equal(button(container, '导出长图').disabled, false);
        await click(button(container, '返回策划列表'));
        assert.doesNotMatch(dialog().textContent, /保存并返回/);
        await click(button(dialog(), '继续编辑'));
        await click(button(container, '返回策划列表'));
        await click(button(dialog(), '放弃修改'));
      } else await click(button(container, '返回策划列表'));
      assert.equal(saves.length, 0);
      assert.equal(container.querySelector('.plan-list-item'), null);
    });
  });
}

test('旧全案引用成为首组，可超过旧参考图数量并保留所有历史记录', async () => {
  await scenario(async ({ container, saves, record, replace, focusWindow }) => {
    const part = { ...newPart(), title: '林中', description: '逆光', shotList: '旧清单', lighting: '旧光线', shots: [{ ...newShot(), title: '旧镜头' }], references: Array.from({ length: 4 }, (_, index) => ({ id: `reference-${index}`, photoId: photos[index % photos.length].id, intent: `旧图注${index}` })) };
    replace({ ...record(), references: [{ id: 'overall', photoId: 'one', intent: '全案图注' }], parts: [part] });
    await focusWindow();
    assert.equal(container.querySelectorAll('.plan-board-group').length, 2);
    assert.equal(container.querySelector('.plan-board-title').value, '参考图');
    assert.equal(container.querySelectorAll('.plan-board-photo').length, 5);
    assert.doesNotMatch(container.textContent, /旧图注|旧清单|旧镜头|旧光线/);
    await enter(container.querySelector('[name="title"]'), '更新后的策划');
    await click(button(container, '保存策划'));
    assert.deepEqual(saves[0].input.references, []);
    assert.equal(saves[0].input.parts[0].references[0].intent, '全案图注');
    assert.deepEqual(saves[0].input.parts[1], part);
  });
});

test('必选日期失败后定位并关联错误，草稿保持', async () => {
  await scenario(async ({ container, saves, record, replace, focusWindow }) => {
    replace({ ...record(), executionDate: '' });
    await focusWindow();
    await enter(container.querySelector('[name="title"]'), '缺日期草稿');
    await click(button(container, '保存策划'));
    await act(async () => { await new Promise(requestAnimationFrame); });
    const field = container.querySelector('[name="executionDate"]');
    assert.equal(document.activeElement, field);
    assert.equal(field.getAttribute('aria-invalid'), 'true');
    assert.equal(document.getElementById(field.getAttribute('aria-describedby')).textContent, '请选择有效的执行日期。');
    assert.equal(saves.length, 0);
    assert.equal(container.querySelector('[name="title"]').value, '缺日期草稿');
  });
});

test('分组选片支持批量选择、取消和键盘排序，保存后顺序保持', async () => {
  await scenario(async ({ container, saves }) => {
    await click(button(container, '添加第一组照片'));
    const group = container.querySelector('.plan-board-group');
    await enter(group.querySelector('.plan-board-title'), '林中参考');
    const picker = async () => {
      await click(button(group, '添加照片'));
      const modal = dialog();
      await click(button(modal, '收藏'));
      await click(modal.querySelector('.photo-picker-album'));
      return modal;
    };
    const cancelled = await picker();
    await click(button(cancelled, '选择 树林'));
    await click(button(cancelled, '选择 山谷'));
    await click(button(cancelled, '取消'));
    assert.equal(dialog(), null);
    assert.equal(group.querySelectorAll('.plan-board-photo').length, 0);
    const select = await picker();
    for (const name of ['树林', '山谷', '雾原']) await click(button(select, `选择 ${name}`));
    await click(button(select, '确认选择'));
    assert.equal(group.querySelectorAll('.plan-board-photo').length, 3);
    const second = group.querySelectorAll('.plan-board-view')[1];
    await act(async () => second.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', altKey: true, bubbles: true, cancelable: true })));
    await click(button(container, '保存策划'));
    assert.deepEqual(saves[0].input.parts[0].references.map(({ photoId }) => photoId), ['one', 'two', 'three']);
    await click(button(container, '返回策划列表'));
    await click(container.querySelector('.plan-list-item'));
    assert.deepEqual([...container.querySelectorAll('.plan-board-view')].map((node) => node.getAttribute('aria-label')), ['查看 山谷', '查看 树林', '查看 雾原']);
  });
});
