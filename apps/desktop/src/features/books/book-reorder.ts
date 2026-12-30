import type { VersionInput } from '../../lib/book-types';
import { getSpreadStarts } from './book-spreads';

/** Keep the hit slots still while the photographs slide into their preview order. */
export function createBookReorderPreview(source: HTMLElement, selector: '[data-book-spread]' | '[data-book-tray-photo]') {
  const track = source.closest<HTMLElement>('.book-desk-film-scroll,.book-desk-tray-photos,.book-desk-overview-grid');
  if (!track) return null;
  const scroll = track.closest<HTMLElement>('[data-book-reorder-scroll]') ?? track;
  const initialScroll = { x: scroll.scrollLeft, y: scroll.scrollTop };
  const items = [...track.querySelectorAll<HTMLElement>(selector)];
  const from = items.indexOf(source);
  if (from < 0) return null;
  const rects = items.map((item) => item.getBoundingClientRect());
  const slots = new Map(items.map((item, index) => [item, rects[index]]));
  const grid = track.classList.contains('book-desk-overview-grid');
  const gap = items.length > 1 ? rects[1].left - rects[0].right : 0;
  let order = items.map((_, index) => index);
  const rect = (item: HTMLElement) => {
    const original = slots.get(item)!;
    return new DOMRect(original.left + initialScroll.x - scroll.scrollLeft, original.top + initialScroll.y - scroll.scrollTop, original.width, original.height);
  };
  const clear = () => {
    for (const item of items) {
      item.style.removeProperty('transform'); item.classList.remove('book-reorder-moving', 'book-reorder-placeholder');
      const insertion = item.nextElementSibling;
      if (insertion instanceof HTMLElement && insertion.matches('[data-book-insert-after]')) { insertion.style.removeProperty('transform'); insertion.classList.remove('book-reorder-moving'); }
    }
    order = items.map((_, index) => index);
  };
  return {
    rect,
    hit(x: number, y: number) {
      const bounds = scroll.getBoundingClientRect(), trackBounds = track.getBoundingClientRect();
      if (x < bounds.left || x > bounds.right || y < Math.max(bounds.top, trackBounds.top) || y > Math.min(bounds.bottom, trackBounds.bottom)) return null;
      let nearest = source, distance = Infinity;
      for (const item of items) {
        const slot = rect(item);
        const away = Math.hypot(Math.max(slot.left - x, 0, x - slot.right), Math.max(slot.top - y, 0, y - slot.bottom));
        if (away < distance) { nearest = item; distance = away; }
      }
      return nearest;
    },
    move(target: HTMLElement, position: 'before' | 'after') {
      const at = items.indexOf(target);
      if (at < 0) return;
      const next = items.map((_, index) => index).filter((index) => index !== from);
      const destination = at === from ? from : next.indexOf(at) + Number(position === 'after');
      next.splice(destination, 0, from);
      if (next.every((index, slot) => order[slot] === index)) return;
      order = next;
      let left = rects[0].left;
      next.forEach((index, slot) => {
        const item = items[index], original = rects[index];
        const x = (grid ? rects[slot].left : left) - original.left;
        const y = grid ? rects[slot].top - original.top : 0;
        item.classList.add('book-reorder-moving');
        item.classList.toggle('book-reorder-placeholder', index === from);
        item.style.transform = `translate3d(${x}px,${y}px,0)`;
        const insertion = item.nextElementSibling;
        if (insertion instanceof HTMLElement && insertion.matches('[data-book-insert-after]')) { insertion.classList.add('book-reorder-moving'); insertion.style.transform = item.style.transform; }
        left += original.width + gap;
      });
    },
    clear,
  };
}

export function bookReorderHit(x: number, y: number, sortingPhoto: boolean, sortingSpread: boolean) {
  const hit = document.elementFromPoint(x, y);
  const insertion = hit?.closest<HTMLElement>('[data-book-insert-after]');
  let trayPhoto = hit?.closest<HTMLElement>('[data-book-tray-photo]');
  const photoTrack = hit?.closest<HTMLElement>('.book-desk-tray-photos');
  if (!trayPhoto && photoTrack && sortingPhoto) {
    let distance = Infinity;
    for (const button of photoTrack.querySelectorAll<HTMLElement>('[data-book-tray-photo]')) {
      const rect = button.getBoundingClientRect(), away = Math.max(rect.left - x, 0, x - rect.right);
      if (away < distance) { trayPhoto = button; distance = away; }
    }
  }
  let spread = hit?.closest<HTMLElement>('[data-book-spread]');
  const spreadTrack = hit?.closest<HTMLElement>('.book-desk-film-scroll,.book-desk-overview-grid');
  if (!spread && !insertion && spreadTrack && sortingSpread) {
    let distance = Infinity;
    for (const button of spreadTrack.querySelectorAll<HTMLElement>('[data-book-spread]')) {
      const rect = button.getBoundingClientRect();
      const away = Math.hypot(Math.max(rect.left - x, 0, x - rect.right), Math.max(rect.top - y, 0, y - rect.bottom));
      if (away < distance) { spread = button; distance = away; }
    }
  }
  return { hit, insertion, trayPhoto, spread };
}

export function canInsertBookSpread(draft: VersionInput, target: number, position: 'before' | 'after') {
  const starts = getSpreadStarts(draft), at = starts.indexOf(target);
  const length = (starts[at + 1] ?? draft.pages.length) - target;
  const insertion = target + (position === 'after' ? length : 0);
  const tail = starts.find((entry, index) => !draft.pages[entry].role && (starts[index + 1] ?? draft.pages.length) - entry === 1);
  const back = draft.pages.findIndex((page) => page.role === 'back');
  return insertion >= (draft.pages[0]?.role === 'cover' ? 1 : 0) && insertion <= (tail ?? (back < 0 ? draft.pages.length : back));
}
