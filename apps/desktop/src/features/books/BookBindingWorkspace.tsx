import { useRef, useState, type CSSProperties } from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Plus } from 'lucide-react';
import type { BookBinding, VersionInput } from '../../lib/book-types';
import type { LibrarySnapshot, Photo } from '../../lib/types';
import { t } from '../../lib/i18n';
import { IconButton, Modal } from '../../components/ui';
import { PhotoSourceDialog } from '../../components/PhotoSourceDialog';
import { BookPageView } from './BookPageView';
import { BookBindingModel } from './BookBindingModel';
import { BookBindingPanel, type BindingTab } from './BookBindingPanel';
import { BookColdLight, BookLiquidLens, useBookLiquidLens } from './BookLiquidLens';
import { bindingFor, changeBinding } from './book-binding';
import { getSpreadStarts } from './book-spreads';
import { allowsBookPageKey, useBookPageTurn } from './use-book-page-turn';
import './book-binding-workspace.css';
type View = '3d' | 'front' | 'back' | 'open';
export interface BindingLocation {
  tab: BindingTab;
  view: View;
  position: number;
}
interface Props {
  location: BindingLocation;
  onLocationChange: (location: BindingLocation) => void;
  draft: VersionInput;
  photos: Photo[];
  snapshot: LibrarySnapshot;
  busy: boolean;
  onChange: (draft: VersionInput) => void;
  onSnapshot: (snapshot: LibrarySnapshot) => void;
  onBusyChange: (busy: boolean) => void;
  onCreate: () => void;
  onEdit: (page: number) => void;
  onGestureStart: () => void;
  onGestureEnd: () => void;
}
export function BookBindingWorkspace({
  location, onLocationChange, draft, photos, snapshot, busy, onChange,
  onSnapshot, onBusyChange, onCreate, onEdit, onGestureStart, onGestureEnd,
}: Props) {
  const { tab, view, position } = location;
  const paperPreview = useRef<HTMLDivElement>(null);
  const [viewRevision, setViewRevision] = useState(0);
  const setView = (value: View) => {
    onLocationChange({ ...location, view: value });
    setViewRevision((revision) => revision + 1);
  };
  const setPosition = (value: number) => onLocationChange({ ...location, position: value });
  const [picking, setPicking] = useState<'cover' | 'back' | null>(null);
  const [library, setLibrary] = useState(false);
  const binding = bindingFor(draft);
  const starts = getSpreadStarts(draft).filter((start) => !draft.pages[start].role);
  const at = Math.min(position, Math.max(0, starts.length - 1)), first = starts[at];
  const entries = first === undefined ? [] : draft.pages.slice(first, starts[at + 1] ?? draft.pages.length).filter((page) => !page.role).slice(0, 2);
  const firstNumber = draft.pages.slice(0, first ?? 0).filter((page) => !page.role).length + 1;
  const pageRange = entries.length > 1
    ? `${String(firstNumber).padStart(2, '0')} — ${String(firstNumber + entries.length - 1).padStart(2, '0')}`
    : String(firstNumber).padStart(2, '0');
  const pageTurn = useBookPageTurn({ pageKey: `binding:${tab}:${entries.map((page) => page.id).join(':')}`, position: first ?? 0, disabled: tab === 'cover' });
  const tabs = useBookLiquidLens(tab === 'cover' ? 0 : tab === 'paper' ? 1 : 2, 'x');
  const views = useBookLiquidLens(['3d', 'front', 'back', 'open'].indexOf(view), 'x');
  function chooseTab(value: BindingTab) {
    onLocationChange({ ...location, tab: value });
    if (value !== 'cover')
      window.requestAnimationFrame(() => paperPreview.current?.focus({ preventScroll: true }));
  }
  const patch = (value: Partial<BookBinding>) => {
    if (Object.entries(value).every(([key, entry]) => binding[key as keyof BookBinding] === entry)) return;
    onChange(changeBinding(draft, value, photos));
  };
  const move = (offset: number) => setPosition(Math.max(0, Math.min(starts.length - 1, at + offset)));
  const poolIds = new Set(draft.pool.flatMap((group) => group.photoIds));
  function accept(photoId: string) {
    if (!picking)
      return;
    const adding = !draft.pages.find((page) => page.role === picking)?.items.length;
    const next = {
      ...draft,
      pages: draft.pages.map((page) => {
        if (page.role !== picking) return page;
        const items = page.items.length
          ? page.items.map((item, index) => index ? item : { ...item, photoId })
          : [{ photoId, x: 12, y: 30, width: 76, height: 53, cropX: 50, cropY: 50, fit: 'contain' as const }];
        return { ...page, items };
      }),
    };
    const initialStyle = binding.style === 'original' ? 'inset' : 'original';
    onChange(adding && picking === 'cover' ? changeBinding({ ...next, binding: { ...binding, style: initialStyle } }, { style: binding.style }, photos) : next);
    setPicking(null);
    setLibrary(false);
  }
  if (!draft.pages.length)
    return <div className="book-binding-empty">
      <h2>
        {t('从照片成册', 'Begin with photographs')}
      </h2>
      <button
        type="button"
        className="button button-primary"
        disabled={busy || !poolIds.size}
        onClick={onCreate}
      >
        {t('一键成册', 'Create book')}
      </button>
    </div>;
  return <section
    className="book-binding-workspace"
    aria-label={t('装帧', 'Binding')}
    onKeyDown={(event) => {
      if (tab === 'cover' || busy || !starts.length || !allowsBookPageKey(event))
        return;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        event.stopPropagation();
        move((event.key === 'ArrowRight' ? 1 : -1) * (event.shiftKey ? 5 : 1));
      }
      if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault();
        setPosition(event.key === 'Home' ? 0 : starts.length - 1);
      }
    }}
  >

    <div className="binding-stage">

      {tab === 'cover' ? <div className="binding-model-host">
        <BookBindingModel
          draft={draft}
          photos={photos}
          binding={binding}
          view={view}
          viewRevision={viewRevision}
          onView={setView}
        />
      </div> : <div
        ref={paperPreview}
        className="binding-paper-preview"
        tabIndex={0}
        aria-label={t('内页预览，左右键翻页，Shift 快速翻页', 'Interior preview; arrows to turn, Shift for ten pages')}
      >

        <div
          ref={pageTurn}
          className="binding-paper-spread book-page-turn-root book-material"
          data-binding={draft.template}
          data-view={entries.length === 2 ? 'spread' : 'single'}
          style={{ '--binding-ratio': draft.pageWidth / draft.pageHeight, '--binding-columns': entries.length || 1 } as CSSProperties}
        >
          {entries.map((page, index) => <BookPageView
            key={page.id}
            page={page}
            previousPage={draft.pages[first + index - 1]}
            nextPage={draft.pages[first + index + 1]}
            template={draft.template}
            pageWidth={draft.pageWidth}
            pageHeight={draft.pageHeight}
            photos={photos}
            number={first + index + 1}
            binding={binding}
          />)}
        </div>

      </div>}

      {tab === 'cover' ? <div
        ref={views.trackRef}
        className="binding-view-switch book-liquid-switch"
        role="group"
        aria-label={t('装帧视角', 'Binding view')}
      >
        <BookColdLight />
        <BookLiquidLens lensRef={views.lensRef} />
        {([['3d', '立体', '3D'], ['front', '正面', 'Front'], ['back', '背面', 'Back'], ['open', '展开', 'Open']] as const).map(([value, zh, en]) => <button
          type="button"
          key={value}
          aria-pressed={view === value}
          className={view === value ? 'active' : ''}
          onClick={() => setView(value)}
        >
          {t(zh, en)}
        </button>)}
      </div> : <nav
        className="binding-pagination"
        aria-label={t('装帧内页翻页', 'Interior pages')}
      >
        <IconButton
          label={t('向前 10 页（Shift+←）', 'Back 10 pages (Shift+←)')}
          disabled={at === 0 || !entries.length}
          onClick={() => move(-5)}
        >
          <ChevronsLeft size={16} />
        </IconButton>
        <IconButton
          label={t('上一跨页', 'Previous spread')}
          disabled={at === 0 || !entries.length}
          onClick={() => move(-1)}
        >
          <ChevronLeft size={18} />
        </IconButton>
        <span role="status">
          {entries.length ? pageRange : '—'}
        </span>
        <IconButton
          label={t('下一跨页', 'Next spread')}
          disabled={at === starts.length - 1 || !entries.length}
          onClick={() => move(1)}
        >
          <ChevronRight size={18} />
        </IconButton>
        <IconButton
          label={t('向后 10 页（Shift+→）', 'Forward 10 pages (Shift+→)')}
          disabled={at === starts.length - 1 || !entries.length}
          onClick={() => move(5)}
        >
          <ChevronsRight size={16} />
        </IconButton>
      </nav>}

    </div>

    <aside className="binding-panel">

      <div
        ref={tabs.trackRef}
        className="binding-panel-tabs book-liquid-switch"
        role="tablist"
        aria-label={t('装帧设置', 'Binding settings')}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')
            return;
          event.preventDefault();
          event.stopPropagation();
          const entries: BindingTab[] = ['cover', 'paper', 'folio'];
          chooseTab(entries[(entries.indexOf(tab) + (event.key === 'ArrowRight' ? 1 : 2)) % 3]);
        }}
      >
        <BookColdLight />
        <BookLiquidLens lensRef={tabs.lensRef} />
        {([['cover', '封面', 'Cover'], ['paper', '纸张', 'Paper'], ['folio', '页码', 'Numbers']] as const).map(([value, zh, en]) => <button
          type="button"
          key={value}
          role="tab"
          aria-selected={tab === value}
          className={tab === value ? 'active' : ''}
          tabIndex={tab === value ? 0 : -1}
          onClick={() => chooseTab(value)}
        >
          {t(zh, en)}
        </button>)}
      </div>

      <BookBindingPanel
        draft={draft}
        photos={photos}
        binding={binding}
        tab={tab}
        busy={busy}
        onPatch={patch}
        onGestureStart={onGestureStart}
        onGestureEnd={onGestureEnd}
        onText={(role, field, value) => onChange({ ...draft, pages: draft.pages.map((page) => page.role === role ? { ...page, [field]: value } : page) })}
        onEdit={(role) => {
          const page = draft.pages.findIndex((page) => page.role === role);
          if (page >= 0) onEdit(page);
        }}
        onPick={(role) => { setLibrary(false); setPicking(role); }}
      />

    </aside>

    {picking && !library && <Modal
      title={t('封面照片', 'Cover photograph')}
      onClose={() => setPicking(null)}
    >
      <div className="binding-photo-picker">
        {photos.filter((photo) => poolIds.has(photo.id)).map((photo) => <button
          key={photo.id}
          type="button"
          aria-label={photo.title || photo.originalName}
          onClick={() => accept(photo.id)}
        >
          {photo.thumbnailAvailable ? <img
            src={photo.thumbnailUrl}
            alt=""
          /> : <span>
            {photo.title || photo.originalName}
          </span>}
        </button>)}
      </div>
      <div className="form-actions">
        <button
          type="button"
          className="button"
          onClick={() => setLibrary(true)}
        >
          <Plus size={14} />
          {t('从图库选择', 'Choose from library')}
        </button>
      </div>
    </Modal>}

    {picking && library && <PhotoSourceDialog
      snapshot={snapshot}
      library="collection"
      maxSelection={1}
      onBusyChange={onBusyChange}
      onClose={() => { setPicking(null); setLibrary(false); }}
      onConfirm={({ photoIds, snapshot: next }) => {
        if (next) onSnapshot(next);
        if (photoIds[0]) accept(photoIds[0]);
      }}
    />}

  </section>;
}
