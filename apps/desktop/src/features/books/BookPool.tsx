import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, Check, CircleMinus, Eye, GripVertical, ImagePlus, LayoutGrid, ListOrdered, Minus, MoreHorizontal, Plus, X } from 'lucide-react';
import type { BookChapter } from '../../lib/book-types';
import type { LibrarySnapshot, Photo } from '../../lib/types';
import { t } from '../../lib/i18n';
import { PhotoImage } from '../../components/PhotoImage';
import { PhotoSourceDialog } from '../../components/PhotoSourceDialog';
import { Modal } from '../../components/ui';
import { PhotoReview } from '../PhotoReview';
import { useContextMenu, type ContextMenuAction, type ContextMenuPosition } from '../use-context-menu';
import { createPoolReorderPreview, poolPhotoRows } from './book-pool-reorder';
import './book-pool.css';

interface Props {
  pool: BookChapter[]; photos: Photo[]; snapshot: LibrarySnapshot;
  onSnapshot: (snapshot: LibrarySnapshot) => void; onChange: (pool: BookChapter[]) => void;
  busy: boolean; onBusyChange: (busy: boolean) => void;
  onDesign?: () => void; onQuickDesign?: () => void;
}
interface PhotoDrag { ids: string[]; target?: string; before?: string; after?: boolean }
const groupName = (group: BookChapter, index: number) => group.title.trim() || t(`第 ${index + 1} 组`, `Group ${index + 1}`);
const newGroup = (photoIds: string[] = []): BookChapter => ({ id: crypto.randomUUID(), title: '', photoIds });

export function BookPool({ pool, photos, snapshot, onSnapshot, onChange, busy, onBusyChange, onDesign, onQuickDesign }: Props) {
  const [free, setFree] = useState(false);
  const [thumbnailSize, setThumbnailSize] = useState(165);
  const options = useRef<HTMLDetailsElement>(null);
  const selectionOptions = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const closeOutside = (event: globalThis.PointerEvent) => {
      for (const ref of [options, selectionOptions]) if (ref.current && !ref.current.contains(event.target as Node)) ref.current.open = false;
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, []);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [picking, setPicking] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [drag, setDrag] = useState<PhotoDrag | null>(null);
  const [error, setError] = useState('');
  const [width, setWidth] = useState(900);
  const [heights, setHeights] = useState<Record<string, number>>({});
  const board = useRef<HTMLDivElement>(null);
  const dragRef = useRef<PhotoDrag | null>(null);
  const reorderPreview = useRef<ReturnType<typeof createPoolReorderPreview> | null>(null);
  useEffect(() => () => reorderPreview.current?.clear(), []);
  const groupDrag = useRef<{ id: string; clientX: number; clientY: number; x: number; y: number } | null>(null);
  const photoMap = useMemo(() => new Map(photos.map((photo) => [photo.id, photo])), [photos]);
  const ids = pool.flatMap((group) => group.photoIds);
  const idSet = new Set(ids);
  const selection = selected.filter((id) => idSet.has(id));
  const context = JSON.stringify([pool, busy]);
  const current = useRef(context); current.current = context;
  const menu = useContextMenu('photo', context, setError);
  const columns = width > 960 ? 2 : 1;
  const groupWidth = Math.max(240, Math.min(480, (width - 40 * (columns - 1)) / columns));
  const rowHeight = Math.max(240, ...Object.values(heights)) + 40;
  const position = (group: BookChapter, index: number) => ({ x: group.x ?? (index % columns) * (groupWidth + 40), y: group.y ?? Math.floor(index / columns) * rowHeight });
  const canvasHeight = Math.max(320, ...pool.map((group, index) => position(group, index).y + (heights[group.id] ?? 240) + 32));
  useLayoutEffect(() => {
    const node = board.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(node); setWidth(node.clientWidth || 900);
    return () => observer.disconnect();
  }, []);
  function commit(next: BookChapter[]) { if (!busy) onChange(next); }
  function focusGroup(id: string) {
    window.requestAnimationFrame(() => {
      const element = document.getElementById(`book-pool-group-${id}`);
      element?.scrollIntoView({ block: 'nearest' });
      element?.querySelector('input')?.focus({ preventScroll: true });
    });
  }
  function addGroup() { const group = newGroup(); commit([...pool, group]); focusGroup(group.id); }
  function rename(id: string, title: string) { commit(pool.map((group) => group.id === id ? { ...group, title } : group)); }
  function select(id: string, range = false) {
    const previous = selection[selection.length - 1];
    if (range && previous) {
      const bounds = [ids.indexOf(previous), ids.indexOf(id)].sort((a, b) => a - b);
      setSelected([...new Set([...selection, ...ids.slice(bounds[0], bounds[1] + 1)])]);
    } else setSelected(selection.includes(id) ? selection.filter((value) => value !== id) : [...selection, id]);
    setSelecting(true);
  }
  function remove(photoIds: string[]) {
    const removed = new Set(photoIds);
    commit(pool.map((group) => ({ ...group, photoIds: group.photoIds.filter((id) => !removed.has(id)) })));
    setSelected(selection.filter((id) => !removed.has(id)));
  }
  function movePhotos(photoIds: string[], target: string, before?: string, after = false) {
    if (busy || (before && photoIds.includes(before))) return;
    const moving = new Set(photoIds);
    const ordered = ids.filter((id) => moving.has(id));
    commit(pool.map((group) => {
      const photoIds = group.photoIds.filter((id) => !moving.has(id));
      if (group.id === target) {
        const index = before ? photoIds.indexOf(before) : photoIds.length;
        photoIds.splice(index < 0 ? photoIds.length : index + Number(after && !!before), 0, ...ordered);
      }
      return { ...group, photoIds };
    }));
    const focusId = ordered[0];
    window.requestAnimationFrame(() => {
      [...document.querySelectorAll<HTMLButtonElement>('[data-book-pool-photo]')].find((button) => button.dataset.bookPoolPhoto === focusId)?.focus({ preventScroll: true });
    });
  }
  function groupSelection(photoIds: string[]) {
    const picked = new Set(photoIds);
    const group = newGroup(ids.filter((id) => picked.has(id)));
    commit([...pool.map((item) => ({ ...item, photoIds: item.photoIds.filter((id) => !picked.has(id)) })), group]);
    setSelected([]); setSelecting(false); focusGroup(group.id);
  }
  function reorderGroup(id: string, offset: number) {
    const index = pool.findIndex((group) => group.id === id), target = index + offset;
    if (target < 0 || target >= pool.length) return;
    const next = [...pool]; [next[index], next[target]] = [next[target], next[index]]; commit(next);
  }
  function stepPhoto(id: string, offset: number) {
    const group = pool.find((item) => item.photoIds.includes(id));
    if (!group) return;
    const index = group.photoIds.indexOf(id), next = group.photoIds[index + offset];
    if (next) movePhotos([id], group.id, next, offset > 0);
  }
  function openPhotoMenu(id: string, at: ContextMenuPosition, trigger: HTMLElement) {
    const scope = selection.includes(id) ? selection : [id];
    const allowed = () => current.current === context && !busy;
    const action = (key: string, text: string, run: () => void, disabled = false): ContextMenuAction => ({ id: key, text, run, allowed, disabled });
    const group = pool.find((item) => item.photoIds.includes(id));
    void menu([
      action('preview', t('查看大图', 'View Photo'), () => setPreview(id), !photoMap.has(id)),
      action('select', t('选择照片', 'Select Photo'), () => { setSelecting(true); setSelected(selection.includes(id) ? selection : [id]); }),
      action('earlier', t('向前移动', 'Move Earlier'), () => stepPhoto(id, -1), scope.length !== 1 || group?.photoIds[0] === id),
      action('later', t('向后移动', 'Move Later'), () => stepPhoto(id, 1), scope.length !== 1 || group?.photoIds.at(-1) === id),
      ...pool.filter((item) => item.id !== group?.id || scope.length > 1).map((item, index) => action(`move-${index}`, t(`移至 ${groupName(item, pool.indexOf(item))}`, `Move to ${groupName(item, pool.indexOf(item))}`), () => movePhotos(scope, item.id))),
      action('group', t('移至新分组', 'Move to New Group'), () => groupSelection(scope)),
      action('remove', scope.length > 1 ? t(`移除 ${scope.length} 张照片`, `Remove ${scope.length} Photos`) : t('移除照片', 'Remove Photo'), () => remove(scope)),
    ], at, trigger);
  }
  function openGroupMenu(group: BookChapter, at: ContextMenuPosition, trigger: HTMLElement) {
    const index = pool.indexOf(group);
    const allowed = () => current.current === context && !busy;
    const action = (id: string, text: string, run: () => void, disabled = false): ContextMenuAction => ({ id, text, run, allowed, disabled });
    void menu([
      action('add', t('添加照片', 'Add Photos'), () => setPicking(group.id)),
      action('select-group', t('选择组内照片', 'Select Group Photos'), () => { setSelecting(true); setSelected(group.photoIds); }, !group.photoIds.length),
      action('previous-group', t('分组向前', 'Move Group Earlier'), () => reorderGroup(group.id, -1), index === 0),
      action('next-group', t('分组向后', 'Move Group Later'), () => reorderGroup(group.id, 1), index === pool.length - 1),
      action('delete-group', t('删除分组', 'Delete Group'), () => { if (group.photoIds.length) setDeleting(group.id); else commit(pool.filter((item) => item.id !== group.id)); }),
    ], at, trigger);
  }
  function keyboard(event: KeyboardEvent<HTMLButtonElement>, id: string) {
    if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
      event.preventDefault(); const rect = event.currentTarget.getBoundingClientRect();
      openPhotoMenu(id, { x: rect.left + 12, y: rect.top + 12, source: 'position' }, event.currentTarget);
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
      event.preventDefault(); setSelecting(true); setSelected(ids);
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault(); if (!busy) remove(selection.includes(id) ? selection : [id]);
    } else if (event.key === 'Escape') { setSelecting(false); setSelected([]); }
    else if (event.altKey && ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown'].includes(event.key)) {
      event.preventDefault(); if (busy) return;
      const offset = ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 1;
      if (event.shiftKey) {
        const index = pool.findIndex((group) => group.photoIds.includes(id));
        if (pool[index + offset]) movePhotos(selection.includes(id) ? selection : [id], pool[index + offset].id);
      } else stepPhoto(id, offset);
    }
  }
  function dragStart(event: DragEvent, id: string) {
    if (busy) { event.preventDefault(); return; }
    const next = { ids: selection.includes(id) ? selection : [id] };
    reorderPreview.current?.clear();
    if (board.current) reorderPreview.current = createPoolReorderPreview(board.current, pool, next.ids, free ? thumbnailSize * .85 : thumbnailSize, (id) => { const photo = photoMap.get(id); return photo && photo.width > 0 && photo.height > 0 ? photo.width / photo.height : 1; }, free);
    dragRef.current = next; setDrag(next); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', id);
  }
  function dragOver(event: DragEvent, target: string, before?: string) {
    if (busy || !dragRef.current) return;
    event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = 'move';
    const slot = reorderPreview.current?.hit(event.clientX, event.clientY);
    const next = { ...dragRef.current, ...(slot ?? { target, before, after: false }) };
    reorderPreview.current?.move(next.target, next.before, next.after);
    if (next.target !== dragRef.current.target || next.before !== dragRef.current.before || next.after !== dragRef.current.after) { dragRef.current = next; setDrag(next); }
  }
  function dragEnd() { reorderPreview.current?.clear(); reorderPreview.current = null; dragRef.current = null; setDrag(null); }
  function drop(event: DragEvent) {
    if (!dragRef.current || busy) return;
    event.preventDefault(); event.stopPropagation();
    const { ids, target, before, after } = dragRef.current;
    if (target) movePhotos(ids, target, before, after);
    dragEnd();
  }
  function startGroup(event: PointerEvent<HTMLButtonElement>, group: BookChapter, index: number) {
    if (!free || busy || event.button !== 0) return;
    const { x, y } = position(group, index);
    groupDrag.current = { id: group.id, clientX: event.clientX, clientY: event.clientY, x, y };
    event.currentTarget.setPointerCapture(event.pointerId); event.preventDefault();
  }
  function moveGroup(event: PointerEvent<HTMLButtonElement>) {
    const moving = groupDrag.current;
    if (!moving || busy) return;
    commit(pool.map((group) => group.id === moving.id ? { ...group, x: Math.max(0, moving.x + event.clientX - moving.clientX), y: Math.max(0, moving.y + event.clientY - moving.clientY) } : group));
  }
  function accept(photoIds: string[], target: string) {
    const chosen = new Set(photoIds);
    const retained = pool.map((group) => ({ ...group, photoIds: group.photoIds.filter((id) => chosen.has(id)) }));
    const existing = new Set(retained.flatMap((group) => group.photoIds));
    const added = photoIds.filter((id) => !existing.has(id));
    if (retained.some((group) => group.id === target)) onChange(retained.map((group) => group.id === target ? { ...group, photoIds: [...group.photoIds, ...added] } : group));
    else onChange([...retained, newGroup(added)]);
    setPicking(null);
  }
  const orderedPhotos = ids.flatMap((id) => { const photo = photoMap.get(id); return photo ? [photo] : []; });
  const deleted = pool.find((group) => group.id === deleting);
  return <section className="book-pool" aria-label={t('画册照片池', 'Photo Book Pool')}>
    <div className="book-pool-toolbar">
      <h2>{t('候选池', 'Photo Pool')}<span className="book-pool-count">{ids.length}</span></h2>
      <div className="book-pool-tools">
        <div className="book-pool-density" role="group" aria-label={t('照片大小', 'Photo Size')}>
          <button type="button" className="icon-button" aria-label={t('缩小照片', 'Smaller Photos')} disabled={thumbnailSize <= 90} onClick={() => setThumbnailSize((size) => Math.max(90, size - 15))}><Minus size={13} /></button>
          <input type="range" aria-label={t('照片墙密度', 'Photo Wall Density')} min={90} max={240} step={5} value={thumbnailSize} onChange={(event) => setThumbnailSize(Number(event.target.value))} />
          <button type="button" className="icon-button" aria-label={t('放大照片', 'Larger Photos')} disabled={thumbnailSize >= 240} onClick={() => setThumbnailSize((size) => Math.min(240, size + 15))}><Plus size={13} /></button>
        </div>
        <details ref={options} className="book-pool-options" onKeyDown={(event) => { if (event.key === 'Escape') { event.currentTarget.open = false; event.currentTarget.querySelector('summary')?.focus(); } }}>
          <summary className="icon-button" aria-label={t('候选池操作', 'Photo Pool Actions')}><MoreHorizontal size={17} /></summary>
          <div className="book-pool-options-menu">
            <div className="segmented" aria-label={t('照片池视图', 'Photo Pool View')}>
              <button type="button" aria-pressed={!free} className={!free ? 'active' : ''} onClick={() => setFree(false)}><ListOrdered size={14} />{t('顺序', 'Sequence')}</button>
              <button type="button" aria-pressed={free} className={free ? 'active' : ''} onClick={() => setFree(true)}><LayoutGrid size={14} />{t('自由', 'Free')}</button>
            </div>
            {free && <button type="button" className="text-button" disabled={busy || !pool.length} onClick={() => commit(pool.map((group, index) => ({ ...group, x: (index % columns) * (groupWidth + 40), y: Math.floor(index / columns) * rowHeight })))}>{t('整理', 'Arrange')}</button>}
            <button type="button" className="text-button" disabled={busy || !ids.length} aria-pressed={selecting} onClick={() => { setSelecting(!selecting); setSelected([]); options.current!.open = false; }}>{selecting ? t('完成选择', 'Done') : t('选择照片', 'Select Photos')}</button>
            <button type="button" className="text-button" disabled={busy} onClick={() => { addGroup(); options.current!.open = false; }}><Plus size={14} />{t('添加分组', 'Add Group')}</button>
            {onDesign && <button type="button" className="text-button" disabled={busy || !ids.length} onClick={() => { options.current!.open = false; onDesign(); }}>{t('选择预设', 'Choose Design')}</button>}
          </div>
        </details>
        {pool.length > 0 && <button type="button" className="button" disabled={busy} onClick={() => setPicking(pool[0]?.id ?? '')}><Plus size={14} />{t('添加照片', 'Add Photos')}</button>}
        {onQuickDesign && <button type="button" className="button button-primary" disabled={busy || !ids.length} onClick={onQuickDesign}><BookOpen size={14} />{t('一键成册', 'Create Book')}</button>}
      </div>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {selecting && <div className="book-pool-selection" role="toolbar" aria-label={t('照片选择操作', 'Photo Selection Actions')}>
      <span role="status">{t(`已选 ${selection.length} 张`, `${selection.length} selected`)}</span>
      <button type="button" className="text-button" disabled={busy || !selection.length} onClick={() => setPreview(selection[0])}><Eye size={14} />{t('查看', 'View')}</button>
      <button type="button" className="text-button" disabled={busy || !selection.length} onClick={() => remove(selection)}><CircleMinus size={14} />{t('移出', 'Remove')}</button>
      <details ref={selectionOptions} className="book-pool-options" onKeyDown={(event) => { if (event.key === 'Escape') { event.currentTarget.open = false; event.currentTarget.querySelector('summary')?.focus(); } }}>
        <summary className="icon-button" aria-label={t('更多选择操作', 'More Selection Actions')}><MoreHorizontal size={16} /></summary>
        <div className="book-pool-options-menu">
          <button type="button" className="text-button" disabled={busy || selection.length === ids.length} onClick={() => setSelected(ids)}>{t('全选', 'Select All')}</button>
          <button type="button" className="text-button" disabled={busy || !selection.length} onClick={() => setSelected([])}>{t('清除选择', 'Clear Selection')}</button>
          <button type="button" className="text-button" disabled={busy || !selection.length} onClick={() => groupSelection(selection)}>{t('新建分组', 'New Group')}</button>
          {pool.map((group, index) => <button key={group.id} type="button" className="text-button" disabled={busy || !selection.length}
            onClick={() => { movePhotos(selection, group.id); selectionOptions.current!.open = false; }}>{t(`移至 ${groupName(group, index)}`, `Move to ${groupName(group, index)}`)}</button>)}
        </div>
      </details>
      <button type="button" className="icon-button" aria-label={t('结束选择', 'End Selection')} onClick={() => { setSelected([]); setSelecting(false); }}><X size={14} /></button>
    </div>}
    <div ref={board} className={`book-pool-board${free ? ' is-free' : ''}`} style={free ? { minHeight: canvasHeight } : undefined}>
      {!pool.length && <div className="book-pool-empty"><ImagePlus size={28} strokeWidth={1} /><span>{t('从照片开始', 'Start with Photographs')}</span><button type="button" className="button button-primary" disabled={busy} onClick={() => setPicking('')}><ImagePlus size={14} />{t('添加照片', 'Add Photos')}</button></div>}
      {pool.map((group, index) => <PoolGroup key={group.id} group={group} index={index} photoMap={photoMap} selected={selection} selecting={selecting} busy={busy} drag={drag}
        free={free} compact={!free && pool.length === 1 && !group.title.trim()} thumbnailSize={thumbnailSize} style={free ? { position: 'absolute', left: position(group, index).x, top: position(group, index).y, width: groupWidth } : undefined}
        onHeight={(height) => setHeights((previous) => previous[group.id] === height ? previous : { ...previous, [group.id]: height })}
        onRename={(title) => rename(group.id, title)} onAdd={() => setPicking(group.id)} onSelect={select}
        onPreview={setPreview} onKeyboard={keyboard} onPhotoMenu={openPhotoMenu} onGroupMenu={(at, trigger) => openGroupMenu(group, at, trigger)}
        onDragStart={dragStart} onDragOver={dragOver} onDrop={drop} onDragEnd={dragEnd}
        onGroupStart={(event) => startGroup(event, group, index)} onGroupMove={moveGroup} onGroupEnd={() => { groupDrag.current = null; }}
        onGroupNudge={(dx, dy) => { const { x, y } = position(group, index); commit(pool.map((item) => item.id === group.id ? { ...item, x: Math.max(0, x + dx), y: Math.max(0, y + dy) } : item)); }}
      />)}
    </div>
    {picking !== null && createPortal(<PhotoSourceDialog library="collection" title={t('照片池选片', 'Choose Pool Photos')} selectedIds={ids} snapshot={snapshot} onBusyChange={onBusyChange}
      onClose={() => setPicking(null)} onConfirm={({ photoIds, snapshot }) => { if (snapshot) onSnapshot(snapshot); accept(photoIds, picking); }} />, document.body)}
    {preview && <PhotoReview photos={orderedPhotos} initialPhotoId={preview} context={t('画册照片池', 'Photo Pool')} returnLabel={t('返回照片池', 'Back to Pool')} busy={busy} onClose={() => setPreview(null)} />}
    {deleted && <Modal title={t('删除分组', 'Delete Group')} onClose={() => setDeleting(null)}>
      <p>{t(`移除这组的 ${deleted.photoIds.length} 张照片？图库原件及画册版面保留。`, `Remove this group and its ${deleted.photoIds.length} photos? Library originals and the book layout are preserved.`)}</p>
      <div className="form-actions"><button type="button" className="button" onClick={() => setDeleting(null)}>{t('取消', 'Cancel')}</button><button type="button" className="button button-primary" disabled={busy} onClick={() => { commit(pool.filter((group) => group.id !== deleting)); setDeleting(null); }}>{t('删除', 'Delete')}</button></div>
    </Modal>}
  </section>;
}

interface GroupProps {
  group: BookChapter; index: number; photoMap: Map<string, Photo>; selected: string[]; selecting: boolean; busy: boolean;
  free: boolean; compact: boolean; thumbnailSize: number; style?: CSSProperties; drag: PhotoDrag | null; onHeight: (height: number) => void;
  onRename: (title: string) => void; onAdd: () => void; onSelect: (id: string, range: boolean) => void; onPreview: (id: string) => void;
  onKeyboard: (event: KeyboardEvent<HTMLButtonElement>, id: string) => void;
  onPhotoMenu: (id: string, at: ContextMenuPosition, trigger: HTMLElement) => void; onGroupMenu: (at: ContextMenuPosition, trigger: HTMLElement) => void;
  onDragStart: (event: DragEvent, id: string) => void; onDragOver: (event: DragEvent, group: string, before?: string) => void; onDrop: (event: DragEvent) => void; onDragEnd: () => void;
  onGroupNudge: (dx: number, dy: number) => void;
  onGroupStart: (event: PointerEvent<HTMLButtonElement>) => void; onGroupMove: (event: PointerEvent<HTMLButtonElement>) => void; onGroupEnd: () => void;
}
function PoolGroup(props: GroupProps) {
  const { group, index, photoMap, selected, selecting, busy, free, compact, thumbnailSize, style, drag } = props;
  const element = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(600);
  const reportHeight = useRef(props.onHeight); reportHeight.current = props.onHeight;
  useLayoutEffect(() => {
    const node = element.current;
    if (!node) return;
    const update = () => { setWidth(node.clientWidth || 600); reportHeight.current(node.offsetHeight); };
    const observer = new ResizeObserver(update); observer.observe(node); update();
    return () => observer.disconnect();
  }, []);
  const ratio = (id: string) => { const photo = photoMap.get(id); return photo && photo.width > 0 && photo.height > 0 ? photo.width / photo.height : 1; };
  const target = free ? thumbnailSize * .85 : thumbnailSize;
  const rows = poolPhotoRows(group.photoIds, width, target, ratio);
  return <section ref={element} id={`book-pool-group-${group.id}`} className={`book-pool-group${drag?.target === group.id ? ' is-drop-target' : ''}`} style={style} aria-label={groupName(group, index)}
    onDragOver={(event) => props.onDragOver(event, group.id)} onDrop={props.onDrop}>
    {!compact && <header className="book-pool-group-header">
      {free && <button type="button" className="icon-button book-pool-group-grip" disabled={busy} aria-label={t('移动分组', 'Move Group')} onPointerDown={props.onGroupStart} onPointerMove={props.onGroupMove} onPointerUp={props.onGroupEnd} onPointerCancel={props.onGroupEnd}
        aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown" onKeyDown={(event) => { const offsets: Record<string, [number, number]> = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] }; if (offsets[event.key]) { event.preventDefault(); event.stopPropagation(); props.onGroupNudge(...offsets[event.key]); } }}><GripVertical size={15} /></button>}
      <span className="book-pool-group-number">{String(index + 1).padStart(2, '0')}</span>
      <input value={group.title} maxLength={200} placeholder={groupName(group, index)} disabled={busy} aria-label={t(`第 ${index + 1} 组名称`, `Group ${index + 1} Name`)} onChange={(event) => props.onRename(event.target.value)} />
      <span className="book-pool-group-count">{group.photoIds.length}</span>
      <button type="button" className="icon-button" disabled={busy} title={t('添加照片', 'Add Photos')} aria-label={t(`向第 ${index + 1} 组添加照片`, `Add Photos to Group ${index + 1}`)} onClick={props.onAdd}><Plus size={15} /></button>
      <button type="button" className="icon-button" disabled={busy} aria-label={t(`第 ${index + 1} 组操作`, `Group ${index + 1} Actions`)} onClick={(event) => { const rect = event.currentTarget.getBoundingClientRect(); props.onGroupMenu({ x: rect.left, y: rect.bottom, source: 'position' }, event.currentTarget); }}><MoreHorizontal size={16} /></button>
    </header>}
    <div className="book-pool-photos">{rows.map((row, rowIndex) => <div className="book-pool-row" key={rowIndex}>{row.ids.map((id) => {
      const photo = photoMap.get(id), chosen = selected.includes(id), source = drag?.ids.includes(id);
      return <figure key={id} data-book-pool-item={id} className={`book-pool-photo${chosen ? ' is-selected' : ''}${source ? ' is-dragging' : ''}`} style={{ width: row.height * ratio(id), height: row.height }} draggable={!busy} onDragStart={(event) => props.onDragStart(event, id)} onDragEnd={props.onDragEnd} onDragOver={(event) => props.onDragOver(event, group.id, id)}>
        <button type="button" className="book-pool-photo-view" disabled={busy} aria-label={photo?.title || photo?.originalName || t('照片记录缺失', 'Photo Record Missing')} aria-pressed={selecting ? chosen : undefined} aria-haspopup="menu" data-book-pool-photo={id}
          onClick={(event) => { if (selecting || event.shiftKey || event.metaKey || event.ctrlKey) props.onSelect(id, event.shiftKey); else if (photo) props.onPreview(id); }} onKeyDown={(event) => props.onKeyboard(event, id)}
          onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); props.onPhotoMenu(id, { x: event.clientX, y: event.clientY, source: 'mouse' }, event.currentTarget); }}>
          {photo ? <PhotoImage photo={photo} lazy /> : <span className="book-pool-missing">{t('照片记录缺失', 'Photo Record Missing')}</span>}
          {chosen && <span className="book-pool-check" aria-hidden="true"><Check size={12} /></span>}
        </button>
        <button type="button" className="book-pool-photo-more icon-button" disabled={busy} aria-label={t('照片操作', 'Photo Actions')} onClick={(event) => { const rect = event.currentTarget.getBoundingClientRect(); props.onPhotoMenu(id, { x: rect.left, y: rect.bottom, source: 'position' }, event.currentTarget); }}><MoreHorizontal size={15} /></button>
      </figure>;
    })}</div>)}</div>
    {!group.photoIds.length && <button type="button" className="book-pool-group-empty" disabled={busy} onClick={props.onAdd}><ImagePlus size={18} />{t('添加照片', 'Add Photos')}</button>}
  </section>;
}
