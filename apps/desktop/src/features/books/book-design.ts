import { framed, photoItem, retained, type Rect } from './book-photo-frame';
import { defaultBinding } from './book-binding';
import { t } from '../../lib/i18n';
import { templates, type BookChapter, type BookItem, type BookPage, type VersionInput } from '../../lib/book-types';
import type { Photo } from '../../lib/types';

export type Preset = 'gallery' | 'editorial' | 'cinema' | 'hiyori' | 'studio' | 'diary' | 'bleed';
export type DesignOptions = { preset: Preset | 'auto'; format: 'auto' | 'portrait' | 'square' | 'landscape'; density: 'airy' | 'normal' | 'compact' };
export const defaultOptions: DesignOptions = { preset: 'auto', format: 'auto', density: 'normal' };
export const designPresets = templates;
type Motif = NonNullable<BookPage['motif']>;
type Leaf = { items: BookItem[]; title?: string; motif?: Motif };
const full: Rect = { x: 0, y: 0, width: 100, height: 100 };
function paired(photos: Photo[], box: Rect, ratio: number, gap = 4): BookItem[] {
  const [a, b] = photos.map((photo) => photo.width / photo.height / ratio);
  const height = Math.min(box.height, (box.width - gap) / (a + b));
  const width = Math.min(box.width, (box.height - gap) / (1 / a + 1 / b));
  if (height * height * (a + b) >= width * width * (1 / a + 1 / b)) {
    const x = box.x + Math.max(0, (box.width - height * (a + b) - gap) / 2);
    return [photoItem(photos[0], { x, y: box.y + (box.height - height) / 2, width: height * a, height }, ratio), photoItem(photos[1], { x: x + height * a + gap, y: box.y + (box.height - height) / 2, width: height * b, height }, ratio)];
  }
  const y = box.y + Math.max(0, (box.height - width * (1 / a + 1 / b) - gap) / 2);
  return [photoItem(photos[0], { x: box.x + (box.width - width) / 2, y, width, height: width / a }, ratio), photoItem(photos[1], { x: box.x + (box.width - width) / 2, y: y + width / a + gap, width, height: width / b }, ratio)];
}
function paperSize(preset: Preset, format: DesignOptions['format']) {
  if (format === 'portrait') return [900, 1200];
  if (format === 'square') return [1000, 1000];
  if (format === 'landscape') return [1200, 900];
  // The reference publications have distinct proportions; automatic means their designed opening.
  switch (preset) {
    case 'cinema': return [1020, 960];
    case 'hiyori': return [840, 1110];
    case 'studio': return [900, 1260];
    case 'diary': return [678, 1050];
    default: return [900, 1200];
  }
}
export function previewBookCover(photos: Photo[], title: string, preset: Preset, format: DesignOptions['format'] = 'auto') {
  if (!photos.length) throw new Error(t('请先向照片池添加照片。', 'Add photos to the pool first.'));
  const [pageWidth, pageHeight] = paperSize(preset, format);
  const ratio = pageWidth / pageHeight;
  const box = preset === 'editorial' || preset === 'hiyori' || preset === 'bleed' ? full
    : preset === 'cinema' ? { x: 0, y: 0, width: 68.2, height: 100 }
    : preset === 'studio' ? { x: 33.3, y: 42.6, width: 63.3, height: 48.3 }
    : preset === 'diary' ? { x: 19.5, y: 28, width: 63.7, height: 54.3 }
    : { x: 22.7, y: 22, width: 54.7, height: 54.3 };
  const preferred = preset === 'hiyori' ? photos[0] : preset === 'studio' ? photos[Math.min(1, photos.length - 1)] : preset === 'diary' ? photos[Math.max(0, photos.length - 2)] : photos.at(-1)!;
  // Keep the opening/closing image as an editorial choice. A tiny aspect difference
  // must not promote an unrelated middle frame to the cover.
  const coverRatio = box.width / box.height * ratio;
  const boundary = [preferred, photos[0], photos.at(-1)!].reduce((best, candidate) => retained(candidate, coverRatio) > retained(best, coverRatio) ? candidate : best);
  const photo = retained(preferred, coverRatio) < .55 && retained(boundary, coverRatio) > retained(preferred, coverRatio) + .2 ? boundary : preferred;
  const fill = ['editorial', 'cinema', 'hiyori', 'studio', 'bleed'].includes(preset);
  const page: BookPage = { id: crypto.randomUUID(), chapterId: '', title, caption: preset === 'hiyori' ? t(`摄影集　／　${photos.length} 幅`, `Photographs　/　${photos.length}`) : '', items: framed(photo, box, ratio, 'normal', fill), role: 'cover' };
  return { page, pageWidth, pageHeight };
}
function chapterSpreads(photos: Photo[], chapterTitle: string, bookTitle: string, preset: Preset, ratio: number, density: DesignOptions['density'], panoramaUsed: boolean, totalPhotos: number) {
  const spreads: [Leaf, Leaf][] = [];
  const text = chapterTitle || bookTitle;
  let cursor = 0; let immersive = false; let noteOnLeft = true;
  const leaf = (photo: Photo, box: Rect, motif?: Motif, fill = false, title?: string): Leaf => ({ items: framed(photo, box, ratio, density, fill), ...(motif ? { motif } : {}), ...(title ? { title } : {}) });
  const pause = (title = text): Leaf => ({ items: [], title, motif: 'pause' });
  const canSpan = (photo: Photo) => photo.width / photo.height > 1.1 && retained(photo, ratio * 2) >= .72;
  while (cursor < photos.length) {
    const rest = photos.length - cursor; const opening = cursor === 0;
    const phase = Math.max(0, spreads.length - 1) % 3;
    const a = photos[cursor]; const b = photos[cursor + 1];
    if ((preset === 'bleed' || preset === 'studio' && !opening && !panoramaUsed) && canSpan(a)) {
      spreads.push([{ items: [{ photoId: a.id, ...full, cropX: 50, cropY: 50, fit: 'cover' }], motif: 'panorama' }, { items: [], motif: 'continuation' }]);
      panoramaUsed = true; cursor++; continue;
    }
    // Compact spreads gather neighboring frames while leaving a distinct closing pair.
    if (density === 'compact' && rest >= 6 && !opening && ['gallery', 'editorial', 'cinema'].includes(preset)) {
      const left = [{ x: 7, y: 18, width: 86, height: 65 }, { x: 14, y: 10, width: 72, height: 76 }, { x: 7, y: 28, width: 86, height: 57 }][phase];
      const right = [{ x: 7, y: 25, width: 86, height: 62 }, { x: 20, y: 34, width: 60, height: 48 }, { x: 7, y: 10, width: 86, height: 77 }][phase];
      spreads.push([{ items: paired(photos.slice(cursor, cursor + 2), left, ratio), ...(preset === 'editorial' ? { motif: 'number' as const } : {}) }, { items: paired(photos.slice(cursor + 2, cursor + 4), right, ratio) }]);
      cursor += 4; continue;
    }
    switch (preset) {
      case 'gallery': {
        const left = opening ? { x: 30, y: 30, width: 40, height: 40 } : rest <= 2 ? { x: 12, y: 12, width: 73, height: 76 } : [{ x: 8, y: 24, width: 84, height: 54 }, { x: 14, y: 11, width: 72, height: 76 }, { x: 24, y: 38, width: 58, height: 52 }][phase];
        const right = opening ? { x: 14, y: 11, width: 72, height: 72 } : rest <= 2 ? { x: 24, y: 22, width: 54, height: 57 } : [{ x: 12, y: 38, width: 76, height: 50 }, { x: 30, y: 30, width: 40, height: 40 }, { x: 10, y: 12, width: 80, height: 78 }][phase];
        spreads.push([leaf(a, left, undefined, false, opening ? chapterTitle : undefined), b ? leaf(b, right) : { items: [] }]);
        cursor += b ? 2 : 1; break;
      }
      case 'editorial': {
        if (opening) spreads.push([rest === 1 ? { items: [], title: text, motif: 'index' } : leaf(a, { x: 39, y: 27, width: 55, height: 55 }, 'index', false, text), leaf(b || a, full, undefined, true)]);
        else if (rest <= 2) spreads.push([leaf(a, full, undefined, true), b ? leaf(b, { x: 35, y: 27, width: 59, height: 58 }, 'number', false, bookTitle) : { items: [], title: bookTitle, motif: 'number' }]);
        else if (phase === 1) spreads.push([leaf(a, full, undefined, true), leaf(b, { x: 35, y: 27, width: 59, height: 58 }, 'number', false, bookTitle)]);
        else spreads.push([leaf(a, phase === 2 ? { x: 22, y: 37, width: 72, height: 49 } : { x: 0, y: 30, width: 98, height: 56 }, 'number', false, bookTitle), leaf(b, phase === 2 ? { x: 8, y: 9, width: 84, height: 82 } : { x: 2, y: 18, width: 96, height: 67 })]);
        cursor += b ? 2 : 1; break;
      }
      case 'cinema': {
        const band = !opening && rest > 2 && phase === 0 && a.width > a.height && b?.width > b?.height;
        const left = opening ? { x: 46, y: 19, width: 44, height: 63 } : band ? { x: 0, y: 11, width: 100, height: 79 } : rest <= 2 || phase === 1 ? { x: 21, y: 0, width: 71, height: 100 } : phase === 2 ? { x: 35, y: 26, width: 38, height: 50 } : { x: 7, y: 12, width: 75, height: 76 };
        const right = opening ? { x: 9, y: 8, width: 60, height: 84 } : band ? { x: 0, y: 11, width: 100, height: 79 } : rest <= 2 || phase === 1 ? { x: 26, y: 27, width: 32, height: 46 } : phase === 2 ? { x: 9, y: 5, width: 78, height: 89 } : { x: 19, y: 23, width: 64, height: 64 };
        spreads.push([leaf(a, left, band ? 'band' : undefined, band, opening ? chapterTitle : undefined), b ? leaf(b, right, band ? 'band' : undefined, band) : { items: [] }]);
        cursor += b ? 2 : 1; break;
      }
      case 'hiyori': {
        if (opening && (density !== 'compact' || rest === 1)) { spreads.push([pause(), leaf(a, { x: 12, y: 11, width: 76, height: 77 })]); cursor++; }
        else if (rest === 1) { spreads.push([pause(t(`${totalPhotos} 幅`, `${totalPhotos} photographs`)), leaf(a, { x: 24, y: 22, width: 52, height: 52 })]); cursor++; }
        else if (!immersive && rest > 2) { spreads.push([leaf(a, full, undefined, true), leaf(b, { x: 9, y: 26, width: 82, height: 47 })]); immersive = true; cursor += 2; }
        else { spreads.push([leaf(a, { x: 16, y: 27, width: 68, height: 46 }), leaf(b, { x: 7, y: 7, width: 86, height: 86 })]); immersive = false; cursor += 2; }
        break;
      }
      case 'studio': {
        if (opening && rest > 1) { spreads.push([leaf(a, { x: 44, y: 43, width: 52, height: 49 }, 'index', false, text), leaf(b, { x: 4, y: 8, width: 92, height: 86 })]); cursor += 2; }
        else if (rest === 1) { spreads.push([pause(bookTitle), leaf(a, { x: 24, y: 24, width: 53, height: 50 })]); cursor++; }
        else {
          spreads.push(phase === 2 ? [leaf(a, full, undefined, true), leaf(b, { x: 28, y: 32, width: 62, height: 53 }, 'number')] : [leaf(a, phase === 0 ? { x: 12, y: 24, width: 76, height: 49 } : { x: 4, y: 8, width: 92, height: 59 }, 'number'), leaf(b, { x: 4, y: 8, width: 92, height: 86 })]);
          cursor += 2;
        }
        break;
      }
      case 'diary': {
        if (!opening && rest > 2 && (a.width > a.height || density === 'airy')) {
          const photograph = leaf(a, [{ x: 10, y: 27, width: 80, height: 50 }, { x: 13, y: 23, width: 74, height: 60 }, { x: 20, y: 31, width: 60, height: 52 }][phase]);
          const number = `№ ${String(cursor + 1).padStart(2, '0')}`;
          spreads.push(noteOnLeft ? [pause(number), photograph] : [photograph, pause(number)]);
          noteOnLeft = !noteOnLeft; cursor++;
        } else {
          const left = opening ? { x: 12, y: 14, width: 70, height: 60 } : rest <= 2 ? { x: 11, y: 11, width: 77, height: 67 } : [{ x: 11, y: 11, width: 77, height: 67 }, { x: 22, y: 35, width: 58, height: 49 }, { x: 10, y: 23, width: 78, height: 64 }][phase];
          const right = opening || rest <= 2 ? { x: 22, y: 35, width: 58, height: 49 } : [{ x: 22, y: 35, width: 58, height: 49 }, { x: 11, y: 11, width: 77, height: 67 }, { x: 18, y: 28, width: 66, height: 60 }][phase];
          spreads.push([leaf(a, left), b ? leaf(b, right) : pause(`№ ${String(cursor + 1).padStart(2, '0')}`)]);
          cursor += b ? 2 : 1;
        }
        break;
      }
      case 'bleed': {
        if (opening && density === 'airy') { spreads.push([pause(), leaf(a, full, undefined, true)]); cursor++; }
        else if (density === 'compact' && rest >= 5 && !canSpan(b) && !canSpan(photos[cursor + 2])) { spreads.push([{ items: paired(photos.slice(cursor, cursor + 2), full, ratio, 0) }, leaf(photos[cursor + 2], full, undefined, true)]); cursor += 3; }
        else if (b && !canSpan(b)) { spreads.push([leaf(a, full, undefined, true), leaf(b, full, undefined, true)]); cursor += 2; }
        else { spreads.push([leaf(a, full, undefined, true), { items: [] }]); cursor++; }
        break;
      }
    }
  }
  return { spreads, panoramaUsed };
}
export function generateBook(pool: BookChapter[], photos: Photo[], title: string, options: DesignOptions): VersionInput {
  const byId = new Map(photos.map((photo) => [photo.id, photo]));
  const seen = new Set<string>(); const groupIds = new Set<string>();
  const chapters = pool.map(({ id, title: chapterTitle, photoIds }) => {
    if (!id || groupIds.has(id)) throw new Error(t('照片池分组标识重复或为空。', 'Photo pool group identifiers must be unique and nonempty.'));
    groupIds.add(id);
    for (const photoId of photoIds) {
      const photo = byId.get(photoId);
      if (seen.has(photoId)) throw new Error(t('照片池包含重复照片，请先整理分组。', 'The pool contains duplicate photos. Please review the groups.'));
      if (!photo) throw new Error(t('照片池中的照片已不可用，请重新打开画册。', 'A pool photo is unavailable. Please reopen the book.'));
      if (!(photo.width > 0 && photo.height > 0 && Number.isFinite(photo.width) && Number.isFinite(photo.height))) throw new Error(t(`无法读取「${photo.title || photo.originalName}」的画幅。`, `Invalid dimensions for “${photo.title || photo.originalName}”.`));
      seen.add(photoId);
    }
    return { id, title: chapterTitle, photoIds: [...photoIds] };
  });
  if (!seen.size) throw new Error(t('请先向照片池添加照片。', 'Add photos to the pool first.'));
  const ordered = chapters.flatMap((chapter) => chapter.photoIds.map((id) => byId.get(id)!));
  const landscapeCount = ordered.filter((photo) => photo.width / photo.height > 1.25).length;
  const squareCount = ordered.filter((photo) => Math.abs(Math.log(photo.width / photo.height)) < .15).length;
  const preset: Preset = options.preset !== 'auto' ? options.preset : landscapeCount > ordered.length * .6 ? 'cinema' : squareCount > ordered.length * .6 ? 'studio' : 'gallery';
  const cover = previewBookCover(ordered, title, preset, options.format);
  const { pageWidth, pageHeight } = cover;
  const ratio = pageWidth / pageHeight;
  const pages: BookPage[] = [cover.page];
  let panoramaUsed = false;
  for (const chapter of chapters) {
    if (!chapter.photoIds.length) continue;
    const result = chapterSpreads(chapter.photoIds.map((id) => byId.get(id)!), chapter.title, title, preset, ratio, options.density, panoramaUsed, ordered.length);
    panoramaUsed = result.panoramaUsed;
    for (const spread of result.spreads) for (const leaf of spread) pages.push({ id: crypto.randomUUID(), chapterId: chapter.id, title: leaf.title || '', caption: '', items: leaf.items, ...(leaf.motif ? { motif: leaf.motif } : {}) });
  }
  const backPhoto = ordered.find((photo) => photo.id !== cover.page.items[0].photoId) || ordered[0];
  pages.push({ id: crypto.randomUUID(), chapterId: '', title, caption: '', items: preset === 'bleed' ? framed(backPhoto, full, ratio, 'normal', true) : [], role: 'back' });
  return { binding:defaultBinding(preset), label: t('一键成册', 'Designed Book'), template: preset, pageWidth, pageHeight, pool: structuredClone(pool), chapters, pages };
}
