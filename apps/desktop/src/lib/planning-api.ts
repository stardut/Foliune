import { t } from './i18n.ts';
import { invoke, isTauri, type InvokeArgs } from '@tauri-apps/api/core';
import { withImageUrls } from './api';
import { PLAN_JPEG_MAX_BYTES, type ShootPlan, type ShootPlanInput } from './planning-types';
import type { LibrarySnapshot } from './types';

async function call<T>(command: string, args?: InvokeArgs): Promise<T> {
  if (!isTauri()) throw new Error(t('请在 Foliune 桌面应用中使用拍摄策划。', 'Use the Foliune desktop app to work with shoot plans.'));
  try { return await invoke<T>(command, args); }
  catch (cause) { throw new Error(typeof cause === 'string' ? cause : String(cause)); }
}

export const listPlans = (): Promise<ShootPlan[]> => call('plans_list');
export const planRevisionConflict = t('记录已被修改，请重新读取后再保存', 'This record has changed. Reload it before saving.');
export const planMissing = t('拍摄策划不存在', 'This shoot plan no longer exists.');
export const savePlan = (id: string | null, input: ShootPlanInput, expectedRevision: string | null): Promise<ShootPlan> =>
  call('plans_save', { id, input, expectedRevision });
export const deletePlan = async (id: string, expectedRevision: string) =>
  withImageUrls(await call<LibrarySnapshot>('plans_delete', { id, expectedRevision }));

export async function exportPlanJpeg(directory: string, title: string, jpeg: Uint8Array): Promise<string> {
  if (!jpeg.length || jpeg.length > PLAN_JPEG_MAX_BYTES) throw new Error(t('策划长图不能为空，且不能超过 64 MiB。', 'The shoot plan JPEG must be nonempty and no larger than 64 MiB.'));
  const metadata = new TextEncoder().encode(JSON.stringify({ directory, title }));
  const payload = new Uint8Array(4 + metadata.length + jpeg.length);
  new DataView(payload.buffer).setUint32(0, metadata.length, true);
  payload.set(metadata, 4);
  payload.set(jpeg, 4 + metadata.length);
  return call<string>('plans_export_jpeg', payload);
}
