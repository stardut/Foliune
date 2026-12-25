import './fixtures/chinese-interface.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { comparePlanExecutionDate, inputOf, newPart, newShot, hasContent, referenceCount, referencesFromSelection, shotCount, planSearchText, moved } from '../src/features/planning/plan-content.ts';
import { PLAN_MAX_PARTS } from '../src/lib/planning-types.ts';

const saved = (input) => ({ ...input, id: 'saved', createdAt: '', updatedAt: '' });

test('全案参考无损转为首组，历史20组可保存，原对象和引用保持独立', () => {
  const plan = saved(inputOf());
  plan.references = [{ id: 'global', photoId: 'photo', intent: '保留原意图' }];
  plan.parts = Array.from({ length: 20 }, (_, index) => ({ ...newPart(), title: `原组${index}` }));
  const original = structuredClone(plan);
  const draft = inputOf(plan);
  assert.equal(PLAN_MAX_PARTS, 21);
  assert.deepEqual(draft.references, []);
  assert.equal(draft.parts.length, 21);
  assert.equal(draft.parts[0].title, '参考图');
  assert.deepEqual(draft.parts[0].references, plan.references);
  assert.deepEqual(draft.parts.slice(1), plan.parts);
  draft.parts[0].references[0].intent = '修改';
  assert.deepEqual(plan, original);
  assert.equal(inputOf(saved(draft)).parts.length, 21, '已迁移内容不重复添加组');
});

test('仅可见名称日期时间地点妆造道具镜头、组名及组备注参与搜索', () => {
  const input = inputOf();
  Object.assign(input, { title: '日出人像', executionDate: '2026-11-20', shootDate: '清晨', location: '山间', styling: '白衬衫', props: '透明伞', equipment: '85mm', concept: '隐藏构想', team: '隐藏团队', visualDirection: '隐藏视觉', deliverables: '隐藏用途', preparation: '隐藏准备', packReminder: '隐藏提醒' });
  const part = { ...newPart(), title: '林中', description: '逆光拍摄', lighting: '隐藏光影', timeWindow: '隐藏时段', focalLength: '隐藏焦段', references: [{ id: 'ref', photoId: 'photo', intent: '隐藏图注' }], shots: [{ ...newShot(), title: '隐藏镜头' }] };
  input.parts = [part];
  const text = planSearchText(input);
  for (const value of ['日出人像', '2026-11-20', '清晨', '山间', '白衬衫', '透明伞', '85mm', '林中', '逆光拍摄']) assert.ok(text.includes(value));
  assert.equal(text.includes('隐藏'), false);
});

test('未展示历史内容继续独立复制、计数及参与删除确认', () => {
  const part = newPart();
  Object.assign(part, { shotList: '旧清单', focalLength: '35mm', timeWindow: '15:00', references: Array.from({ length: 150 }, (_, index) => ({ id: `reference-${index}`, photoId: `photo-${index}`, intent: '历史图注' })), shots: [{ ...newShot(), title: '历史镜头', references: [{ id: 'shot-ref', photoId: 'same', intent: '原意图' }] }] });
  const plan = saved({ ...inputOf(), parts: [part] });
  const copy = inputOf(plan);
  assert.equal(referenceCount(copy), 151);
  assert.equal(shotCount(copy), 1);
  assert.equal(copy.parts[0].references.length, 150);
  assert.equal(hasContent(copy.parts[0]), true);
  copy.parts[0].shots[0].references[0].intent = '修改';
  assert.equal(part.shots[0].references[0].intent, '原意图');
  for (const key of ['shotList', 'focalLength']) {
    delete part[key];
    assert.equal(inputOf(plan).parts[0][key], '');
  }
});

test('排序保持稳定身份，引用选择保持原顺序与重复照片的独立图注', () => {
  const a = newPart(); const b = newPart();
  assert.deepEqual(moved([a, b], 0, 1), [b, a]);
  assert.equal(hasContent(newPart()), false);
  assert.equal(hasContent(newShot()), false);
  const shot = newShot(); shot.priority = 'must'; assert.equal(hasContent(shot), true);
  const refs = [{ id: 'a', photoId: 'one', intent: '姿态' }, { id: 'b', photoId: 'two', intent: '光线' }, { id: 'c', photoId: 'one', intent: '构图' }];
  const selected = referencesFromSelection(refs, ['one', 'new']);
  assert.deepEqual(selected.slice(0, 2), [refs[0], refs[2]]);
  assert.equal(selected[2].photoId, 'new');
  assert.equal(new Set(selected.map(({ id }) => id)).size, 3);
});

test('执行日期降序，同日按更新时间，缺日期排最后', () => {
  const plans = [
    { id: 'legacy', executionDate: '', updatedAt: '2030-01-01T00:00:00Z' },
    { id: 'earlier date', executionDate: '2026-11-01', updatedAt: '2026-11-10T00:00:00Z' },
    { id: 'earlier update', executionDate: '2026-12-01', updatedAt: '2026-11-06T10:30:00+08:00' },
    { id: 'later update', executionDate: '2026-12-01', updatedAt: '2026-11-06T04:30:00Z' },
  ];
  assert.deepEqual(plans.sort(comparePlanExecutionDate).map((plan) => plan.id), ['later update', 'earlier update', 'earlier date', 'legacy']);
});
