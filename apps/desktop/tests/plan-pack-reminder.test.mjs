import './fixtures/chinese-interface.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { inputOf, planSearchFields, planSearchText } from '../src/features/planning/plan-content.ts';

test('historical packing reminder is preserved but hidden from search', () => {
  const plan = { ...inputOf(), id: 'saved', createdAt: '', updatedAt: '', packReminder: '带备用电池和读卡器', equipment: '85mm 镜头', props: '透明雨伞' };
  const draft = inputOf(plan);
  assert.equal(draft.packReminder, '带备用电池和读卡器');
  assert.equal(planSearchFields(draft).some(([, value]) => value === plan.packReminder), false);
  assert.equal(planSearchText(draft).includes(plan.packReminder), false);
  draft.packReminder = '收好存储卡';
  assert.equal(plan.packReminder, '带备用电池和读卡器');
  assert.equal(draft.equipment, '85mm 镜头');
  assert.equal(draft.props, '透明雨伞');
});

test('new and historical drafts have empty reminder without inferring from existing preparation', () => {
  assert.equal(inputOf().packReminder, '');
  const historical = { ...inputOf(), id: 'old', createdAt: '', updatedAt: '', props: '雨伞', equipment: '备用电池', preparation: '提前到场' };
  delete historical.packReminder;
  const draft = inputOf(historical);
  assert.equal(draft.packReminder, '');
  assert.equal(draft.props, historical.props);
  assert.equal(draft.equipment, historical.equipment);
  assert.equal(draft.preparation, historical.preparation);
});
