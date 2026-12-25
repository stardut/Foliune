import './fixtures/chinese-interface.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { renderPlanJpegs } from '../src/features/planning/plan-export.ts';
import { planExportBlocks } from '../src/features/planning/plan-export-content.ts';
import { inputOf, newPart, newShot } from '../src/features/planning/plan-content.ts';

function setup({ dimensions = {}, decodeFailsAt = 0, bytes = 3, drawFails = false, encodeFails = false, encodedType = 'image/jpeg' } = {}) {
  const texts = []; const draws = []; const loads = []; const pages = []; const canvases = []; const encodings = [];
  let active = 0; let peak = 0; let decoded = 0;
  const context = {
    font: '',
    measureText(text) { const size = Number(this.font.match(/(\d+)px/)?.[1] ?? 40); return { width: Array.from(text).reduce((sum, character) => sum + size * (/\p{Script=Han}/u.test(character) ? 1 : 0.56), 0) }; },
    fillRect(x, y, width, height) { if (x === 0 && y === 0) pages.push({ width, height, color: this.fillStyle }); },
    roundRect() { assert.fail('白纸不绘制圆角卡片'); }, stroke() { assert.fail('白纸不描边'); },
    fillText(text, x, y) { texts.push({ text, x, y, font: this.font, width: this.measureText(text).width, page: pages.length }); },
    drawImage(image, x, y, width, height) { if (drawFails) throw new Error('draw failed'); draws.push({ src: image.src, x, y, width, height, page: pages.length }); },
  };
  const canvas = { width: 0, height: 0, getContext: () => context, toBlob(done, type, quality) { encodings.push({ type, quality }); done(encodeFails ? null : { type: encodedType, size: typeof bytes === 'function' ? bytes(this.height) : bytes, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }); } };
  class ImageMock {
    naturalWidth = 100; naturalHeight = 50; value = '';
    set src(value) { if (!this.value && value) { active++; loads.push(value); peak = Math.max(peak, active); [this.naturalWidth, this.naturalHeight] = dimensions[value] ?? [100, 50]; } if (this.value && !value) active--; this.value = value; }
    get src() { return this.value; }
    async decode() { assert.equal(this.crossOrigin, 'anonymous'); if (++decoded === decodeFailsAt) throw new Error('decode failed'); }
  }
  const oldDocument = globalThis.document; const oldImage = globalThis.Image;
  globalThis.document = { fonts: { ready: Promise.resolve() }, createElement: () => { canvases.push(canvas); return canvas; } }; globalThis.Image = ImageMock;
  return { texts, draws, loads, pages, canvas, encodings, peak: () => peak, active: () => active, restore() { globalThis.document = oldDocument; globalThis.Image = oldImage; } };
}
function fixture() {
  const plan = inputOf(); plan.title = '午后拍摄';
  const part = newPart(); part.title = '窗边'; part.description = '柔和的窗边肖像';
  part.references = ['a', 'b'].map((id) => ({ id, photoId: id, intent: '不输出逐图文字' })); part.shots = [Object.assign(newShot(), { title: '不输出历史镜头' })]; plan.parts = [part];
  const photos = ['a', 'b', 'c', 'd'].map((id) => ({ id, title: id, originalName: `${id}.jpg`, originalUrl: id, originalAvailable: true }));
  return { plan, photos };
}
async function collect(plan, photos) { const result = []; for await (const page of renderPlanJpegs(plan, photos)) result.push(page); return result; }
function assertReleased(env) { assert.ok(env.peak() <= 1); assert.equal(env.active(), 0); assert.equal(env.canvas.width, 0); assert.equal(env.canvas.height, 0); }
function assertGeometry(env) {
  for (const page of env.pages) { assert.equal(page.width, 828); assert.equal(page.color, '#f9f8f5'); assert.ok(page.height <= 32768); assert.ok(page.width * page.height <= 40_000_000); }
  const items = [...env.texts, ...env.draws].map((item) => ({ ...item, height: 'font' in item ? Number(item.font.match(/(\d+)px/)[1]) : item.height }));
  for (const item of items) { assert.ok(item.x >= 64 - 1e-8); assert.ok(item.x + item.width <= 764 + 1e-8); assert.ok(item.y >= 64); assert.ok(item.y + item.height <= env.pages[item.page - 1].height - 64 + 1e-8); }
  for (const [index, item] of items.entries()) for (const other of items.slice(index + 1)) if (item.page === other.page) assert.ok(item.x + item.width <= other.x + 1e-8 || other.x + other.width <= item.x + 1e-8 || item.y + item.height <= other.y + 1e-8 || other.y + other.height <= item.y + 1e-8, `不重叠: ${item.text ?? item.src}/${other.text ?? other.src}`);
}

test('compact paper contains only the brief, numbered groups and optional group notes', async () => {
  const env = setup();
  try {
    const { plan, photos } = fixture(); Object.assign(plan, { executionDate: '2026-12-25', shootDate: '15:00–17:00', location: '公园', styling: '白衬衫', props: '透明伞', equipment: '85mm', packReminder: '旧提醒', preparation: '旧准备', concept: '旧主题' });
    const original = structuredClone(plan);
    const result = await collect(plan, photos);
    assert.deepEqual(result, [{ bytes: new Uint8Array([1, 2, 3]), index: 1, multiple: false }]);
    assert.deepEqual(env.texts.map((item) => item.text), ['午后拍摄', '2026-12-25   ·   15:00–17:00', '公园', '妆造服装', '白衬衫', '道具', '透明伞', '镜头', '85mm', '01', '窗边', '柔和的窗边肖像']);
    assert.deepEqual(env.encodings, [{ type: 'image/jpeg', quality: 0.66 }]);
    assert.match(env.texts[0].font, /600 62px Georgia, "Songti SC"/);
    assert.match(env.texts.find((item) => item.text === '01').font, /^italic 400 30px Georgia/);
    assert.equal(env.texts.find((item) => item.text === '窗边').x, env.texts.find((item) => item.text === '柔和的窗边肖像').x);
    const values = env.texts.filter((item) => ['白衬衫', '透明伞', '85mm'].includes(item.text));
    assert.ok(values.every((item) => item.x === 234));
    assert.ok(env.draws[0].y * 390 / 828 >= 350 && env.draws[0].y * 390 / 828 < 390, '手机首屏为基础信息留白并展示照片');
    assert.deepEqual(plan, original); assert.deepEqual(env.loads, ['a', 'b', 'a', 'b']); assertGeometry(env); assertReleased(env);
  } finally { env.restore(); }
});

test('empty fields and repeated date/time do not produce extra metadata', () => {
  const { plan } = fixture(); plan.executionDate = '2026-12-25'; plan.shootDate = plan.executionDate;
  assert.deepEqual(planExportBlocks(plan).filter((block) => block.kind === 'text').map((block) => block.value), ['午后拍摄', '2026-12-25']);
  plan.parts[0].title = ' '; assert.equal(planExportBlocks(plan).at(-1).number, '01'); assert.equal(planExportBlocks(plan).at(-1).title, '');
});

for (const order of [['a', 'b', 'c', 'd'], ['b', 'c', 'a', 'd'], ['b', 'a', 'c']]) test(`mixed orientations keep saved order and complete composition: ${order}`, async () => {
  const dimensions = { a: [1800, 1200], b: [1000, 1600], c: [1200, 1200], d: [2100, 900] };
  const env = setup({ dimensions });
  try {
    const { plan, photos } = fixture(); plan.parts[0].references = order.map((id) => ({ id, photoId: id, intent: '' }));
    await collect(plan, photos); assert.deepEqual(env.draws.map((draw) => draw.src), order);
    for (const draw of env.draws) {
      const [width, height] = dimensions[draw.src]; assert.ok(Math.abs(draw.width / draw.height - width / height) < 1e-10);
      assert.ok(draw.height <= 650); if (width > height) assert.equal(draw.width, 700);
    }
    const portrait = env.draws.find((draw) => draw.src === 'b'); const square = env.draws.find((draw) => draw.src === 'c');
    if (order.indexOf('c') === order.indexOf('b') + 1) { assert.equal(portrait.y, square.y); assert.equal(portrait.height, square.height); assert.equal(portrait.x, 64); assert.equal(square.x, portrait.x + portrait.width + 26); assert.ok(Math.abs(square.x + square.width - 764) < 1e-8); }
    else { assert.equal(portrait.x + portrait.width / 2, 414); assert.equal(square.x + square.width / 2, 414); }
    assertGeometry(env); assertReleased(env);
  } finally { env.restore(); }
});

test('a lone narrow portrait is centered and never stretched', async () => {
  const env = setup({ dimensions: { a: [100, 2400] } });
  try { const { plan, photos } = fixture(); plan.parts[0].references.length = 1; await collect(plan, photos); const [draw] = env.draws; assert.equal(draw.height, 650); assert.equal(draw.width, 650 / 24); assert.equal(draw.x, 414 - draw.width / 2); assertGeometry(env); assertReleased(env); } finally { env.restore(); }
});

test('long titles, metadata and notes wrap without losing text', async () => {
  const env = setup();
  try {
    const { plan, photos } = fixture(); plan.title = '完整标题'.repeat(35); plan.location = '完整地址'.repeat(30); plan.styling = '亚麻衬衫与自然妆造'.repeat(18); plan.equipment = '85mm、50mm、35mm'.repeat(12); plan.parts[0].description = '完整备注\n第二行\n' + '不丢内容'.repeat(60);
    await collect(plan, photos); const printed = env.texts.map((entry) => entry.text).join('').replace(/\s/g, '');
    for (const value of [plan.title, plan.location, plan.styling, plan.equipment, plan.parts[0].description]) assert.ok(printed.includes(value.replace(/\s/g, '')));
    assert.equal(env.texts.filter((entry) => entry.text === '妆造服装').length, 1);
    const detailLines = env.texts.filter((entry) => /亚麻|85mm|50mm|35mm/.test(entry.text));
    assert.ok(detailLines.length > 3); assert.ok(detailLines.every((entry) => entry.x === 234));
    assertGeometry(env); assertReleased(env);
  } finally { env.restore(); }
});

test('size pagination moves entire groups, and an oversized single group continues by intact rows', async () => {
  for (const singleGroup of [false, true]) {
    const env = setup({ dimensions: { a: [1200, 1200] } });
    try {
      const { plan, photos } = fixture();
      const group = (index, count) => Object.assign(newPart(), { title: `分组${index}`, references: Array.from({ length: count }, (_, n) => ({ id: `${index}-${n}`, photoId: 'a', intent: '' })) });
      plan.parts = singleGroup ? [group(1, 180)] : [group(1, 90), group(2, 90)];
      const result = await collect(plan, photos); assert.ok(result.length > 1); assert.ok(result.every((page, index) => page.index === index + 1 && page.multiple));
      assert.equal(env.draws.length, 180);
      if (!singleGroup) { const second = env.texts.find((entry) => entry.text === '分组2'); assert.equal(second.page, 2); assert.equal(env.draws.filter((draw) => draw.page === 1).length, 90); }
      for (let i = 0; i < env.draws.length; i += 2) assert.equal(env.draws[i].page, env.draws[i + 1].page, '图片行不拆页');
      assertGeometry(env); assertReleased(env);
    } finally { env.restore(); }
  }
});

test('a plan within pixel limits stays on one page, and only excessive encoded bytes trigger splitting', async () => {
  for (const overBytes of [false, true]) {
    const env = setup({ bytes: overBytes ? (height) => height > 1500 ? 64 * 1024 * 1024 + 1 : 3 : 3 });
    try {
      const { plan, photos } = fixture(); const part = structuredClone(plan.parts[0]); part.id = 'other'; plan.parts.push(part);
      const result = await collect(plan, photos); assert.equal(result.length, overBytes ? 2 : 1); assert.ok(result.every((page) => page.multiple === overBytes)); assertReleased(env);
      if (overBytes) { const finalPages = env.pages.slice(-2); assert.ok(finalPages.every((page) => page.height <= 1500)); }
    } finally { env.restore(); }
  }
});

test('byte splitting a single large group retains photos on the opening page', async () => {
  const env = setup({ bytes: (height) => height > 1500 ? 64 * 1024 * 1024 + 1 : 3 });
  try {
    const { plan, photos } = fixture();
    plan.parts[0].references = Array.from({ length: 10 }, (_, index) => ({ id: `${index}`, photoId: 'a', intent: '' }));
    const result = await collect(plan, photos); assert.ok(result.length > 1);
    const accepted = env.pages.map((page, index) => page.height <= 1500 ? index + 1 : 0).filter(Boolean);
    assert.equal(env.draws.filter((draw) => accepted.includes(draw.page)).length, 10);
    assert.ok(env.draws.some((draw) => draw.page === accepted[0]), '不生成只有标题的空页');
    assertReleased(env);
  } finally { env.restore(); }
});

test('closing the generator releases the current canvas before the consumer resumes', async () => {
  const env = setup();
  try { const { plan, photos } = fixture(); const generator = renderPlanJpegs(plan, photos); await generator.next(); assertReleased(env); await generator.return(); assertReleased(env); } finally { env.restore(); }
});

test('missing originals, decode, drawing and encoding failures remain visible and release resources', async () => {
  const { plan, photos } = fixture();
  for (const scenario of [
    { options: {}, input: photos.slice(1), error: /参考图记录缺失/ },
    { options: {}, input: photos.map((photo) => ({ ...photo, originalAvailable: false })), error: /原图缺失/ },
    { options: { decodeFailsAt: 2 }, input: photos, error: /无法解码/ },
    { options: { decodeFailsAt: 4 }, input: photos, error: /无法解码/ },
    { options: { drawFails: true }, input: photos, error: /draw failed/ },
    { options: { encodeFails: true }, input: photos, error: /编码失败/ },
    { options: { encodedType: 'image/png' }, input: photos, error: /无法编码 JPEG/ },
  ]) { const env = setup(scenario.options); try { await assert.rejects(collect(plan, scenario.input), scenario.error); assertReleased(env); } finally { env.restore(); } }
});
