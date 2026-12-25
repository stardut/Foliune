import { t } from '../../lib/i18n';
import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { ImagePlus, MoreHorizontal } from 'lucide-react';
import type { PlanReference } from '../../lib/planning-types';
import type { LibrarySnapshot, Photo } from '../../lib/types';
import { PhotoImage } from '../../components/PhotoImage';
import { PhotoSourceDialog } from '../../components/PhotoSourceDialog';
import { PhotoReview } from '../PhotoReview';
import { useContextMenu, type ContextMenuAction, type ContextMenuPosition } from '../use-context-menu';
import { moved, referencesFromSelection } from './plan-content';

export type PlanPhotoMove = { source: string; reference: string; target: string; before?: string; after?: boolean };
interface Board { groupId: string; groups: { id: string; title: string }[]; drag: PlanPhotoMove | null; onMove: (move: PlanPhotoMove) => void }

export function PlanPhotos({ references, snapshot, photos, disabled = false, onChange, onSnapshot, onBusyChange, board }: {
  references: PlanReference[]; snapshot: LibrarySnapshot; photos: Photo[]; onSnapshot: (snapshot: LibrarySnapshot) => void; onBusyChange: (busy: boolean) => void; disabled?: boolean;
  onChange: (references: PlanReference[]) => void; board: Board;
}) {
  const [picking, setPicking] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [width, setWidth] = useState(0);
  const wall = useRef<HTMLDivElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const photoMap = useMemo(() => new Map(photos.map((photo) => [photo.id, photo])), [photos]);
  const selectedIds = [...new Set(references.map((ref) => ref.photoId))];
  const context = JSON.stringify([references, disabled, board.groups]);
  const current = useRef(context); current.current = context;
  const menu = useContextMenu('photo', context, setError);
  useLayoutEffect(() => {
    const node = wall.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(node);
    setWidth(node.clientWidth);
    return () => observer.disconnect();
  }, []);
  // Rows share one height; widths come only from the original photo proportions.
  const rows = useMemo(() => {
    const result: { references: PlanReference[]; height: number }[] = [];
    const available = Math.max(1, width);
    const target = available < 560 ? 180 : 232;
    let row: PlanReference[] = [];
    let sum = 0;
    function flush() { if (row.length) result.push({ references: row, height: Math.min(target, Math.max(1, available - (row.length - 1) * 8) / sum) }); row = []; sum = 0; }
    for (const reference of references) {
      const photo = photoMap.get(reference.photoId);
      const ratio = photo && photo.width > 0 && photo.height > 0 ? photo.width / photo.height : 1;
      if (row.length && sum * target + row.length * 8 + ratio * target > available) flush();
      row.push(reference); sum += ratio;
    }
    flush();
    return result;
  }, [references, photoMap, width]);
  function focus(id: string) { requestAnimationFrame(() => document.getElementById(`plan-reference-${id}`)?.focus({ preventScroll: true })); }
  function move(index: number, offset: number) { if (disabled) return; onChange(moved(references, index, offset)); focus(references[index].id); }
  function remove(index: number) {
    if (disabled) return;
    const next = references.filter((_, position) => position !== index);
    const target = next[Math.min(index, next.length - 1)];
    onChange(next);
    if (target) focus(target.id); else requestAnimationFrame(() => addButton.current?.focus());
  }
  function openMenu(reference: PlanReference, at: ContextMenuPosition, trigger: HTMLElement) {
    const index = references.findIndex((item) => item.id === reference.id);
    const allowed = () => current.current === context && !disabled;
    const action = (id: string, text: string, run: () => void, unavailable = false): ContextMenuAction => ({ id, text, run, allowed, disabled: unavailable });
    void menu([
      action('preview', t('查看大图', 'View Photo'), () => setPreview(reference.photoId), !photoMap.has(reference.photoId)),
      action('previous', t('向前移动', 'Move Earlier'), () => move(index, -1), index === 0), action('next', t('向后移动', 'Move Later'), () => move(index, 1), index === references.length - 1),
        ...board.groups.filter((group) => group.id !== board.groupId).map((group, i) => action(`group-${i}`, t(`移至 ${group.title}`, `Move to ${group.title}`), () => board.onMove({ source: board.groupId, reference: reference.id, target: group.id }))),
        action('remove', t('移除照片', 'Remove Photo'), () => remove(index)),
    ], at, trigger);
  }
  function keyboard(event: KeyboardEvent<HTMLElement>, reference: PlanReference) {
    if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
      event.preventDefault(); event.stopPropagation();
      const bounds = event.currentTarget.getBoundingClientRect();
      openMenu(reference, { x: bounds.left + 16, y: bounds.top + 16, source: 'position' }, event.currentTarget);
    } else if (!disabled && event.altKey && ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown'].includes(event.key)) {
      event.preventDefault(); event.stopPropagation();
      const offset = ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 1;
      if (event.shiftKey) {
        const group = board.groups[board.groups.findIndex((item) => item.id === board.groupId) + offset];
        if (group) board.onMove({ source: board.groupId, reference: reference.id, target: group.id });
      } else move(references.findIndex((item) => item.id === reference.id), offset);
    }
  }
  const ordered = selectedIds.flatMap((id) => { const photo = photoMap.get(id); return photo ? [photo] : []; });
  return <div className="plan-board-references">
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="plan-board-photos" ref={wall}>{rows.map((row, rowIndex) => <div className="plan-board-row" key={rowIndex}>{row.references.map((reference) => {
      const photo = photoMap.get(reference.photoId);
      const ratio = photo && photo.width > 0 && photo.height > 0 ? photo.width / photo.height : 1;
      const dragging = board.drag?.reference === reference.id;
      const target = board.drag?.before === reference.id && board.drag.reference !== reference.id;
      return <figure className={`plan-board-photo${dragging ? ' is-source' : ''}${target ? board.drag?.after ? ' is-drop-after' : ' is-drop-before' : ''}`} key={reference.id} style={{ width: row.height * ratio }}>
        <button type="button" className="plan-board-view" id={`plan-reference-${reference.id}`} data-plan-reference={reference.id} style={{ height: row.height }} disabled={disabled} aria-label={photo ? t(`查看 ${photo.title || photo.originalName}`, `View ${photo.title || photo.originalName}`) : t('照片记录缺失', 'Photo record missing')}
          aria-haspopup="menu" aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight Alt+Shift+ArrowUp Alt+Shift+ArrowDown ContextMenu Shift+F10"
          onClick={() => { if (photo) setPreview(photo.id); }} onDragStart={(event) => event.preventDefault()} onKeyDown={(event) => keyboard(event, reference)}
          onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); openMenu(reference, { x: event.clientX, y: event.clientY, source: 'mouse' }, event.currentTarget); }}>
          {photo ? <PhotoImage photo={photo} lazy /> : <span className="plan-board-missing">{t('照片记录缺失', 'Photo record missing')}</span>}
        </button>
        <div className="plan-board-photo-actions"><button type="button" className="icon-button" aria-label={t('照片操作', 'Photo Actions')} title={t('照片操作', 'Photo Actions')} disabled={disabled} onClick={(event) => { const bounds = event.currentTarget.getBoundingClientRect(); openMenu(reference, { x: bounds.left, y: bounds.bottom, source: 'position' }, event.currentTarget); }}><MoreHorizontal size={16} /></button></div>
      </figure>;
    })}</div>)}</div>
    <button ref={addButton} type="button" className="button plan-board-pick" disabled={disabled} onClick={() => setPicking(true)}><ImagePlus size={14} />{references.length ? t('选择照片', 'Select Photos') : t('添加照片', 'Add Photos')}</button>
    {picking && createPortal(<PhotoSourceDialog library="collection" onBusyChange={onBusyChange} title={t('选择照片', 'Select Photos')} snapshot={snapshot} selectedIds={selectedIds} onClose={() => setPicking(false)} onConfirm={({ photoIds, snapshot }) => { if (snapshot) onSnapshot(snapshot); onChange(referencesFromSelection(references, photoIds)); setPicking(false); }} />, document.body)}
    {preview && <PhotoReview photos={ordered} initialPhotoId={preview} context={t('策划照片', 'Plan Photos')} returnLabel={t('返回策划', 'Back to Plan')} busy={disabled} onClose={() => setPreview(null)} />}
  </div>;
}
