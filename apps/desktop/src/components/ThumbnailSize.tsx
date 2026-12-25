import { useCallback, useSyncExternalStore } from 'react';
import { Image } from 'lucide-react';
import { t } from '../lib/i18n.ts';
import { useToast } from './ToastProvider';
import './thumbnail-size.css';

type ThumbnailScope = 'picker' | 'curation' | 'grid';
const defaults: Record<ThumbnailScope, number> = { picker: 135, curation: 170, grid: 160 };
const sizes: Partial<Record<ThumbnailScope, number>> = {};
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function currentSize(scope: ThumbnailScope) {
  if (sizes[scope] !== undefined) return sizes[scope];
  let size = defaults[scope];
  try {
    const stored = Number(window.localStorage.getItem(`foliune.thumbnail-size.${scope}`));
    if (Number.isFinite(stored) && stored >= 95 && stored <= 315 && (stored - 95) % 5 === 0) size = stored;
  } catch { /* A missing preference must not prevent photo browsing. */ }
  sizes[scope] = size;
  return size;
}

export function useThumbnailSize(scope: ThumbnailScope): readonly [number, (value: number) => void] {
  const toast = useToast();
  const value = useSyncExternalStore(subscribe, () => currentSize(scope));
  const setValue = useCallback((next: number) => {
    sizes[scope] = next;
    for (const listener of listeners) listener();
    try { window.localStorage.setItem(`foliune.thumbnail-size.${scope}`, String(next)); }
    catch { toast({ title: t('无法记住缩略图大小', 'Could not save the thumbnail size'), status: 'error' }); }
  }, [scope, toast]);
  return [value, setValue];
}

export function ThumbnailSizeSlider({ value, onChange, disabled = false }: {
  value: number; onChange: (value: number) => void; disabled?: boolean;
}) {
  return <div className="thumbnail-size-slider">
    <Image size={13} aria-hidden="true" />
    <input type="range" min={95} max={315} step={5} value={value} disabled={disabled}
      aria-label={t('缩略图大小', 'Thumbnail size')} aria-valuetext={t(`${value} 像素`, `${value} pixels`)}
      onChange={(event) => onChange(Number(event.target.value))} />
    <Image size={19} aria-hidden="true" />
  </div>;
}
