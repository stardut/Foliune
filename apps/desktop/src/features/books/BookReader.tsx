import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, LayoutGrid, Maximize, Minimize, Pencil, X } from 'lucide-react';
import { IconButton } from '../../components/ui';
import { DropdownSelect } from '../../components/DropdownSelect';
import { templates, type VersionInput } from '../../lib/book-types';
import { revealContent } from '../../lib/content-reveal';
import { t } from '../../lib/i18n';
import { presentModal } from '../../lib/modal-stack';
import type { Photo } from '../../lib/types';
import { useReviewFullscreen } from '../use-review-fullscreen';
import { BookPageView } from './BookPageView';
import { bindingFor, pageSide } from './book-binding';
import { getSpreadStarts } from './book-spreads';
import { allowsBookPageKey, useBookPageTurn } from './use-book-page-turn';
import { switchBookMode } from './book-mode-motion';
import { useBookTitlebar } from './use-book-titlebar';
import { useShelfTransition } from './use-shelf-transition';

export function BookBackButton({ fromSearch, disabled, onClick }: {
  fromSearch?: boolean; disabled: boolean; onClick: () => void;
}) {
  const label = fromSearch ? t('返回搜索', 'Back to Search') : t('返回书架', 'Back to Bookshelf');
  return <button type="button" className="text-button book-back" aria-label={label} title={label} disabled={disabled} onClick={onClick}>
    <ChevronLeft size={16} aria-hidden="true" />{t('返回', 'Back')}
  </button>;
}

export function BookReader({ version, photos, title, dirty, initialPageIndex, onClose, onEdit, fromSearch, fromEditor, origin, getOrigin, onRelink }: {
  version: VersionInput; photos: Photo[]; title: string; dirty?: boolean; initialPageIndex: number; onClose: (pageIndex: number) => void;
  onEdit?: (pageIndex: number) => void; fromSearch?: boolean; fromEditor?: boolean; origin?: HTMLElement; getOrigin?: () => HTMLElement | undefined; onRelink?: (photo: Photo) => Promise<void>;
}) {
  const mac = useBookTitlebar();
  const dialog = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const hideTimer = useRef<number | undefined>(undefined);
  const titleId = useId();
  const [page, setPage] = useState(initialPageIndex);
  const [overview, setOverview] = useState(false);
  const [paper, setPaper] = useState(true);
  const [spread, setSpread] = useState(() => typeof window === 'undefined' || window.matchMedia('(min-width: 761px)').matches);
  const designed = !!version.binding || templates.some((template) => template.value === version.template);
  const material = designed && paper;
  const total = version.pages.length;
  const firstInterior = version.pages[0]?.role === 'cover' ? 1 : 0;
  const interiorCount = total - firstInterior - (version.pages.at(-1)?.role === 'back' ? 1 : 0);
  const currentPage = Math.max(0, Math.min(page, total - 1));
  const starts = spread ? getSpreadStarts(version) : version.pages.map((_, index) => index);
  const spreadIndex = Math.max(0, starts.findIndex((_, index) => currentPage < (starts[index + 1] ?? total)));
  const first = starts[spreadIndex] ?? 0;
  const visiblePages = version.pages.slice(first, starts[spreadIndex + 1]);
  const columns = spread && !visiblePages[0]?.role ? 2 : 1;
  const materialView = visiblePages[0]?.role ?? (columns === 2 ? 'spread' : 'single');
  const pageTurn = useBookPageTurn({ pageKey: `${overview}:${spread}:${paper}:${visiblePages.map((entry) => entry.id).join(':')}`, position: first });
  const chapters = version.chapters.filter((chapter) => version.pages.some((entry) => entry.chapterId === chapter.id && !entry.role));
  const currentChapter = version.pages[currentPage]?.chapterId || '';
  const chapterLabel = t('跳转章节', 'Jump to Chapter');
  const chapterOptions = chapters.map((chapter) => ({ value: chapter.id, label: chapter.title || t('未命名章节', 'Untitled Chapter') }));
  const screen = useReviewFullscreen('available', () => stage.current?.focus({ preventScroll: true }));
  const binding = bindingFor(version);

  function pageLabel(index: number) {
    const role = version.pages[starts[index]].role;
    if (role === 'cover') return t('封面', 'Cover');
    if (role === 'back') return t('封底', 'Back Cover');
    const start = starts[index] + 1 - firstInterior;
    const end = (starts[index + 1] ?? total) - firstInterior;
    return start === end ? String(start) : `${start}–${end}`;
  }
  function renderPage(index: number, thumbnail: boolean) {
    const entry = version.pages[index];
    return <BookPageView key={entry.id} page={entry} side={pageSide(version, index)} surface={material} binding={binding}
      previousPage={version.pages[index - 1]} nextPage={version.pages[index + 1]} template={version.template}
      pageWidth={version.pageWidth} pageHeight={version.pageHeight} photos={photos} number={index + 1}
      thumbnail={thumbnail} onRelink={thumbnail ? undefined : onRelink} />;
  }
  function move(direction: number) {
    const next = starts[Math.max(0, Math.min(starts.length - 1, spreadIndex + direction))];
    if (next !== undefined) setPage(next);
  }
  function pageDirection(event: MouseEvent<HTMLDivElement>) {
    const middle = event.currentTarget.getBoundingClientRect().left + event.currentTarget.clientWidth / 2;
    return first === 0 || event.clientX >= middle ? 1 : -1;
  }
  function hasInteractiveTarget(target: EventTarget | null) {
    return target instanceof Element && !!target.closest('button,a,input,textarea,select,[role="button"],[role="combobox"],[contenteditable="true"]');
  }
  function revealTools() {
    const element = dialog.current;
    if (!element) return;
    delete element.dataset.idle;
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => { element.dataset.idle = 'true'; }, 2200);
  }

  useLayoutEffect(() => {
    const previous = origin ?? (document.activeElement as HTMLElement | null);
    const element = dialog.current!;
    const dismissModal = presentModal(element);
    stage.current?.focus({ preventScroll: true });
    revealTools();
    const cancelReveal = origin || fromEditor ? undefined : revealContent([element]);
    return () => {
      dismissModal();
      window.clearTimeout(hideTimer.current);
      cancelReveal?.();
      previous?.focus({ preventScroll: true });
    };
  }, []);
  const closeReader = useShelfTransition(origin, stage, () => onClose(currentPage), getOrigin);
  useLayoutEffect(() => {
    if (!overview) return;
    const selected = stage.current?.querySelector<HTMLButtonElement>('[aria-current="page"]');
    selected?.focus({ preventScroll: true });
    selected?.scrollIntoView({ block: 'center' });
  }, [overview, spreadIndex, spread]);

  function readAt(index: number) {
    setPage(index);
    setOverview(false);
    stage.current?.focus({ preventScroll: true });
    revealTools();
  }
  function leave(action: () => void) {
    if (!screen.exit(() => { action(); return true; })) action();
  }
  function toggleFullscreen() {
    stage.current?.focus({ preventScroll: true });
    screen.toggle();
  }
  function escape() {
    if (overview) readAt(currentPage);
    else screen.exit();
  }

  return <dialog ref={dialog} className="book-reader" aria-labelledby={titleId} data-overview={overview || undefined}
    data-fullscreen={screen.fullscreen || undefined} onPointerMove={revealTools} onPointerDown={revealTools} onFocusCapture={revealTools}
    onCancel={(event) => { event.preventDefault(); escape(); }}
    onKeyDown={(event) => {
      revealTools();
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) escape();
        return;
      }
      if (!allowsBookPageKey(event)) return;
      if (screen.available && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        if (!event.repeat && !screen.transitioning) toggleFullscreen();
      }
      if (!total) return;
      if (['ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown'].includes(event.key)) { event.preventDefault(); move((event.key === 'ArrowRight' || event.key === 'PageDown' ? 1 : -1) * (event.shiftKey ? spread ? 5 : 10 : 1)); }
      if (event.key === 'Home' || event.key === 'End') { event.preventDefault(); setPage(event.key === 'Home' ? 0 : total - 1); }
    }}>
    <header className="book-reader-header" data-mac={mac || undefined} data-tauri-drag-region>
      <div className="book-header-identity">
        {onEdit ? <BookBackButton fromSearch={fromSearch} disabled={screen.transitioning} onClick={() => leave(closeReader)} />
          : <IconButton label={t('关闭阅读', 'Close Reader')} disabled={screen.transitioning} onClick={() => leave(closeReader)}><X size={16} /></IconButton>}
        <div className="book-header-title" data-tauri-drag-region="deep">
          <h2 id={titleId} title={title}>{title}{dirty && <span className="sr-only">{t(' · 未保存', ' · Unsaved')}</span>}</h2>
          {dirty && <span className="book-unsaved" aria-hidden="true" />}
        </div>
      </div>
      <div className="book-reader-options">
        {onEdit && <button type="button" className="book-mode-switch" disabled={screen.transitioning} onClick={() => leave(() => switchBookMode(dialog.current!, currentPage, () => onEdit(currentPage)))}>
          <span><Pencil size={15} />{t('编辑', 'Edit')}</span>
        </button>}
        <div className="book-header-tools">
          {(chapters.length > 1 || chapters[0]?.title.trim()) && <DropdownSelect label={chapterLabel} value={currentChapter} onChange={(chapterId) => {
            const index = version.pages.findIndex((entry) => entry.chapterId === chapterId && !entry.role);
            if (index >= 0) readAt(index);
          }} options={currentChapter ? chapterOptions : [{ value: '', label: chapterLabel, disabled: true }, ...chapterOptions]} />}
          {designed && <div className="book-reader-material" role="group" aria-label={t('阅读材质', 'Reading Material')}>
            <button type="button" aria-pressed={paper} onClick={() => setPaper(true)}>{t('纸张', 'Paper')}</button>
            <button type="button" aria-pressed={!paper} onClick={() => setPaper(false)}>{t('平面', 'Flat')}</button>
          </div>}
          {screen.available && <IconButton label={screen.fullscreen ? t('退出全屏', 'Exit Full Screen') : t('全屏阅读', 'Read Full Screen')}
            disabled={screen.transitioning} onClick={toggleFullscreen}>{screen.fullscreen ? <Minimize size={16} /> : <Maximize size={16} />}</IconButton>}
        </div>
      </div>
    </header>
    <div ref={stage} className="book-reader-stage" tabIndex={-1} role="group" aria-label={t('阅读页面', 'Reader')}>
      {overview ? <section className="book-reader-overview" aria-label={t('全书总览', 'Book Overview')}>
        <div className="book-desk-overview-grid">{starts.map((start, index) => {
          const pages = version.pages.slice(start, starts[index + 1]);
          return <button type="button" key={pages[0].id} className={index === spreadIndex ? 'active' : ''}
            aria-current={index === spreadIndex ? 'page' : undefined} onClick={() => readAt(start)}>
            <span aria-hidden="true" className={`book-desk-mini${pages.length === 1 ? ' is-single' : ''}`}>
              {pages.map((_, offset) => renderPage(start + offset, true))}
            </span>
            <span>{pageLabel(index)}</span>
          </button>;
        })}</div>
      </section> : <div className="book-reader-viewport" style={{ '--binding-user-color': binding.color, '--book-page-ratio': version.pageWidth / version.pageHeight, '--book-reader-columns': columns } as CSSProperties}>
        {total ? <div ref={pageTurn} className={`book-reader-pages book-page-turn-root${material ? ' book-material' : ''}`} data-binding={material ? version.template : undefined} data-view={material ? materialView : undefined} aria-label={spread ? t('双页阅读', 'Two-Page View') : t('单页阅读', 'Single-Page View')}
          onClick={(event) => { if (!event.defaultPrevented && !hasInteractiveTarget(event.target)) move(pageDirection(event)); }}
          onMouseMove={(event) => { const direction = pageDirection(event); event.currentTarget.style.cursor = hasInteractiveTarget(event.target) || starts[spreadIndex + direction] === undefined ? '' : direction < 0 ? 'w-resize' : 'e-resize'; }}>
          {visiblePages.map((_, index) => renderPage(first + index, false))}
          {columns === 2 && visiblePages.length === 1 && <div className="book-page book-reader-empty-page" data-template={version.template} aria-hidden="true">{designed && <span className="book-surface" aria-hidden="true" />}</div>}
        </div> : <div className="book-reader-empty" role="status"><h3>{t('这本画册还没有页面', 'This Book Has No Pages')}</h3><p>{t('返回照片池选片，然后一键成册。', 'Choose photos in the pool, then create your book.')}</p></div>}
      </div>}
    </div>
    <footer className="book-reader-footer">
      <nav className="book-reader-pagination" aria-label={t('阅读翻页', 'Page Navigation')}>
        <IconButton label={t('全书总览', 'Book Overview')} active={overview} disabled={!total} onClick={() => overview ? readAt(currentPage) : setOverview(true)}><LayoutGrid size={16} /></IconButton>
        <span className="book-reader-tool-divider" aria-hidden="true" />
        <IconButton label={t('向前 10 页（Shift+←）', 'Back 10 pages (Shift+←)')} disabled={!total || first === 0} onClick={() => move(spread ? -5 : -10)}><ChevronsLeft size={17} /></IconButton>
        <IconButton label={spread ? t('上一跨页', 'Previous Spread') : t('上一页', 'Previous Page')} disabled={!total || first === 0} onClick={() => move(-1)}><ChevronLeft size={19} /></IconButton>
        <span className="book-reader-counter" role="status" aria-live="polite" aria-atomic="true">
          {total ? pageLabel(spreadIndex) : '0'}{!visiblePages[0]?.role && <span> / {interiorCount}</span>}
        </span>
        <IconButton label={spread ? t('下一跨页', 'Next Spread') : t('下一页', 'Next Page')} disabled={!total || spreadIndex >= starts.length - 1} onClick={() => move(1)}><ChevronRight size={19} /></IconButton>
        <IconButton label={t('向后 10 页（Shift+→）', 'Forward 10 pages (Shift+→)')} disabled={!total || spreadIndex >= starts.length - 1} onClick={() => move(spread ? 5 : 10)}><ChevronsRight size={17} /></IconButton>
        <span className="book-reader-tool-divider" aria-hidden="true" />
        <div className="book-reader-mode" role="group" aria-label={t('阅读页模式', 'Page View')}>
          <button type="button" disabled={!total} className={!spread ? 'active' : ''} aria-pressed={!spread} onClick={() => setSpread(false)}>{t('单页', 'Single Page')}</button>
          <button type="button" disabled={!total} className={spread ? 'active' : ''} aria-pressed={spread} onClick={() => setSpread(true)}>{t('双页', 'Two Pages')}</button>
        </div>
      </nav>
    </footer>
    {screen.error && <p role="alert" className="book-reader-error">{screen.error}</p>}
  </dialog>;
}
