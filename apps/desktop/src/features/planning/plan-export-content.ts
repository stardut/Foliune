import type { PlanReference, ShootPlanInput } from '../../lib/planning-types';
import { sharedFields } from './plan-content.ts';

export type PlanExportBlock =
  | { kind: 'text'; role: 'title' | 'schedule' | 'location'; value: string }
  | { kind: 'text'; role: 'detail'; label: string; value: string }
  | { kind: 'group'; number: string; title: string; description: string; references: PlanReference[] };

/** Only the brief and ordered groups belong on the shareable contact sheet. */
export function planExportBlocks(plan: ShootPlanInput): PlanExportBlock[] {
  const blocks: PlanExportBlock[] = [];
  if (plan.title.trim()) blocks.push({ kind: 'text', role: 'title', value: plan.title.trim() });
  const schedule = [plan.executionDate, plan.shootDate.trim() === plan.executionDate.trim() ? '' : plan.shootDate]
    .map((value) => value.trim()).filter(Boolean).join('   ·   ');
  if (schedule) blocks.push({ kind: 'text', role: 'schedule', value: schedule });
  if (plan.location.trim()) blocks.push({ kind: 'text', role: 'location', value: plan.location.trim() });
  for (const [key, label] of sharedFields) {
    if (plan[key].trim()) blocks.push({ kind: 'text', role: 'detail', label, value: plan[key].trim() });
  }
  for (const [index, part] of plan.parts.entries()) {
    blocks.push({ kind: 'group', number: String(index + 1).padStart(2, '0'), title: part.title.trim(),
      description: part.description.trim(), references: part.references });
  }
  return blocks;
}
