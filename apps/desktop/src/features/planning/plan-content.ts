import { t } from '../../lib/i18n.ts';
import { type PlanPart, type PlanReference, type PlanShot, type ShootPlan, type ShootPlanInput } from '../../lib/planning-types.ts';

export const sharedFields = [['styling', t('妆造服装', 'Styling')], ['props', t('道具', 'Props')], ['equipment', t('镜头', 'Lenses')]] as const;
export function inputOf(plan?: ShootPlan): ShootPlanInput {
  const input = structuredClone(plan ? {
    title: plan.title, concept: plan.concept, executionDate: plan.executionDate ?? '', shootDate: plan.shootDate, location: plan.location,
    team: plan.team, deliverables: plan.deliverables, visualDirection: plan.visualDirection,
    styling: plan.styling ?? '', props: plan.props ?? '', equipment: plan.equipment ?? '',
    packReminder: plan.packReminder ?? '', preparation: plan.preparation, references: plan.references, parts: plan.parts.map((part) => ({ ...part, shotList: part.shotList ?? '', focalLength: part.focalLength ?? '' })),
  } : { title: '', concept: '', executionDate: '', shootDate: '', location: '', team: '', deliverables: '', visualDirection: '', styling: '', props: '', equipment: '', packReminder: '', preparation: '', references: [], parts: [] });
  if (input.references.length) {
    input.parts.unshift({ ...newPart(), title: t('参考图', 'References'), references: input.references });
    input.references = [];
  }
  return input;
}
export function newPart(): PlanPart { return { id: crypto.randomUUID(), title: '', description: '', shotList: '', scene: '', styling: '', lighting: '', focalLength: '', mood: '', timeWindow: '', references: [], shots: [] }; }
export function newShot(): PlanShot { return { id: crypto.randomUUID(), title: '', description: '', pose: '', composition: '', lighting: '', mood: '', priority: 'normal', references: [] }; }
export function referenceCount(plan: ShootPlanInput) { return plan.references.length + plan.parts.reduce((sum, part) => sum + part.references.length + part.shots.reduce((count, shot) => count + shot.references.length, 0), 0); }
export function referencesFromSelection(references: PlanReference[], photoIds: string[]): PlanReference[] {
  const selected = new Set(photoIds);
  const retained = references.filter((reference) => selected.has(reference.photoId));
  const existing = new Set(retained.map((reference) => reference.photoId));
  const added = [...selected].filter((photoId) => !existing.has(photoId))
    .map((photoId) => ({ id: crypto.randomUUID(), photoId, intent: '' }));
  return [...retained, ...added];
}
export function shotCount(plan: ShootPlanInput) { return plan.parts.reduce((sum, part) => sum + part.shots.length, 0); }
export function hasContent(item: PlanPart | PlanShot): boolean { return Object.entries(item).some(([key, value]) => key !== 'id' && key !== 'priority' && (typeof value === 'string' ? !!value.trim() : Array.isArray(value) && value.length > 0)) || ('priority' in item && item.priority !== 'normal'); }
export function moved<T>(items: T[], index: number, offset: number): T[] { const next = [...items]; const target = index + offset; if (target >= 0 && target < next.length) [next[index], next[target]] = [next[target], next[index]]; return next; }
export function partName(part: PlanPart, index: number) { return part.title.trim() || t(`参考图组 ${String(index + 1).padStart(2, '0')}`, `Reference Group ${String(index + 1).padStart(2, '0')}`); }
export function planSearchFields(plan: ShootPlanInput): [label: string, value: string][] {
  const fields: [string, string][] = [
    [t('名称', 'Name'), plan.title], [t('日期', 'Date'), plan.executionDate], [t('时间', 'Time'), plan.shootDate], [t('地点', 'Location'), plan.location],
  ];
  for (const [key, label] of sharedFields) fields.push([label, plan[key]]);
  plan.parts.forEach((part, index) => {
    const group = partName(part, index);
    fields.push([t('参考图组', 'Reference Group'), part.title], [group, part.description]);
  });
  return fields;
}
export function planSearchText(plan: ShootPlanInput) { return planSearchFields(plan).map(([, value]) => value).join(' '); }
export function comparePlanExecutionDate(a: ShootPlan, b: ShootPlan) {
  return (b.executionDate ?? '').localeCompare(a.executionDate ?? '') || Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
}
export function errorMessage(cause: unknown) { return cause instanceof Error ? cause.message : String(cause); }
