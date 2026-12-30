import { bindingFor, pageSide } from './book-binding';
import { Fragment, memo, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type MouseEvent, type KeyboardEvent } from 'react';
import { BookOpen, Images, ListFilter, Plus } from 'lucide-react';
import type { VersionInput } from '../../lib/book-types';
import type { Photo } from '../../lib/types';
import { t } from '../../lib/i18n';
import { BookPageView } from './BookPageView';
import { getSpreadStarts, type BookFrame } from './book-spreads';
import { BookColdLight, BookLiquidLens, useBookLiquidLens } from './BookLiquidLens';

export function spreadLabel(draft: VersionInput, start: number) {
  const page = draft.pages[start];
  return page?.role === 'cover' ? t('封面', 'Cover') : page?.role === 'back' ? t('封底', 'Back')
    : `${String(start).padStart(2, '0')} — ${String(Math.min(start + 1, draft.pages.length - 1)).padStart(2, '0')}`;
}

function photoPageLabel(draft: VersionInput, page: number) {
  const role = draft.pages[page].role;
  if (role) return role === 'cover' ? t('封面', 'Cover') : t('封底', 'Back');
  return String(page + (['draft', 'white', 'full', 'pair'].includes(draft.template) ? 1 : 0)).padStart(2, '0');
}

export const BookDeskThumbnail = memo(function BookDeskThumbnail({ draft, photos, start }: {
  draft: VersionInput; photos: Photo[]; start: number;
}) {
  const pages = draft.pages[start]?.role ? [start] : [start, start + 1].filter((index) => draft.pages[index] && !draft.pages[index].role);
  return <span className={`book-desk-mini${pages.length === 1 ? ' is-single' : ''}`}>
    {pages.map((index) => <BookPageView side={pageSide(draft,index)} binding={bindingFor(draft)} key={draft.pages[index].id} thumbnail page={draft.pages[index]}
      previousPage={draft.pages[index - 1]} nextPage={draft.pages[index + 1]} template={draft.template}
      pageWidth={draft.pageWidth} pageHeight={draft.pageHeight} photos={photos} number={index + 1} />)}
  </span>;
});

interface NavigatorProps {
  draft: VersionInput; photos: Photo[]; start: number; selected: BookFrame | null; overview: boolean; tray: boolean; busy: boolean; dragging: boolean; sortingPhotos: boolean;
  onTray: (show: boolean) => void; onSelect: (start: number, selection?: BookFrame) => void; onInsert: () => void;
  onPhotoPointerDown: (event: PointerEvent, id: string) => void;
  onSpreadPointerDown: (event: PointerEvent, start: number) => void;
  onSpreadContextMenu: (event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>, spreadId: string) => void;
  onPhotoContextMenu: (event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>, photoId: string) => void;
}

export const BookDeskNavigator = memo(function BookDeskNavigator({
  draft, photos, start, selected, overview, tray, busy, dragging, sortingPhotos, onTray, onSelect, onInsert,
  onPhotoPointerDown, onSpreadPointerDown, onSpreadContextMenu, onPhotoContextMenu,
}: NavigatorProps) {
  const [unusedOnly, setUnusedOnly] = useState(false);
  const liquid = useBookLiquidLens(overview ? null : tray ? 1 : 0, 'x', (index) => onTray(index === 1));
  const film = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (tray && (!dragging || sortingPhotos)) return;
    const track = film.current;
    if (!track) return;
    const revealActive = () => {
      const active = track.querySelector<HTMLElement>('[aria-current="page"]');
      if (!active || !track.clientWidth) return;
      const outer = track.getBoundingClientRect(), inner = active.getBoundingClientRect();
      if (inner.left < outer.left + 6) track.scrollLeft += inner.left - outer.left - 6;
      else if (inner.right > outer.right - 6) track.scrollLeft += inner.right - outer.right + 6;
    };
    revealActive();
    const observer = new ResizeObserver(revealActive);
    observer.observe(track);
    return () => observer.disconnect();
  }, [start, tray, dragging, sortingPhotos, overview]);
  const starts = useMemo(() => getSpreadStarts(draft), [draft]);
  const used = useMemo(() => {
    const locations = new Map<string, { spread: number; frame: BookFrame }[]>();
    starts.forEach((entry, index) => {
      for (let page = entry; page < (starts[index + 1] ?? draft.pages.length); page++) {
        draft.pages[page].items.forEach(({ photoId }, item) => {
          const positions = locations.get(photoId) ?? [];
          positions.push({ spread: entry, frame: { page, item } });
          locations.set(photoId, positions);
        });
      }
    });
    return locations;
  }, [draft, starts]);
  const available = useMemo(() => {
    const pool = new Set(draft.pool.flatMap((group) => group.photoIds));
    const photoMap = new Map(photos.map((photo) => [photo.id, photo]));
    return [...pool].flatMap((id) => {
      const photo = photoMap.get(id);
      return photo && (!unusedOnly || !used.has(id)) ? [photo] : [];
    });
  }, [draft, photos, unusedOnly, used]);

  const openSpreadMenu = (event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>, entry: number) => {
    event.preventDefault(); event.stopPropagation();
    onSpreadContextMenu(event, draft.pages[entry].id);
  };
  const openPhotoMenu = (event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>, photoId: string) => {
    event.preventDefault(); event.stopPropagation();
    onPhotoContextMenu(event, photoId);
  };
  const isMenuKey = (event: KeyboardEvent<HTMLElement>) => event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10');

  if (overview) return <section className="book-desk-overview" data-book-reorder-scroll aria-label={t('全书总览', 'Book Overview')}>
    <header>
      <h2>{t('全书总览', 'Book Overview')} <span>{starts.length} {t('跨', 'spreads')}</span></h2>
      <button type="button" className="button" disabled={busy} onClick={onInsert}>
        <Plus size={14} />{t('插入空白跨页', 'Insert Blank Spread')}
      </button>
    </header>
    <div className="book-desk-overview-grid">{starts.map((entry) => <button type="button"
      key={draft.pages[entry].id} data-book-spread={entry} className={entry === start ? 'active' : ''}
      aria-current={entry === start ? 'page' : undefined} disabled={busy}
      onContextMenu={(event) => openSpreadMenu(event, entry)}
      onKeyDown={(event) => { if (isMenuKey(event)) openSpreadMenu(event, entry); }}
      onPointerDown={(event) => onSpreadPointerDown(event, entry)} onClick={() => onSelect(entry)}>
      <BookDeskThumbnail draft={draft} photos={photos} start={entry} />
      <span>{spreadLabel(draft, entry)}</span>
    </button>)}</div>
  </section>;

  return <footer className={`book-desk-bottom${tray ? ' has-tray' : ''}${dragging ? ' is-dragging' : ''}`}>
    <BookColdLight />
    <div ref={liquid.trackRef} className="book-desk-content-switch book-liquid-switch" role="group" aria-label={t('底部内容', 'Bottom Content')}>
      <BookColdLight />
      <BookLiquidLens lensRef={liquid.lensRef} />
      <button type="button" aria-pressed={!tray} className={!tray ? 'active' : ''} onClick={() => onTray(false)}>
        <BookOpen size={15} />{t('跨页', 'Spreads')}
      </button>
      <button type="button" aria-pressed={tray} className={tray ? 'active' : ''} onClick={() => onTray(true)}>
        <Images size={15} />{t('照片', 'Photos')}
      </button>
    </div>
    <div className="book-desk-track-slot">
      <div className="book-desk-tray-photos" data-book-reorder-scroll hidden={!tray} aria-label={t('画册照片', 'Book Photos')}>
        {available.map((photo) => {
          const locations = used.get(photo.id);
          const current = locations?.findIndex(({ frame }) => frame.page === selected?.page && frame.item === selected?.item) ?? -1;
          const shown = current >= 0 ? locations![current] : locations?.find(({ spread }) => spread === start) ?? locations?.[0];
          const target = current >= 0 ? locations![(current + 1) % locations!.length] : shown;
          const name = photo.title || photo.originalName;
          const role = shown && draft.pages[shown.frame.page].role;
          const pageLabel = shown && (role === 'cover' ? t('封', 'C') : role === 'back' ? t('底', 'B') : photoPageLabel(draft, shown.frame.page));
          const label = target === undefined ? name : t(`${name} · 已入册，${locations!.length} 处 · 定位至 ${photoPageLabel(draft, target.frame.page)} · 位置 ${target.frame.item + 1}`, `${name} · In book, ${locations!.length} locations · Show ${photoPageLabel(draft, target.frame.page)} · Position ${target.frame.item + 1}`);
          return <button key={photo.id} type="button" data-book-tray-photo={photo.id} disabled={busy}
          aria-label={label} title={label} className={target !== undefined ? 'is-used' : ''}
          onContextMenu={(event) => openPhotoMenu(event, photo.id)}
          onKeyDown={(event) => { if (isMenuKey(event)) openPhotoMenu(event, photo.id); }}
          onPointerDown={(event) => onPhotoPointerDown(event, photo.id)}
          onClick={() => { if (target) onSelect(target.spread, target.frame); }}>
          {photo.thumbnailAvailable ? <img draggable={false} src={photo.thumbnailUrl} alt="" />
            : <span>{t('缩略图不可用', 'Thumbnail unavailable')}</span>}
          {shown && <span className={`book-desk-tray-used${locations!.length > 1 ? ' is-repeated' : ''}`} aria-hidden="true">{pageLabel}</span>}
        </button>; })}
        {!available.length && <p>{unusedOnly ? t('没有未使用照片', 'No unused photos') : t('暂无照片', 'No photos')}</p>}
      </div>
      <nav className={`book-desk-film${dragging && tray && !sortingPhotos ? ' is-recalled' : ''}`}
        hidden={tray && (!dragging || sortingPhotos)} aria-label={t('跨页导航', 'Spread Navigation')}>
        <div ref={film} className="book-desk-film-scroll" data-book-reorder-scroll>{starts.map((entry) => <Fragment key={draft.pages[entry].id}>
          <button type="button" data-book-spread={entry} aria-current={entry === start ? 'page' : undefined}
            className={entry === start ? 'active' : ''} disabled={busy}
            onContextMenu={(event) => openSpreadMenu(event, entry)}
            onKeyDown={(event) => { if (isMenuKey(event)) openSpreadMenu(event, entry); }}
            onPointerDown={(event) => onSpreadPointerDown(event, entry)} onClick={() => onSelect(entry)}>
            <BookDeskThumbnail draft={draft} photos={photos} start={entry} />
            <span>{spreadLabel(draft, entry)}</span>
          </button>
          {(!draft.pages[entry].role || draft.pages[entry].role === 'cover') &&
            <span className="book-desk-insert-gap" data-book-insert-after={entry}
              aria-label={t('在此插入跨页', 'Insert spread here')}><Plus size={12} /></span>}
        </Fragment>)}</div>
      </nav>
    </div>
    <button type="button" hidden={!tray} className="book-desk-tray-filter" aria-pressed={unusedOnly}
      aria-label={t('仅显示未使用', 'Show unused photos only')} title={t('仅显示未使用', 'Show unused photos only')}
      onClick={() => setUnusedOnly(!unusedOnly)}><BookColdLight /><ListFilter size={16} /></button>
  </footer>;
});
