import type { BookItem } from '../../lib/book-types';
import type { Photo } from '../../lib/types';
export type Rect = { x: number; y: number; width: number; height: number };
export function photoItem(photo: Photo, box: Rect, ratio: number, fit: BookItem['fit'] = 'contain'): BookItem {
  if (fit === 'cover') return { photoId: photo.id, ...box, cropX: 50, cropY: 50, fit };
  const aspect = photo.width / photo.height / ratio;
  const width = Math.min(box.width, box.height * aspect);
  const height = Math.min(box.height, width / aspect);
  return { photoId: photo.id, x: box.x + Math.max(0, (box.width - width) / 2), y: box.y + Math.max(0, (box.height - height) / 2), width, height, cropX: 50, cropY: 50, fit };
}
export function retained(photo: Photo, ratio: number) {
  const aspect = photo.width / photo.height;
  return Math.min(aspect / ratio, ratio / aspect);
}
export function framed(photo: Photo, box: Rect, ratio: number, density: 'airy' | 'normal' | 'compact', fill = false): BookItem[] {
  const scale = density === 'airy' ? .9 : density === 'compact' ? 1.05 : 1;
  const width = Math.min(100, box.width * (fill ? 1 : scale));
  const height = Math.min(100, box.height * (fill ? 1 : scale));
  const adjusted = { x: Math.max(0, Math.min(100 - width, box.x + (box.width - width) / 2)), y: Math.max(0, Math.min(100 - height, box.y + (box.height - height) / 2)), width, height };
  const fit = fill && retained(photo, adjusted.width / adjusted.height * ratio) >= .72 ? 'cover' : 'contain';
  return [photoItem(photo, adjusted, ratio, fit)];
}
