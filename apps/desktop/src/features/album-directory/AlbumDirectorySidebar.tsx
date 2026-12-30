import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import { ChevronRight, Clock3, Folder, FolderOpen, Images, MoreHorizontal, PanelLeftClose, Plus, Search, Star, X } from 'lucide-react';
import type { AlbumDirectoryEdit, AlbumFolder, Group, LibraryKind } from '../../lib/types';
import { t } from '../../lib/i18n';
import type { LibraryAlbum } from '../library-albums';
import { useContextMenu, type ContextMenuPosition } from '../use-context-menu';
import { albumsInFolder, descendantIds, folderPath, foldersByName, type DirectoryFilter } from './model';
import { beginAlbumDrag, beginFolderDrag, endAlbumDrag, getDirectoryDrag } from './drag';
import './album-directory.css';

export interface AlbumDirectorySidebarProps {
  albumsById: ReadonlyMap<string, LibraryAlbum> | null; library: LibraryKind; groups: Group[]; folders: AlbumFolder[];
  activeAlbumId?: string | null; filter: DirectoryFilter; onFilter: (filter: DirectoryFilter) => void;
  onOpenAlbum: (id: string) => void; open: boolean; onOpenChange: (open: boolean) => void;
  width: number; onWidthChange: (width: number) => void; expanded: string[]; onExpandedChange: (ids: string[]) => void;
  scroll: number; onScrollChange: (scroll: number) => void; busy: boolean;
  onAlbumMenu?: (group: Group, at: ContextMenuPosition, trigger: HTMLElement) => void;
  onCreate: (parentId: string | null) => void; onCreateAlbum?: (folderId: string | null) => void;
  onManage: (folder: AlbumFolder, kind: 'rename' | 'move' | 'delete') => void;
  onEdit: (edit: AlbumDirectoryEdit) => Promise<boolean>; onError: (message: string) => void;
}
export function AlbumDirectorySidebar(props: AlbumDirectorySidebarProps) {
  const { albumsById, library, groups, folders, activeAlbumId, filter, onFilter, onOpenAlbum, open, onOpenChange, width, onWidthChange, expanded, onExpandedChange, scroll, onScrollChange, busy, onCreate, onCreateAlbum, onAlbumMenu, onManage, onEdit, onError } = props;
  const [query, setQuery] = useState('');
  const [dropId, setDropId] = useState<string | null | undefined>();
  const scrollRef = useRef<HTMLDivElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  const expandTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resizing = useRef<{ start: number; width: number } | null>(null);
  const showMenu = useContextMenu('album', `directory-${library}`, onError);
  const state = useRef(props); state.current = props;
  const scrollPosition = useRef(scroll); scrollPosition.current = scroll;
  useLayoutEffect(() => { if (scrollRef.current) scrollRef.current.scrollTop = scrollPosition.current; }, [open, library]);
  useEffect(() => { const finish = () => { if (expandTimer.current) { clearTimeout(expandTimer.current); expandTimer.current = null; } setDropId(undefined); }; document.addEventListener('dragend', finish); return () => document.removeEventListener('dragend', finish); }, []);
  useEffect(() => () => { if (expandTimer.current) clearTimeout(expandTimer.current); if (scrollTimer.current) { clearTimeout(scrollTimer.current); state.current.onScrollChange(scrollRef.current?.scrollTop ?? scrollPosition.current); } }, []);
  useEffect(() => {
    if (!open) return;
    const key = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && window.matchMedia('(max-width: 1120px)').matches && asideRef.current?.contains(document.activeElement)) { event.preventDefault(); onOpenChange(false); }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [open, onOpenChange]);
  useEffect(() => {
    if (!open || !window.matchMedia('(max-width: 1120px)').matches) return;
    const trigger = document.activeElement as HTMLElement | null;
    asideRef.current?.querySelector<HTMLInputElement>('input')?.focus();
    return () => { if (trigger?.isConnected) trigger.focus({ preventScroll: true }); };
  }, [open]);
  const covers = useMemo(() => {
    const covers = new Map<string, string>();
    for (const group of groups) {
      const photos = albumsById?.get(group.id)?.photos ?? [];
      const selected = group.cover ? photos.find((photo) => photo.id === group.cover?.photoId) : undefined;
      const photo = selected?.thumbnailAvailable ? selected : photos.find((photo) => photo.thumbnailAvailable);
      if (photo?.thumbnailUrl) covers.set(group.id, photo.thumbnailUrl);
    }
    return covers;
  }, [albumsById, groups]);
  const beforeSearchScroll = useRef(scroll);
  const searching = query.trim().length > 0;
  useLayoutEffect(() => { if (!searching && scrollRef.current) scrollRef.current.scrollTop = beforeSearchScroll.current; }, [searching]);
  const activeFolderId = groups.find((group) => group.id === activeAlbumId)?.folderId;
  const activeBranchExpanded = activeFolderId ? folderPath(activeFolderId, folders).every((folder) => expanded.includes(folder.id)) : expanded.includes('unfiled');
  useLayoutEffect(() => {
    if (!activeAlbumId || searching || !open) return;
    const row = Array.from(asideRef.current?.querySelectorAll<HTMLElement>('[data-directory-row]') ?? []).find((row) => row.dataset.directoryRow === `album-${activeAlbumId}`);
    row?.scrollIntoView({ block: 'nearest' });
  }, [activeAlbumId, activeBranchExpanded, open]);
  function changeQuery(value: string) { if (!query.trim() && value.trim()) beforeSearchScroll.current = scrollRef.current?.scrollTop ?? scroll; setQuery(value); }
  const toggle = (id: string) => onExpandedChange(expanded.includes(id) ? expanded.filter((value) => value !== id) : [...expanded, id]);
  function closeNarrow() { if (window.matchMedia('(max-width: 1120px)').matches) onOpenChange(false); }
  function select(next: DirectoryFilter) { if (busy) return; onFilter(next); closeNarrow(); }
  function openAlbum(id: string) { if (busy) return; onOpenAlbum(id); closeNarrow(); }
  function cancelExpand() { if (expandTimer.current) { clearTimeout(expandTimer.current); expandTimer.current = null; } }
  function canDrop(id: string | null) {
    const drag = getDirectoryDrag();
    if (!drag || drag.library !== library || busy) return false;
    if (drag.kind === 'albums') return drag.ids.length > 0 && drag.ids.every((id) => groups.some((group) => group.id === id)) && drag.ids.some((albumId) => (groups.find((group) => group.id === albumId)?.folderId ?? null) !== id);
    return folders.some((folder) => folder.id === drag.id) && !descendantIds(drag.id, folders).has(id ?? '') && folders.find((folder) => folder.id === drag.id)?.parentId !== id;
  }
  function dragOver(event: DragEvent, id: string | null) {
    if (!canDrop(id)) return;
    event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = 'move';
    if (dropId !== id) { cancelExpand(); setDropId(id); }
    if (id && !expanded.includes(id) && !expandTimer.current) expandTimer.current = setTimeout(() => { const current = state.current; if (!current.expanded.includes(id)) current.onExpandedChange([...current.expanded, id]); expandTimer.current = null; }, 600);
  }
  function drop(event: DragEvent, id: string | null) {
    event.preventDefault(); event.stopPropagation(); cancelExpand(); setDropId(undefined);
    if (!canDrop(id)) return;
    const drag = getDirectoryDrag(); endAlbumDrag();
    if (drag?.kind === 'albums') void onEdit({ kind: 'albums', ids: drag.ids, folderId: id });
    else if (drag?.kind === 'folder') void onEdit({ kind: 'move', id: drag.id, parentId: id });
  }
  function leave(event: DragEvent) {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    cancelExpand(); setDropId(undefined);
  }
  function keyboard(event: KeyboardEvent<HTMLElement>, id: string, parentId?: string | null, hasChildren = false) {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) return;
    const rows = Array.from(asideRef.current?.querySelectorAll<HTMLElement>('[data-directory-row]') ?? []);
    const index = rows.indexOf(event.currentTarget);
    let next: HTMLElement | undefined;
    if (event.key === 'ArrowDown') next = rows[Math.min(rows.length - 1, index + 1)];
    if (event.key === 'ArrowUp') next = rows[Math.max(0, index - 1)];
    if (event.key === 'Home') next = rows[0];
    if (event.key === 'End') next = rows.at(-1);
    if (event.key === 'ArrowRight' && hasChildren) { if (!expanded.includes(id)) toggle(id); else next = rows[index + 1]; }
    if (event.key === 'ArrowLeft') { if (expanded.includes(id) && hasChildren) toggle(id); else if (parentId) next = rows.find((row) => row.dataset.directoryRow === parentId); }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End', 'ArrowRight', 'ArrowLeft'].includes(event.key)) { event.preventDefault(); next?.focus(); }
  }
  function menu(folder: AlbumFolder, trigger: HTMLElement, x: number, y: number, mouse: boolean) {
    const valid = () => !state.current.busy && state.current.folders.some((item) => item.id === folder.id);
    const actions = [
      ...(onCreateAlbum ? [{ id: 'directory-new-album', text: t('在此新建相簿', 'New album here'), allowed: valid, run: () => onCreateAlbum(folder.id) }] : []),
      { id: 'directory-new', text: t('新建子目录', 'New subfolder'), allowed: valid, run: () => onCreate(folder.id) },
      { id: 'directory-rename', text: t('重命名', 'Rename'), allowed: valid, run: () => onManage(folder, 'rename') },
      { id: 'directory-move', text: t('移动到…', 'Move to…'), allowed: valid, run: () => onManage(folder, 'move') },
      { id: 'directory-delete', text: t('删除目录…', 'Delete folder…'), allowed: valid, run: () => onManage(folder, 'delete') },
    ].map((action) => ({ ...action, disabled: busy }));
    void showMenu(actions, { x, y, source: mouse ? 'mouse' : 'position' }, trigger);
  }
  function albumRow(group: Group, depth: number, parentId?: string | null, search = false) {
    const src = covers.get(group.id);
    return <button key={group.id} type="button" role="treeitem" data-directory-row={`album-${group.id}`} className={`directory-row directory-album${activeAlbumId === group.id ? ' is-current' : ''}`} style={{ paddingLeft: 12 + depth * 16 }} aria-current={activeAlbumId === group.id ? 'page' : undefined} draggable={!busy} onDragStart={(event) => { event.stopPropagation(); beginAlbumDrag(event, [group.id], library); }} onDragEnd={endAlbumDrag} onClick={() => openAlbum(group.id)} onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); onAlbumMenu?.(group, { x: event.clientX, y: event.clientY, source: 'mouse' }, event.currentTarget); }} onKeyDown={(event) => { if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) { event.preventDefault(); const box = event.currentTarget.getBoundingClientRect(); onAlbumMenu?.(group, { x: box.left + 20, y: box.bottom, source: 'position' }, event.currentTarget); } else keyboard(event, `album-${group.id}`, parentId); }} title={group.name}>
      <span className="directory-album-cover">{src ? <img src={src} alt="" loading="lazy" onError={(event) => { event.currentTarget.style.visibility = 'hidden'; }} /> : <Images size={13} />}</span><span className="directory-row-text"><span>{group.name}</span>{search && <small>{group.folderId ? folderPath(group.folderId, folders).map((folder) => folder.name).join(' / ') : t('未分类', 'Unfiled')}</small>}</span>{group.favorite && <Star className="directory-star" size={11} />}
    </button>;
  }
  function folderRow(folder: AlbumFolder, depth: number, search = false, ancestors = new Set<string>()): ReactNode {
    if (ancestors.has(folder.id)) return null;
    const children = foldersByName(folders.filter((child) => child.parentId === folder.id));
    const albums = albumsInFolder(groups, folder.id);
    const hasChildren = children.length > 0 || albums.length > 0;
    const isExpanded = expanded.includes(folder.id);
    const selected = typeof filter === 'object' && filter.folderId === folder.id;
    const ids = descendantIds(folder.id, folders);
    const count = groups.filter((group) => group.folderId && ids.has(group.folderId)).length;
    const nextAncestors = new Set([...ancestors, folder.id]);
    return <div role="none" key={folder.id}>
      <div className={`directory-folder-line${dropId === folder.id ? ' is-drop-target' : ''}`} onDragOver={(event) => dragOver(event, folder.id)} onDragLeave={leave} onDrop={(event) => drop(event, folder.id)}>
        <button type="button" role="treeitem" data-directory-row={folder.id} aria-selected={selected} aria-expanded={search || !hasChildren ? undefined : isExpanded} className={`directory-row${selected ? ' is-current' : ''}`} style={{ paddingLeft: 9 + depth * 16 }} title={folderPath(folder.id, folders).map((item) => item.name).join(' / ')} draggable={!busy} onDragStart={(event) => { event.stopPropagation(); beginFolderDrag(event, folder.id, library); }} onDragEnd={() => { endAlbumDrag(); setDropId(undefined); cancelExpand(); }} onClick={() => select({ folderId: folder.id })} onKeyDown={(event) => {
          if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) { event.preventDefault(); const box = event.currentTarget.getBoundingClientRect(); menu(folder, event.currentTarget, box.left + 20, box.bottom, false); }
          else keyboard(event, folder.id, folder.parentId, hasChildren);
        }} onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); menu(folder, event.currentTarget, event.clientX, event.clientY, true); }}>
          <span className={`directory-chevron${isExpanded ? ' is-expanded' : ''}${!hasChildren || search ? ' is-empty' : ''}`} onClick={(event) => { if (hasChildren && !search) { event.stopPropagation(); toggle(folder.id); } }}><ChevronRight size={12} /></span>
          {isExpanded ? <FolderOpen size={15} /> : <Folder size={15} />}<span className="directory-row-text"><span>{folder.name}</span>{search && <small>{folderPath(folder.parentId, folders).map((item) => item.name).join(' / ') || t('我的目录', 'My folders')}</small>}</span><span className="directory-count">{count}</span>
        </button>
        <button type="button" className="directory-more" aria-label={t(`${folder.name} 操作`, `${folder.name} actions`)} disabled={busy} onClick={(event) => { const box = event.currentTarget.getBoundingClientRect(); menu(folder, event.currentTarget, box.left, box.bottom, false); }}><MoreHorizontal size={14} /></button>
      </div>
      {!search && isExpanded && <div role="group">{children.map((child) => folderRow(child, depth + 1, false, nextAncestors))}{albums.map((group) => albumRow(group, depth + 1, folder.id))}</div>}
    </div>;
  }
  const normalized = query.trim().toLocaleLowerCase();
  const resultsFolders = normalized ? foldersByName(folders.filter((folder) => folderPath(folder.id, folders).some((part) => part.name.toLocaleLowerCase().includes(normalized)))) : [];
  const resultsAlbums = normalized ? groups.filter((group) => `${group.name} ${folderPath(group.folderId ?? null, folders).map((folder) => folder.name).join(' ')}`.toLocaleLowerCase().includes(normalized)) : [];
  const unfiled = albumsInFolder(groups, null);
  if (!open) return null;
  return <>
    <button type="button" className="directory-narrow-scrim" tabIndex={-1} aria-label={t('收起目录', 'Close folders')} onClick={() => onOpenChange(false)} />
    <aside ref={asideRef} className="album-directory-sidebar" style={{ '--directory-width': `${width}px` } as CSSProperties} aria-label={t('相簿目录', 'Album folders')}>
      <div className="directory-sidebar-header"><span>{t('目录', 'Folders')}</span><button type="button" className="directory-header-control directory-close" onClick={() => onOpenChange(false)} aria-label={t('收起目录', 'Hide folders')} title={t('收起目录', 'Hide folders')}><PanelLeftClose size={15} /></button></div>
      <div className="directory-search"><Search size={13} /><input value={query} onChange={(event) => changeQuery(event.target.value)} placeholder={t('搜索目录与相簿', 'Search folders and albums')} aria-label={t('搜索目录与相簿', 'Search folders and albums')} />{query && <button type="button" onClick={() => changeQuery('')} aria-label={t('清除搜索', 'Clear search')}><X size={12} /></button>}</div>
      <div ref={scrollRef} className="directory-scroll" onScroll={(event) => { if (searching) return; scrollPosition.current = event.currentTarget.scrollTop; beforeSearchScroll.current = scrollPosition.current; if (scrollTimer.current) clearTimeout(scrollTimer.current); scrollTimer.current = setTimeout(() => { onScrollChange(scrollPosition.current); scrollTimer.current = null; }, 180); }}>
        {normalized ? <div role="tree" aria-label={t('搜索结果', 'Search results')}>{resultsFolders.map((folder) => folderRow(folder, 0, true))}{resultsAlbums.map((group) => albumRow(group, 0, null, true))}{!resultsFolders.length && !resultsAlbums.length && <p className="directory-empty">{t('没有匹配的目录或相簿', 'No matching folders or albums')}</p>}</div> : <>
          <div className="directory-shortcuts">{([
            ['all', Images, t('全部相簿', 'All albums'), groups.length],
            ['favorites', Star, t('常用', 'Favorites'), groups.filter((group) => group.favorite).length],
            ['recent', Clock3, t('最近访问', 'Recently opened'), undefined],
          ] as const).map(([value, Icon, name, count]) => <button key={value} type="button" className={`directory-row${filter === value ? ' is-current' : ''}`} aria-current={filter === value ? 'page' : undefined} onClick={() => select(value)}><Icon size={15} /><span className="directory-row-text">{name}</span>{count !== undefined && <span className="directory-count">{count}</span>}</button>)}</div>
          <div className={`directory-section-heading${dropId === null ? ' is-drop-target' : ''}`} onDragOver={(event) => dragOver(event, null)} onDragLeave={leave} onDrop={(event) => drop(event, null)}><span>{t('我的目录', 'My folders')}</span><button type="button" className="directory-header-control" onClick={() => onCreate(null)} disabled={busy} aria-label={t('新建目录', 'New folder')} title={t('新建目录', 'New folder')}><Plus size={14} /></button></div>
          <div role="tree" aria-label={t('我的目录', 'My folders')}>{foldersByName(folders.filter((folder) => !folder.parentId)).map((folder) => folderRow(folder, 0))}
            <div className={dropId === null ? 'is-drop-target' : ''} onDragOver={(event) => dragOver(event, null)} onDragLeave={leave} onDrop={(event) => drop(event, null)}><button type="button" role="treeitem" data-directory-row="unfiled" aria-expanded={expanded.includes('unfiled')} className={`directory-row${filter === 'unfiled' ? ' is-current' : ''}`} onClick={() => select('unfiled')} onKeyDown={(event) => keyboard(event, 'unfiled', null, !!unfiled.length)}><span className={`directory-chevron${expanded.includes('unfiled') ? ' is-expanded' : ''}`} onClick={(event) => { event.stopPropagation(); toggle('unfiled'); }}><ChevronRight size={12} /></span><FolderOpen size={15} /><span className="directory-row-text">{t('未分类', 'Unfiled')}</span><span className="directory-count">{unfiled.length}</span></button>{expanded.includes('unfiled') && <div role="group">{unfiled.map((group) => albumRow(group, 1, 'unfiled'))}</div>}</div>
          </div>
        </>}
      </div>
      <div role="separator" aria-label={t('调整目录宽度', 'Resize folder sidebar')} aria-orientation="vertical" aria-valuemin={184} aria-valuemax={360} aria-valuenow={Math.round(width)} tabIndex={0} className="directory-resize" onKeyDown={(event) => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); onWidthChange(Math.max(184, Math.min(360, width + (event.key === 'ArrowRight' ? 8 : -8)))); } }} onPointerDown={(event) => { resizing.current = { start: event.clientX, width }; event.currentTarget.setPointerCapture(event.pointerId); }} onPointerMove={(event) => { if (resizing.current) onWidthChange(Math.max(184, Math.min(360, resizing.current.width + event.clientX - resizing.current.start))); }} onPointerUp={(event) => { resizing.current = null; event.currentTarget.releasePointerCapture(event.pointerId); }} onPointerCancel={() => { resizing.current = null; }} />
    </aside>
  </>;
}
