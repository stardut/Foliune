import { t } from '../../lib/i18n';
import { Plus } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Busy, EmptyState, Modal, WorkspaceHeader } from '../../components/ui';
import * as api from '../../lib/book-api';
import type { BookDetail, BookSummary, CreateBookInput } from '../../lib/book-types';
import type { LibrarySnapshot, Photo } from '../../lib/types';
import { useContextMenu, type ContextMenuPosition } from '../use-context-menu';
import { BookShelfVolume } from './BookShelfVolume';
import { BookCreator } from './BookCreator';
import { BookEditor } from './BookEditor';
import { BookReader } from './BookReader';
import './books.css';

type BookEntry = { mode: 'read'; origin: HTMLElement } | { mode: 'edit'; initialPageIndex?: number };

export function BookWorkspace({ snapshot, photos, onSnapshot, onPlay, onDirtyChange, onRelink, onBusyChange, initialBook, onBackToSearch, externalRevision = 0 }: {
  snapshot: LibrarySnapshot; photos: Photo[]; onSnapshot: (snapshot: LibrarySnapshot) => void; onPlay?: (photoIds: string[]) => void; onDirtyChange?: (dirty: boolean) => void;
  onBusyChange?: (busy: boolean) => void; onRelink?: (photo: Photo) => Promise<void>; initialBook?: BookDetail; onBackToSearch?: () => void; externalRevision?: number;
}) {
  const [books, setBooks] = useState<BookSummary[]>([]);
  const shelf = useRef<HTMLDivElement>(null);
  const [shelfPosition, setShelfPosition] = useState<{ id: string; scrollTop: number }>();
  const [opened, setOpened] = useState<(BookEntry & { detail: BookDetail }) | null>(initialBook ? { mode: 'edit', detail: initialBook } : null);
  const detail = opened?.detail;
  const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  useEffect(() => { if (!detail) onBusyChange?.(busy); return () => { if (!detail) onBusyChange?.(false); }; }, [busy, detail, onBusyChange]);
  const [creating, setCreating] = useState(false); const [renaming, setRenaming] = useState<BookSummary | null>(null); const [name, setName] = useState('');
  const [deleting, setDeleting] = useState<BookSummary | null>(null);
  const photoMap = useMemo(() => new Map(photos.map((photo) => [photo.id, photo])), [photos]);
  const workCoverAvailability = useMemo(() => JSON.stringify(photos.filter((photo) => photo.availability)
    .map((photo) => [photo.id, photo.availability, photo.thumbnailAvailable])), [photos]);
  const loadedCoverAvailability = useRef(workCoverAvailability);
  const mounted = useRef(true);
  const editorDirty = useRef(false);
  const editorBusy = useRef(false);
  const [editorWorking, setEditorWorking] = useState(false);
  const reportEditorBusy = useCallback((working: boolean) => { editorBusy.current = working; setEditorWorking(working); onBusyChange?.(working); }, [onBusyChange]);
  const reportEditorDirty = useCallback((dirty: boolean) => {
    editorDirty.current = dirty;
    onDirtyChange?.(dirty);
  }, [onDirtyChange]);
  const loadedExternalRevision = useRef(externalRevision);
  const menuContext = JSON.stringify([detail?.book.id, creating, renaming?.id, deleting?.id]);
  const blocked = loading || busy || !!detail || creating || !!renaming || !!deleting;
  const menuState = useRef({ context: menuContext, blocked, books });
  menuState.current = { context: menuContext, blocked, books };
  const openMenu = useContextMenu('book', menuContext, setError);
  function coverFor(id: string) {
    return shelf.current?.querySelector<HTMLElement>(`[data-book-id="${CSS.escape(id)}"] .book-cover`) ?? undefined;
  }
  useLayoutEffect(() => {
    if (opened || !shelfPosition) return;
    setShelfPosition(undefined);
    const main = shelf.current?.closest('main');
    if (!main) return;
    main.scrollTop = shelfPosition.scrollTop;
    const cover = coverFor(shelfPosition.id);
    if (!cover) return;
    cover.focus({ preventScroll: true });
    // Saving can move the book to the first row of the shelf.
    const rect = cover.getBoundingClientRect();
    const viewport = main.getBoundingClientRect();
    if (rect.bottom <= viewport.top || rect.top >= viewport.bottom) cover.scrollIntoView({ block: 'nearest' });
  }, [opened, shelfPosition]);
  async function reload() {
    setLoading(true); setError('');
    try { const next = await api.listBooks(); if (mounted.current) { loadedCoverAvailability.current = workCoverAvailability; setBooks(next); } }
    catch (cause) { if (mounted.current) setError(message(cause)); }
    finally { if (mounted.current) setLoading(false); }
  }
  useEffect(() => { mounted.current = true; if (!initialBook) void reload(); return () => { mounted.current = false; }; }, [initialBook]);
  useEffect(() => {
    if (loadedExternalRevision.current === externalRevision || editorWorking) return;
    let active = true;
    void api.listBooks().then(async (next) => {
      if (!active || editorBusy.current) return;
      setBooks(next);
      const current = detail && next.find((book) => book.id === detail.book.id);
      if (detail && !editorDirty.current && current?.updatedAt !== detail.book.updatedAt) {
        const fresh = current ? await api.getBook(current.id) : null;
        if (!active || editorDirty.current || editorBusy.current) return;
        setOpened((previous) => previous?.detail === detail ? fresh && { ...previous, detail: fresh } : previous);
        if (!fresh) setError(t('画册已删除', 'This photo book has been deleted'));
      }
      loadedExternalRevision.current = externalRevision;
    }).catch((cause: unknown) => { if (active) setError(message(cause)); });
    return () => { active = false; };
  }, [externalRevision, detail, editorWorking]);
  useEffect(() => {
    if (blocked || loadedCoverAvailability.current === workCoverAvailability) return;
    let active = true;
    void api.listBooks().then((next) => {
      if (!active) return;
      loadedCoverAvailability.current = workCoverAvailability;
      setBooks(next);
    }).catch((cause) => { if (active) setError(message(cause)); });
    return () => { active = false; };
  }, [blocked, workCoverAvailability]);
  async function perform(task: () => Promise<void>) {
    setBusy(true); setError('');
    try { await task(); }
    catch (cause) { if (mounted.current) setError(message(cause)); }
    finally { if (mounted.current) setBusy(false); }
  }
  function changed(next: BookDetail) { setOpened({ mode: 'edit', detail: next }); setBooks((previous) => [next.book, ...previous.filter((b) => b.id !== next.book.id)]); }
  async function create(input: CreateBookInput) {
    setBusy(true); try { const next = await api.createBook(input); if (mounted.current) { setShelfPosition({ id: next.book.id, scrollTop: 0 }); changed(next); setCreating(false); } }
    finally { if (mounted.current) setBusy(false); }
  }
  async function rename(event: FormEvent) {
    event.preventDefault(); if (!renaming || busy) return;
    const id = renaming.id;
    await perform(async () => {
      const next = await api.renameBook(id, name, renaming.updatedAt);
      if (!mounted.current) return;
      setBooks((previous) => previous.map((b) => b.id === next.book.id ? next.book : b)); setRenaming(null);
    });
  }
  async function remove() {
    if (!deleting || busy) return;
    const id = deleting.id;
    await perform(async () => {
      const next = await api.deleteBook(id, deleting.updatedAt);
      if (!mounted.current) return;
      onSnapshot(next);
      setBooks((previous) => previous.filter((book) => book.id !== id));
      setDeleting(null);
    });
  }
  function showMenu(book: BookSummary, at: ContextMenuPosition, trigger: HTMLElement) {
    const context = menuContext;
    const target = () => menuState.current.books.find((item) => item.id === book.id);
    const allowed = () => menuState.current.context === context && !menuState.current.blocked && !!target();
    void openMenu([
      { id: 'read', text: t('阅读', 'Read'), disabled: blocked, allowed, run: () => openBook(book, { mode: 'read', origin: trigger }) },
      { id: 'edit', text: t('编辑', 'Edit'), disabled: blocked, allowed, run: () => openBook(book, { mode: 'edit' }) },
      { id: 'rename', text: t('重命名…', 'Rename…'), disabled: blocked, allowed, run: () => { const current = target(); if (current) { setRenaming(current); setName(current.title); } } },
      { id: 'delete', text: t('删除画册…', 'Delete Photo Book…'), disabled: blocked, allowed, run: () => { const current = target(); if (current) setDeleting(current); } },
    ], at, trigger);
  }
  function openBook(book: BookSummary, entry: BookEntry) {
    if (blocked) return;
    const context = menuContext;
    void perform(async () => {
      const next = await api.getBook(book.id);
      if (!mounted.current || menuState.current.context !== context) return;
      setShelfPosition({ id: book.id, scrollTop: shelf.current?.closest('main')?.scrollTop ?? 0 });
      setOpened({ ...entry, detail: next });
    });
  }
  if (opened?.mode === 'edit') return <BookEditor snapshot={snapshot} onSnapshot={onSnapshot} detail={opened.detail} initialPageIndex={opened.initialPageIndex} photos={photos} onChange={changed} onPlay={onPlay} onDirtyChange={reportEditorDirty} onBusyChange={reportEditorBusy} onRelink={onRelink}
    getOrigin={shelfPosition?.id === opened.detail.book.id ? () => coverFor(shelfPosition.id) : undefined}
    fromSearch={!!onBackToSearch} onBack={onBackToSearch ?? (() => { setOpened(null); void reload(); })} />;
  return <section className="book-workspace" aria-label={t('画册', 'Photo Book')}>
    <WorkspaceHeader title={t('画册', 'Books')}>
      <button type="button" className="button" disabled={busy} onClick={() => setCreating(true)}><Plus size={15} />{t('创建画册', 'Create Photo Book')}</button>
    </WorkspaceHeader>
    {error && <div className="book-error" role="alert"><span>{error}</span><button type="button" className="button" onClick={() => void reload()}>{t('重新读取', 'Reload')}</button></div>}
    {loading && !books.length ? <Busy label={t('正在读取书架', 'Loading bookshelf')} /> : !books.length ? <EmptyState title={t('还没有画册', 'No Photo Books Yet')} action={<button type="button" className="button" onClick={() => setCreating(true)}>{t('创建第一本画册', 'Create Your First Photo Book')}</button>} /> : <div className="book-shelf" ref={shelf}>{books.map((book) => {
      return <article className="book-card" key={book.id} data-book-id={book.id}
      onClick={(event) => {
        const origin = event.currentTarget.querySelector<HTMLButtonElement>('.book-cover');
        if (origin) openBook(book, { mode: 'read', origin });
      }}
      onContextMenu={(event) => {
        event.preventDefault(); event.stopPropagation();
        const trigger = event.currentTarget.querySelector<HTMLButtonElement>('.book-cover');
        if (trigger) showMenu(book, { x: event.clientX, y: event.clientY, source: 'mouse' }, trigger);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
        event.preventDefault(); event.stopPropagation();
        const trigger = event.currentTarget.querySelector<HTMLButtonElement>('.book-cover');
        if (trigger) { const rect = trigger.getBoundingClientRect(); showMenu(book, { x: rect.left + 24, y: rect.top + 32, source: 'position' }, trigger); }
      }}>
      <BookShelfVolume book={book} photoMap={photoMap} busy={busy} />
    </article>;
    })}</div>}
    {opened && <BookReader version={opened.detail.versions.find((version) => version.id === opened.detail.book.currentVersionId)!}
      photos={photos} title={opened.detail.book.title} initialPageIndex={0} origin={opened.origin} onRelink={onRelink}
      onEdit={(initialPageIndex) => setOpened((current) => current && { mode: 'edit', detail: current.detail, initialPageIndex })}
      onClose={() => setOpened(null)} />}
    {creating && <BookCreator busy={busy} onClose={() => setCreating(false)} onCreate={create} />}
    {renaming && <Modal title={t('重命名画册', 'Rename Photo Book')} onClose={() => setRenaming(null)}><form onSubmit={(event) => void rename(event)}><label>{t('画册名称', 'Book Title')}<input autoFocus value={name} maxLength={200} required onChange={(e) => setName(e.target.value)} /></label>{error && <p className="form-error" role="alert">{error}</p>}<div className="form-actions"><button className="button" type="button" onClick={() => setRenaming(null)}>{t('取消', 'Cancel')}</button><button className="button button-primary" type="submit" disabled={busy}>{t('保存', 'Save')}</button></div></form></Modal>}
    {deleting && <Modal title={t('删除画册？', 'Delete Photo Book?')} onClose={() => { if (!busy) setDeleting(null); }}><p>{t(`将删除《${deleting.title}》。仅在此画册使用的照片将从全局搜索和图库选片中移除，照片文件会保留。`, `Delete “${deleting.title}”? Photos used only in this book will be removed from global search and the photo picker. The photo files will be kept.`)}</p>{error && <p className="form-error" role="alert">{error}</p>}<div className="form-actions"><button type="button" className="button" autoFocus disabled={busy} onClick={() => setDeleting(null)}>{t('取消', 'Cancel')}</button><button type="button" className="button button-primary" disabled={busy} onClick={() => void remove()}>{t('确认删除', 'Confirm Delete')}</button></div></Modal>}
  </section>;
}
function message(cause: unknown) { return cause instanceof Error ? cause.message : String(cause); }
