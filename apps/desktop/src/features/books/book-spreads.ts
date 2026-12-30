import { t } from '../../lib/i18n';
import type { BookChapter, BookItem, BookPage, VersionInput } from '../../lib/book-types';
import type { Photo } from '../../lib/types';

export type BookFrame = { page: number; item: number };
export type BookDropTarget = { page: number; item?: number; position?: 'before' | 'after' | 'replace' };
export type SpreadLayout = 'auto' | 'symmetric' | 'hierarchy' | 'left-bleed' | 'double-bleed' | 'staggered' | 'band' | 'diagonal' | 'wide-margin' | 'single-center' | 'single-left' | 'single-right' | 'panorama' | 'grid';
type Rect = { x: number; y: number; width: number; height: number };
const full: Rect = { x: 0, y: 0, width: 100, height: 100 };
const inset: Rect = { x: 10, y: 15, width: 80, height: 70 };

export function getSpreadStarts(draft: VersionInput): number[] {
  const starts: number[] = [];
  for (let index = 0; index < draft.pages.length;) {
    starts.push(index);
    index += draft.pages[index].role || draft.pages[index + 1]?.role || index + 1 === draft.pages.length ? 1 : 2;
  }
  return starts;
}
export function spreadStartForPage(draft: VersionInput, page: number): number {
  requirePage(draft, page);
  return getSpreadStarts(draft).find((start) => page >= start && page < start + spreadLength(draft, start))!;
}
function requirePage(draft: VersionInput, index: number): BookPage {
  const page = draft.pages[index];
  if (!Number.isInteger(index) || !page) throw new Error(t('页面已不存在。', 'The page no longer exists.'));
  return page;
}
function spreadLength(draft: VersionInput, start: number): number {
  const page = requirePage(draft, start);
  return page.role || !draft.pages[start + 1] || draft.pages[start + 1].role ? 1 : 2;
}
function spreadPages(draft: VersionInput, start: number): BookPage[] {
  if (!getSpreadStarts(draft).includes(start)) throw new Error(t('请选择完整跨页。', 'Select a complete spread.'));
  return draft.pages.slice(start, start + spreadLength(draft, start));
}
function frameItem(draft: VersionInput, frame: BookFrame): BookItem {
  const item = requirePage(draft, frame.page).items[frame.item];
  if (!Number.isInteger(frame.item) || !item) throw new Error(t('照片已不在此画框。', 'The photo is no longer in this frame.'));
  return item;
}

// Rust requires chapter order to match the document exactly. Split only when a
// moved spread makes an existing chapter noncontiguous; never reorder the pages.
export function withSpreadReferences(input: VersionInput): VersionInput {
  const draft = structuredClone(input);
  const originals = new Map(draft.chapters.map((chapter) => [chapter.id, chapter]));
  const chapters: BookChapter[] = [];
  const usedChapterIds = new Set<string>();
  const usedPhotos = new Set<string>();
  let previousId: string | undefined;
  let current: BookChapter | undefined;
  for (const page of draft.pages) {
    if (page.role) continue;
    const originalId = page.chapterId;
    const original = originals.get(originalId);
    if (!original) throw new Error(t('页面所属章节已不存在。', 'The page chapter no longer exists.'));
    if (!current || previousId !== originalId) {
      current = { ...original, id: usedChapterIds.has(originalId) ? crypto.randomUUID() : originalId, photoIds: [] };
      usedChapterIds.add(originalId);
      chapters.push(current);
    }
    previousId = originalId;
    page.chapterId = current.id;
    for (const item of page.items) {
      if (usedPhotos.has(item.photoId)) throw new Error(t('同一照片不能重复放入正文。', 'A photo can only appear once in the interior.'));
      usedPhotos.add(item.photoId);
      current.photoIds.push(item.photoId);
    }
  }
  for (const chapter of draft.chapters) if (!usedChapterIds.has(chapter.id)) chapters.push({ ...chapter, photoIds: [] });
  draft.chapters = chapters;
  return draft;
}

export function spreadLayouts(draft: VersionInput, start: number): { value: SpreadLayout; label: string }[] {
  const count = spreadPages(draft, start).reduce((sum, page) => sum + page.items.length, 0);
  if (count <= 1) return [
    { value: 'single-center', label: t('居中', 'Centered') },
    { value: 'single-left', label: t('左页', 'Left Page') },
    { value: 'single-right', label: t('右页', 'Right Page') },
    ...(spreadLength(draft, start) === 2 ? [{ value: 'panorama' as const, label: t('跨页满版', 'Panorama') }] : []),
  ];
  if (count > 2) return [{ value: 'grid', label: t('均衡', 'Balanced') }, { value: 'hierarchy', label: t('主次', 'Hierarchy') }, { value: 'staggered', label: t('错落', 'Staggered') }];
  return [
    { value: 'symmetric', label: t('对称', 'Symmetric') }, { value: 'hierarchy', label: t('主次', 'Hierarchy') },
    { value: 'left-bleed', label: t('左页满版', 'Left Bleed') }, { value: 'double-bleed', label: t('双满版', 'Double Bleed') },
    { value: 'staggered', label: t('错落', 'Staggered') }, { value: 'band', label: t('横带', 'Band') },
    { value: 'diagonal', label: t('斜向', 'Diagonal') }, { value: 'wide-margin', label: t('宽边', 'Wide Margin') },
  ];
}
function placed(item: BookItem, box: Rect, draft: VersionInput, photos: Photo[], bleed = false): BookItem {
  const photo = photos.find((entry) => entry.id === item.photoId);
  if (!photo || !(photo.width > 0 && photo.height > 0 && Number.isFinite(photo.width) && Number.isFinite(photo.height))) throw new Error(t('照片画幅不可用，请重新打开画册。', 'Photo dimensions are unavailable. Reopen the book.'));
  if (bleed) return { ...item, ...box, fit: 'cover' };
  const aspect = photo.width / photo.height / (draft.pageWidth / draft.pageHeight);
  const width = Math.min(box.width, box.height * aspect);
  const height = width / aspect;
  return { ...item, x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height, fit: 'contain' };
}
function pairBoxes(layout: SpreadLayout): [Rect, Rect] {
  switch (layout) {
    case 'hierarchy': return [{ x: 7, y: 13, width: 86, height: 74 }, { x: 20, y: 40, width: 64, height: 43 }];
    case 'left-bleed': return [full, { x: 13, y: 28, width: 74, height: 52 }];
    case 'double-bleed': return [full, full];
    case 'staggered': return [{ x: 18, y: 10, width: 64, height: 43 }, { x: 10, y: 46, width: 80, height: 46 }];
    case 'band': return [{ x: 0, y: 22, width: 100, height: 56 }, { x: 0, y: 22, width: 100, height: 56 }];
    case 'diagonal': return [{ x: 12, y: 10, width: 76, height: 49 }, { x: 12, y: 43, width: 76, height: 49 }];
    case 'wide-margin': return [{ x: 21, y: 28, width: 58, height: 44 }, { x: 21, y: 28, width: 58, height: 44 }];
    default: return [inset, inset];
  }
}
function arrange(draft: VersionInput, start: number, photos: Photo[], layout: SpreadLayout = 'auto', variation = 0): void {
  const pages = spreadPages(draft, start);
  const items = pages.flatMap((page) => page.items);
  if (items.length > pages.length * 2) throw new Error(t('每跨页最多四张照片。', 'A spread can contain at most four photos.'));
  const originalSide = pages[0].items.length ? 0 : pages.length - 1;
  for (const page of pages) {
    page.items = [];
    if (page.motif === 'panorama' || page.motif === 'continuation') delete page.motif;
  }
  if (!items.length) return;
  if (layout === 'auto') layout = items.length === 1 ? originalSide ? 'single-right' : 'single-left' : items.length === 2 ? 'symmetric' : 'grid';
  if (items.length === 1) {
    if (layout === 'panorama') {
      if (pages.length !== 2) throw new Error(t('封面与封底不能设置跨页满版。', 'Covers cannot use a panorama.'));
      pages[0].items = [placed(items[0], full, draft, photos, true)];
      pages[0].motif = 'panorama'; pages[1].motif = 'continuation';
      pages[1].chapterId = pages[0].chapterId;
      return;
    }
    const side = layout === 'single-center' ? originalSide : layout === 'single-left' || pages.length === 1 ? 0 : pages.length - 1;
    pages[side].items = [placed(items[0], layout === 'single-center' ? { x: 18, y: 18, width: 64, height: 64 } : inset, draft, photos)];
    return;
  }
  if (items.length === 2 && pages.length === 2) {
    const boxes = pairBoxes(layout);
    pages.forEach((page, side) => { page.items = [placed(items[side], boxes[side], draft, photos, layout === 'double-bleed' || layout === 'left-bleed' && side === 0)]; });
    return;
  }
  let cursor = 0;
  pages.forEach((page, side) => {
    const count = pages.length === 1 ? items.length : side === 0 ? Math.ceil(items.length / 2) : Math.floor(items.length / 2);
    if (count === 1) {
      const box = layout === 'hierarchy' ? { x: 8, y: 10, width: 84, height: 80 } : inset;
      page.items = [placed(items[cursor++], box, draft, photos)];
      return;
    }
    const horizontal = (variation + side) % 2 === 1;
    const boxes: Rect[] = horizontal
      ? [{ x: 7, y: 15, width: 40, height: 70 }, { x: 53, y: 15, width: 40, height: 70 }]
      : [{ x: 10, y: 8, width: 80, height: 39 }, { x: layout === 'staggered' ? 18 : 10, y: 53, width: layout === 'staggered' ? 72 : 80, height: 39 }];
    page.items = boxes.map((box) => placed(items[cursor++], box, draft, photos));
  });
}
export function reflowSpread(draft: VersionInput, start: number, photos: Photo[], layout: SpreadLayout = 'auto', variation = 0): VersionInput {
  const next = structuredClone(draft); arrange(next, start, photos, layout, variation); return withSpreadReferences(next);
}
export const setSpreadLayout = (draft: VersionInput, start: number, layout: SpreadLayout, photos: Photo[]) => reflowSpread(draft, start, photos, layout);
export function mirrorSpread(draft: VersionInput, start: number): VersionInput {
  const next = structuredClone(draft);
  const pages = spreadPages(next, start);
  if (pages[0].motif === 'panorama') return next;
  const content = pages.map(({ id: _id, role: _role, ...page }) => page).reverse();
  pages.forEach((page, index) => {
    next.pages[start + index] = { ...content[index], id: page.id, ...(page.role ? { role: page.role } : {}), items: content[index].items.map((item) => ({ ...item, x: Math.max(0, 100 - item.x - item.width) })) };
  });
  return withSpreadReferences(next);
}
export function setSpreadWhitespace(draft: VersionInput, start: number, value: number, photos: Photo[]): VersionInput {
  if (!Number.isFinite(value) || value < 0 || value > 24) throw new Error(t('留白需在 0–24 之间。', 'Whitespace must be between 0 and 24.'));
  const next = structuredClone(draft);
  const pages = spreadPages(next, start);
  if (pages[0].motif === 'panorama') throw new Error(t('请先选择单页版式，再调整留白。', 'Choose a page layout before changing whitespace.'));
  const items = pages.flatMap((page) => page.items);
  if (!items.length) return next;
  const currentMargin = Math.min(...items.flatMap((item) => [item.x, item.y, 100 - item.x - item.width, 100 - item.y - item.height]));
  const scale = (100 - 2 * value) / (100 - 2 * currentMargin);
  for (const page of pages) page.items = page.items.map((item) => ({
    ...item, x: 50 + (item.x - 50) * scale, y: 50 + (item.y - 50) * scale,
    width: item.width * scale, height: item.height * scale,
  }));
  return withSpreadReferences(next);
}
export function cycleSpreadLayout(draft: VersionInput, start: number, photos: Photo[]): VersionInput {
  const layouts = spreadLayouts(draft, start);
  const current = JSON.stringify(spreadPages(draft, start).map((page) => [page.motif, page.items]));
  for (let index = 0; index < layouts.length; index++) {
    const candidate = reflowSpread(draft, start, photos, layouts[index].value);
    if (JSON.stringify(spreadPages(candidate, start).map((page) => [page.motif, page.items])) === current) return reflowSpread(draft, start, photos, layouts[(index + 1) % layouts.length].value);
  }
  return reflowSpread(draft, start, photos, layouts[0].value);
}

export function dropPhoto(draft: VersionInput, photoId: string, target: BookDropTarget, photos: Photo[], source?: BookFrame): VersionInput {
  const next = structuredClone(draft);
  const targetPage = requirePage(next, target.page);
  const start = spreadStartForPage(next, target.page);
  const pages = spreadPages(next, start);
  const existing = target.item === undefined ? undefined : frameItem(next, { page: target.page, item: target.item });
  const moving = source ? frameItem(next, source) : undefined;
  if (moving && moving.photoId !== photoId) throw new Error(t('拖动照片与画框不一致。', 'The dragged photo does not match its frame.'));
  if (source?.page === target.page && source.item === target.item) return next;
  if (!source && !targetPage.role && next.pages.some((page) => !page.role && page.items.some((item) => item.photoId === photoId))) throw new Error(t('此照片已用于正文，请移动已有照片。', 'This photo is already in the interior. Move the existing photo.'));
  if (source && !!requirePage(next, source.page).role !== !!targetPage.role) throw new Error(t('封面与正文独立编辑，请从照片托盘添加。', 'Edit covers independently. Add this photo from the photo tray.'));
  if (existing && target.position === 'replace') {
    if (moving && source) {
      const sourcePage = next.pages[source.page];
      sourcePage.items[source.item] = { ...existing, x: moving.x, y: moving.y, width: moving.width, height: moving.height, fit: moving.fit };
      targetPage.items[target.item!] = { ...moving, x: existing.x, y: existing.y, width: existing.width, height: existing.height, fit: existing.fit };
    } else targetPage.items[target.item!] = { ...existing, photoId, cropX: 50, cropY: 50, zoom: undefined } as BookItem;
    return withSpreadReferences(next);
  }
  const count = pages.reduce((sum, page) => sum + page.items.length, 0);
  const sourceStart = source ? spreadStartForPage(next, source.page) : undefined;
  if (count - (sourceStart === start ? 1 : 0) >= pages.length * 2) throw new Error(t('此跨页已满，请在照片上替换或插入新跨页。', 'This spread is full. Replace a photo or insert a new spread.'));
  let insertion = pages.slice(0, target.page - start).reduce((sum, page) => sum + page.items.length, 0) + (target.item === undefined ? targetPage.items.length : target.item + (target.position === 'after' ? 1 : 0));
  let items = pages.flatMap((page) => page.items);
  if (source) {
    if (sourceStart === start) {
      const sourceIndex = pages.slice(0, source.page - start).reduce((sum, page) => sum + page.items.length, 0) + source.item;
      items.splice(sourceIndex, 1); if (sourceIndex < insertion) insertion--;
    } else next.pages[source.page].items.splice(source.item, 1);
  }
  const item = moving ?? { photoId, ...inset, cropX: 50, cropY: 50, fit: 'contain' as const };
  items.splice(insertion, 0, item);
  pages.forEach((page) => { page.items = []; });
  // Keep the requested leaf for a lone photograph; larger groups reflow the opening.
  if (items.length === 1) targetPage.items = items;
  else pages.forEach((page, index) => { page.items = items.slice(index * 2, index * 2 + 2); });
  arrange(next, start, photos);
  if (sourceStart !== undefined && sourceStart !== start) arrange(next, sourceStart, photos);
  return withSpreadReferences(next);
}
export function removeFrame(draft: VersionInput, frame: BookFrame, photos: Photo[]): VersionInput {
  frameItem(draft, frame);
  const next = structuredClone(draft); next.pages[frame.page].items.splice(frame.item, 1);
  arrange(next, spreadStartForPage(next, frame.page), photos);
  return withSpreadReferences(next);
}

function bodySpread(draft: VersionInput, start: number): BookPage[] {
  const pages = spreadPages(draft, start);
  if (pages.some((page) => page.role)) throw new Error(t('封面与封底独立保留。', 'The front and back covers are retained independently.'));
  return pages;
}
export function insertSpread(draft: VersionInput, afterStart: number): VersionInput {
  const next = structuredClone(draft);
  const selected = afterStart < 0 ? [] : spreadPages(next, afterStart);
  const chapter = next.chapters.find((entry) => entry.id === selected[0]?.chapterId) ?? next.chapters[0];
  const chapterId = chapter?.id ?? crypto.randomUUID();
  if (!chapter) next.chapters.push({ id: chapterId, title: '', photoIds: [] });
  const back = next.pages.findIndex((page) => page.role === 'back');
  const index = afterStart < 0 ? next.pages[0]?.role === 'cover' ? 1 : 0 : selected[0]?.role === 'back' ? afterStart : afterStart + selected.length;
  const needsCompanion = index > 0 && !next.pages[index - 1]?.role && spreadPages(next, spreadStartForPage(next, index - 1)).length === 1;
  const blanks = Array.from({ length: needsCompanion ? 3 : 2 }, (): BookPage => ({ id: crypto.randomUUID(), chapterId, title: '', caption: '', items: [] }));
  next.pages.splice(back >= 0 ? Math.min(index, back) : index, 0, ...blanks);
  return withSpreadReferences(next);
}
export function deleteSpread(draft: VersionInput, start: number): VersionInput {
  const pages = bodySpread(draft, start);
  const next = structuredClone(draft); next.pages.splice(start, pages.length); return withSpreadReferences(next);
}
export function moveSpread(draft: VersionInput, start: number, offset: -1 | 1): VersionInput {
  const pages = bodySpread(draft, start);
  const starts = getSpreadStarts(draft);
  const destination = starts[starts.indexOf(start) + offset];
  if (destination === undefined || draft.pages[destination].role) throw new Error(t('已到正文边界。', 'This is the edge of the interior.'));
  const target = bodySpread(draft, destination);
  if (pages.length !== 2 || target.length !== 2) throw new Error(t('末尾单页需保留在正文末尾。', 'The final single page must remain at the end of the interior.'));
  return reorderSpread(draft, start, destination, offset < 0 ? 'before' : 'after');
}

export function reorderSpread(draft: VersionInput, start: number, target: number, position: 'before' | 'after'): VersionInput {
  const pages = bodySpread(draft, start);
  const destination = spreadPages(draft, target);
  if (pages.length !== 2) throw new Error(t('末尾单页需保留在正文末尾。', 'The final single page must remain at the end of the interior.'));
  if (start === target) return draft;
  const insertion = target + (position === 'after' ? destination.length : 0);
  const tail = getSpreadStarts(draft).find((entry) => !draft.pages[entry].role && spreadLength(draft, entry) === 1);
  const first = draft.pages[0]?.role === 'cover' ? 1 : 0;
  const back = draft.pages.findIndex((page) => page.role === 'back');
  const last = tail ?? (back >= 0 ? back : draft.pages.length);
  if (insertion < first || insertion > last) throw new Error(t('封面、封底与末尾单页位置固定。', 'The covers and final single page stay in place.'));
  const at = insertion > start ? insertion - pages.length : insertion;
  if (at === start) return draft;
  const next = { ...draft, pages: [...draft.pages] };
  const moving = next.pages.splice(start, pages.length);
  next.pages.splice(at, 0, ...moving);
  return withSpreadReferences(next);
}

export function reorderPoolPhoto(draft: VersionInput, photoId: string, targetId: string, position: 'before' | 'after'): VersionInput {
  if (photoId === targetId) return draft;
  const source = draft.pool.find((group) => group.photoIds.includes(photoId));
  const target = draft.pool.find((group) => group.photoIds.includes(targetId));
  if (!source || !target) throw new Error(t('照片已不在候选池中。', 'The photo is no longer in the pool.'));
  const pool = draft.pool.map((group) => {
    if (group !== source && group !== target) return group;
    const photoIds = group.photoIds.filter((id) => id !== photoId);
    if (group === target) photoIds.splice(photoIds.indexOf(targetId) + Number(position === 'after'), 0, photoId);
    return { ...group, photoIds };
  });
  return { ...draft, pool };
}
