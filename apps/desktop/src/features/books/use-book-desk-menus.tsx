import { useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { PhotoSourceDialog, type PhotoSourceResult } from '../../components/PhotoSourceDialog';
import type { VersionInput } from '../../lib/book-types';
import type { LibrarySnapshot, Photo } from '../../lib/types';
import { t } from '../../lib/i18n';
import { useContextMenu, type ContextMenuAction } from '../use-context-menu';
import { deleteSpread, dropPhoto, getSpreadStarts, insertSpread, moveSpread, removeFrame, spreadStartForPage, type BookFrame } from './book-spreads';

export type BookMenuEvent = MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>;
type PhotoInsertion = { kind: 'pool'; photoId: string; after: boolean }
  | { kind: 'page'; pageId: string; photoId?: string; after: boolean };
interface Props {
  draft: VersionInput; photos: Photo[]; snapshot: LibrarySnapshot; start: number; busy: boolean; context: string;
  onChange: (next: VersionInput) => void; onPhotoChange: (next: VersionInput) => void; onSnapshot: (snapshot: LibrarySnapshot) => void;
  onSelect: (frame: BookFrame | null) => void; onStart: (start: number) => void;
  onBusyChange: (busy: boolean) => void; onError: (message: string) => void;
}
function spreadCapacity(draft: VersionInput, page: number) {
  const start = spreadStartForPage(draft, page), starts = getSpreadStarts(draft);
  const end = starts[starts.indexOf(start) + 1] ?? draft.pages.length;
  return { start, end, remaining: (end - start) * 2 - draft.pages.slice(start, end).reduce((sum, entry) => sum + entry.items.length, 0) };
}

export function useBookDeskMenus({ draft, photos, snapshot, start: currentStart, busy, context: workspace, onChange, onPhotoChange, onSnapshot, onSelect, onStart, onBusyChange, onError }: Props) {
  const [picking, setPicking] = useState<PhotoInsertion | null>(null);
  const revision = useRef({ draft, busy, picking, workspace, value: 0 });
  if (revision.current.draft !== draft || revision.current.busy !== busy || revision.current.picking !== picking || revision.current.workspace !== workspace)
    revision.current = { draft, busy, picking, workspace, value: revision.current.value + 1 };
  const context = String(revision.current.value);
  const popup = useContextMenu('book', context, onError);
  function safely(task: () => void) {
    try { task(); } catch (cause) { onError(cause instanceof Error ? cause.message : String(cause)); }
  }
  function action(id: string, text: string, run: () => void, disabled = false): ContextMenuAction {
    return { id, text, disabled, allowed: () => !busy && !picking, run: () => safely(run) };
  }
  function show(event: BookMenuEvent, actions: ContextMenuAction[]) {
    event.preventDefault(); event.stopPropagation();
    if (busy || picking) return;
    const target = (event.target as HTMLElement).closest<HTMLElement>('button');
    const trigger = target && event.currentTarget.contains(target) ? target : event.currentTarget;
    const rect = trigger.getBoundingClientRect();
    void popup(actions, 'clientX' in event
      ? { x: event.clientX, y: event.clientY, source: 'mouse' }
      : { x: rect.left + Math.min(20, rect.width / 2), y: rect.top + Math.min(24, rect.height / 2), source: 'position' }, trigger);
  }
  function commit(next: VersionInput, focusId?: string) {
    onChange(next); onSelect(null);
    const at = next.pages.findIndex((page) => page.id === (focusId ?? draft.pages[currentStart]?.id));
    if (at >= 0) onStart(spreadStartForPage(next, at));
    else if (next.pages.length) onStart(spreadStartForPage(next, Math.min(currentStart, next.pages.length - 1)));
  }
  function spreadActions(start: number): ContextMenuAction[] {
    const page = draft.pages[start];
    const starts = getSpreadStarts(draft), index = starts.indexOf(start);
    const count = (starts[index + 1] ?? draft.pages.length) - start;
    const canMove = (offset: number) => !page.role && count === 2 && starts[index + offset] !== undefined
      && !draft.pages[starts[index + offset]].role
      && (starts[index + offset + 1] ?? draft.pages.length) - starts[index + offset] === 2;
    function insert(after: boolean) {
      const next = insertSpread(draft, after ? start : starts[index - 1] ?? -1);
      const old = new Set(draft.pages.map((entry) => entry.id));
      commit(next, next.pages.find((entry) => !old.has(entry.id))!.id);
    }
    return [
      action('insert-before', t('前面插入空白跨页', 'Insert Blank Spread Before'), () => insert(false), page.role === 'cover'),
      action('insert-after', t('后面插入空白跨页', 'Insert Blank Spread After'), () => insert(true), page.role === 'back'),
      action('spread-earlier', t('跨页前移', 'Move Spread Earlier'), () => commit(moveSpread(draft, start, -1)), !canMove(-1)),
      action('spread-later', t('跨页后移', 'Move Spread Later'), () => commit(moveSpread(draft, start, 1)), !canMove(1)),
      action('remove-spread', t('删除跨页', 'Delete Spread'), () => {
        const next = deleteSpread(draft, start);
        commit(next);
      }, !!page.role),
    ];
  }
  function onSpreadContextMenu(event: BookMenuEvent, pageId: string) {
    const at = draft.pages.findIndex((page) => page.id === pageId);
    if (at >= 0) show(event, spreadActions(spreadStartForPage(draft, at)));
  }
  function onPhotoContextMenu(event: BookMenuEvent, photoId: string) {
    const group = draft.pool.find((entry) => entry.photoIds.includes(photoId));
    if (!group) return;
    show(event, [
      action('pool-before', t('前面插入照片', 'Insert Photos Before'), () => setPicking({ kind: 'pool', photoId, after: false })),
      action('pool-after', t('后面插入照片', 'Insert Photos After'), () => setPicking({ kind: 'pool', photoId, after: true })),
      action('pool-remove', t('移出候选池', 'Remove from Pool'), () => onChange({ ...draft, pool: draft.pool.map((entry) => ({ ...entry, photoIds: entry.photoIds.filter((id) => id !== photoId) })) })),
    ]);
  }
  function onFrameContextMenu(event: BookMenuEvent, frame: BookFrame) {
    const page = draft.pages[frame.page], item = page?.items[frame.item];
    if (!item) return;
    const { start, remaining } = spreadCapacity(draft, frame.page);
    const full = remaining <= 0;
    show(event, [
      action('photo-before', t('前面插入照片', 'Insert Photos Before'), () => setPicking({ kind: 'page', pageId: page.id, photoId: item.photoId, after: false }), full),
      action('photo-after', t('后面插入照片', 'Insert Photos After'), () => setPicking({ kind: 'page', pageId: page.id, photoId: item.photoId, after: true }), full),
      action('frame-remove', t('移出版面', 'Remove from Layout'), () => commit(removeFrame(draft, frame, photos))),
      ...spreadActions(start),
    ]);
  }
  function onPageContextMenu(event: BookMenuEvent, pageId: string, addText: () => void) {
    const page = draft.pages.findIndex((entry) => entry.id === pageId);
    if (page < 0) return;
    const { start, remaining } = spreadCapacity(draft, page);
    const full = remaining <= 0;
    show(event, [
      action('page-add-text', t('添加文字', 'Add Text'), addText),
      action('page-add', t('添加照片', 'Add Photos'), () => setPicking({ kind: 'page', pageId, after: true }), full),
      ...spreadActions(start),
    ]);
  }
  const excludedIds = useMemo(() => {
    if (!picking) return [];
    if (picking.kind === 'pool') return draft.pool.flatMap((group) => group.photoIds);
    const target = draft.pages.find((entry) => entry.id === picking.pageId);
    return draft.pages.filter((page) => target?.role ? page.id === target.id : !page.role)
      .flatMap((page) => page.items.map((item) => item.photoId));
  }, [draft, picking]);
  const pickerSnapshot = useMemo(() => {
    if (!picking) return snapshot;
    const excluded = new Set(excludedIds);
    return { ...snapshot, photos: snapshot.photos.filter((photo) => !excluded.has(photo.id)), memberships: snapshot.memberships.filter((member) => !excluded.has(member.photoId)) };
  }, [snapshot, excludedIds, picking]);
  let maxSelection: number | undefined;
  if (picking?.kind === 'page') {
    const page = draft.pages.findIndex((entry) => entry.id === picking.pageId);
    if (page >= 0) {
      maxSelection = spreadCapacity(draft, page).remaining;
    }
  }
  function accept({ photoIds, snapshot: imported }: PhotoSourceResult) {
    if (imported) onSnapshot(imported);
    try {
      if (!picking) return;
      const existing = new Set(excludedIds), added = photoIds.filter((id) => !existing.has(id));
      if (!added.length) { setPicking(null); return; }
      if (picking.kind === 'pool') {
        const group = draft.pool.find((entry) => entry.photoIds.includes(picking.photoId));
        if (!group) throw new Error(t('目标照片已不在候选池。', 'The target photo is no longer in the pool.'));
        const ids = [...group.photoIds];
        ids.splice(ids.indexOf(picking.photoId) + Number(picking.after), 0, ...added);
        onPhotoChange({ ...draft, pool: draft.pool.map((entry) => entry.id === group.id ? { ...entry, photoIds: ids } : entry) });
      } else {
        const page = draft.pages.findIndex((entry) => entry.id === picking.pageId);
        if (page < 0) throw new Error(t('目标页面已不存在。', 'The target page no longer exists.'));
        let next = draft;
        let anchor = picking.photoId;
        for (const photoId of added) {
          const { start, end } = spreadCapacity(next, page);
          let targetPage = page, item: number | undefined;
          if (anchor) {
            targetPage = next.pages.findIndex((entry, index) => index >= start && index < end && entry.items.some((entry) => entry.photoId === anchor));
            if (targetPage < 0) throw new Error(t('目标照片已不在此跨页。', 'The target photo is no longer in this spread.'));
            item = next.pages[targetPage].items.findIndex((entry) => entry.photoId === anchor);
          }
          next = dropPhoto(next, photoId, { page: targetPage, item, position: picking.after ? 'after' : 'before' }, imported?.photos ?? photos);
          if (picking.after) anchor = photoId;
        }
        onPhotoChange(next); onSelect(null); onStart(spreadStartForPage(next, page));
      }
      setPicking(null);
    } catch (cause) {
      setPicking(null);
      onError(cause instanceof Error ? cause.message : String(cause));
    }
  }
  return {
    onSpreadContextMenu, onPhotoContextMenu, onFrameContextMenu, onPageContextMenu,
    photoDialog: picking && createPortal(<PhotoSourceDialog title={t('插入照片', 'Insert Photos')} library="collection"
      snapshot={pickerSnapshot} maxSelection={maxSelection} onBusyChange={onBusyChange}
      onClose={() => setPicking(null)} onConfirm={accept} />, document.body),
  };
}
