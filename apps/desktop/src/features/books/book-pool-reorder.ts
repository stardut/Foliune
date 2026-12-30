import type { BookChapter } from '../../lib/book-types';

export function poolPhotoRows(ids: string[], width: number, target: number, ratio: (id: string) => number) {
  const rows: { ids: string[]; height: number }[] = [];
  let row: string[] = [], sum = 0;
  const flush = (last = false) => {
    if (row.length) rows.push({ ids: row, height: Math.min(last ? target : Infinity, Math.max(1, width - (row.length - 1) * 6) / sum) });
    row = []; sum = 0;
  };
  for (const id of ids) {
    row.push(id); sum += ratio(id);
    if ((width - (row.length - 1) * 6) / sum <= target) flush();
  }
  flush(true);
  return rows;
}

/** Preview with compositor transforms: native drag keeps its original DOM node. */
export function createPoolReorderPreview(board: HTMLElement, pool: BookChapter[], movingIds: string[], targetHeight: number, ratio: (id: string) => number, free: boolean) {
  const moving = new Set(movingIds);
  const ordered = pool.flatMap((group) => group.photoIds).filter((id) => moving.has(id));
  const nodes = new Map([...board.children].map((element) => [element.id, element as HTMLElement]));
  const groups = pool.map((group) => {
    const node = nodes.get(`book-pool-group-${group.id}`)!;
    const content = node.querySelector<HTMLElement>('.book-pool-photos')!;
    const rect = node.getBoundingClientRect();
    return { group, node, rect, content: content.getBoundingClientRect(), width: content.clientWidth, minimum: node.style.minHeight, reserved: rect.height,
      photos: [...content.querySelectorAll<HTMLElement>('.book-pool-photo')].map((element) => ({ element, id: element.dataset.bookPoolItem!, rect: element.getBoundingClientRect(), group: group.id })) };
  });
  const photos = new Map(groups.flatMap((group) => group.photos.map((photo) => [photo.id, photo] as const)));
  const restorePhotos = () => {
    for (const { node, photos } of groups) {
      node.classList.remove('is-reorder-filled');
      for (const { element } of photos) { element.style.removeProperty('transform'); element.classList.remove('book-pool-reorder-moving', 'is-reorder-placeholder'); }
    }
  };
  const clear = () => {
    restorePhotos();
    for (const entry of groups) { entry.node.style.minHeight = entry.minimum; entry.reserved = entry.rect.height; }
  };
  let previewKey = '';
  return {
    hit(x: number, y: number) {
      let nearest: typeof groups[number] | undefined, bounds: DOMRect | undefined, distance = Infinity;
      for (const group of groups) {
        const rect = group.node.getBoundingClientRect();
        const away = Math.hypot(Math.max(rect.left - x, 0, x - rect.right), Math.max(rect.top - y, 0, y - rect.bottom));
        if (away < distance) { nearest = group; bounds = rect; distance = away; }
      }
      if (!nearest || !bounds) return null;
      const dx = bounds.left - nearest.rect.left, dy = bounds.top - nearest.rect.top;
      if (y > nearest.content.bottom + dy + 6) return { target: nearest.group.id, before: undefined, after: false };
      let target: typeof nearest.photos[number] | undefined;
      distance = Infinity;
      for (const photo of nearest.photos) {
        const away = Math.hypot(Math.max(photo.rect.left + dx - x, 0, x - photo.rect.right - dx), Math.max(photo.rect.top + dy - y, 0, y - photo.rect.bottom - dy));
        if (away < distance) { target = photo; distance = away; }
      }
      return { target: nearest.group.id, before: target?.id, after: !!target && x > target.rect.left + dx + target.rect.width / 2 };
    },
    move(target: string, before?: string, after = false) {
      if (before && moving.has(before)) { restorePhotos(); previewKey = ''; return; }
      const key = JSON.stringify([target, before, after]);
      if (key === previewKey) return;
      previewKey = key;
      const layouts = groups.map((entry) => {
        const ids = entry.group.photoIds.filter((id) => !moving.has(id));
        if (entry.group.id === target) {
          const at = before ? ids.indexOf(before) : ids.length;
          ids.splice(at < 0 ? ids.length : at + Number(after && !!before), 0, ...ordered);
        }
        const rows = poolPhotoRows(ids, entry.width, targetHeight, ratio);
        const height = rows.length ? rows.reduce((sum, row) => sum + row.height + 6, -6) : 110;
        // Never shrink a group during a gesture: targets keep their space under the pointer.
        const originalHeight = entry.group.photoIds.length ? entry.content.height : 110;
        entry.reserved = Math.max(entry.reserved, entry.rect.height - originalHeight + height);
        if (!free) entry.node.style.minHeight = `${entry.reserved}px`;
        return { entry, rows };
      });
      const positions = new Map(groups.map((entry) => {
        const rect = entry.node.getBoundingClientRect();
        return [entry.group.id, { x: rect.left - entry.rect.left, y: rect.top - entry.rect.top }] as const;
      }));
      for (const { entry, rows } of layouts) {
        entry.node.classList.toggle('is-reorder-filled', rows.length > 0);
        const offset = positions.get(entry.group.id)!;
        let top = entry.content.top + offset.y;
        for (const row of rows) {
          let left = entry.content.left + offset.x;
          for (const id of row.ids) {
            const photo = photos.get(id)!;
            const width = row.height * ratio(id), owner = positions.get(photo.group)!;
            photo.element.classList.add('book-pool-reorder-moving');
            photo.element.classList.toggle('is-reorder-placeholder', moving.has(id));
            photo.element.style.transform = `translate3d(${left - photo.rect.left - owner.x}px,${top - photo.rect.top - owner.y}px,0) scale(${width / photo.rect.width},${row.height / photo.rect.height})`;
            left += width + 6;
          }
          top += row.height + 6;
        }
      }
    },
    clear,
  };
}
