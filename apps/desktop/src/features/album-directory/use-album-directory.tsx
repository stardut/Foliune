import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as api from '../../lib/api';
import { t } from '../../lib/i18n';
import type { AlbumDirectoryEdit, AlbumFolder, Group, LibraryKind, LibrarySnapshot } from '../../lib/types';
import type { LibraryAlbum } from '../library-albums';
import type { ContextMenuPosition } from '../use-context-menu';
import { AlbumDirectoryDialogs, type DirectoryDialog } from './AlbumDirectoryDialogs';
import { descendantIds, folderPath, type DirectoryFilter } from './model';

interface SavedState { width: number; open: boolean; expanded: string[]; scroll: number; recent: string[]; filter: DirectoryFilter }
const defaultState: SavedState = { width: 224, open: true, expanded: ['unfiled'], scroll: 0, recent: [], filter: 'all' };
function readState(library: LibraryKind): SavedState {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(`foliune.album-directory.${library}`) ?? 'null');
    if (!raw || typeof raw !== 'object') return defaultState;
    const value = raw as Partial<SavedState>;
    const filter = value.filter;
    return {
      width: typeof value.width === 'number' && Number.isFinite(value.width) ? Math.min(360, Math.max(184, value.width)) : 224,
      open: typeof value.open === 'boolean' ? value.open : true,
      expanded: Array.isArray(value.expanded) ? value.expanded.filter((id): id is string => typeof id === 'string') : ['unfiled'],
      recent: Array.isArray(value.recent) ? value.recent.filter((id): id is string => typeof id === 'string').slice(0, 20) : [],
      scroll: typeof value.scroll === 'number' && value.scroll >= 0 ? value.scroll : 0,
      filter: filter === 'all' || filter === 'favorites' || filter === 'recent' || filter === 'unfiled' || (filter && typeof filter === 'object' && typeof filter.folderId === 'string') ? filter : 'all',
    };
  } catch { return defaultState; }
}
export interface DirectoryOptions {
  snapshot: LibrarySnapshot; albumsById: ReadonlyMap<string, LibraryAlbum> | null; library: LibraryKind; activeAlbumId?: string | null;
  onChanged: (snapshot: LibrarySnapshot) => void; onOpenAlbum: (id: string) => void;
  onError: (message: string) => void; onFilterChange?: () => void;
  onCreateAlbum?: (folderId: string | null) => void; busy?: boolean; onBusyChange?: (busy: boolean) => void;
  onDialogOpenChange?: (open: boolean) => void; onAlbumsMoved?: () => void;
  onAlbumMenu?: (group: Group, at: ContextMenuPosition, trigger: HTMLElement) => void;
}
export function useAlbumDirectory(options: DirectoryOptions) {
  const { snapshot, library, activeAlbumId, onChanged, onOpenAlbum, onError, onFilterChange } = options;
  const [state, setSaved] = useState(() => readState(library));
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width: 1120px)').matches);
  const [narrowOpen, setNarrowOpen] = useState(false);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 1120px)');
    const change = () => { setNarrow(media.matches); setNarrowOpen(false); };
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  const [dialog, setDialog] = useState<DirectoryDialog | null>(null);
  const [mutating, setBusy] = useState(false);
  const busy = mutating || !!options.busy;
  const stateRef = useRef(state);
  const scrollRef = useRef(state.scroll);
  stateRef.current = { ...state, scroll: scrollRef.current };
  const persistenceReported = useRef(false);
  useEffect(() => { options.onDialogOpenChange?.(dialog !== null); return () => options.onDialogOpenChange?.(false); }, [!!dialog]);
  const updateState = useCallback((patch: Partial<SavedState>) => {
    const next = { ...stateRef.current, ...patch };
    stateRef.current = next;
    setSaved(next);
    try { localStorage.setItem(`foliune.album-directory.${library}`, JSON.stringify(next)); }
    catch { if (!persistenceReported.current) { persistenceReported.current = true; onError(t('目录显示偏好无法保存', 'Directory display preferences could not be saved')); } }
  }, [onError, library]);
  const folders = useMemo(() => (snapshot.albumFolders ?? []).filter((folder) => folder.library === library), [snapshot.albumFolders, library]);
  const groups = useMemo(() => snapshot.groups.filter((group) => group.library === library), [snapshot.groups, library]);
  const requestedFilter = state.filter;
  const filter = typeof requestedFilter === 'object' && !folders.some((folder) => folder.id === requestedFilter.folderId) ? 'all' : requestedFilter;
  const path = typeof filter === 'object' ? folderPath(filter.folderId, folders).map((folder) => folder.name) : [];
  const title = typeof filter === 'object' ? path.at(-1) ?? '' : { all: t('全部相簿', 'All albums'), favorites: t('常用', 'Favorites'), recent: t('最近访问', 'Recently opened'), unfiled: t('未分类', 'Unfiled') }[filter];
  const visibleGroups = useMemo(() => {
    if (typeof filter === 'object') { const ids = descendantIds(filter.folderId, folders); return groups.filter((group) => !!group.folderId && ids.has(group.folderId)); }
    if (filter === 'favorites') return groups.filter((group) => group.favorite);
    if (filter === 'recent') return state.recent.map((id) => groups.find((group) => group.id === id)).filter((group): group is Group => !!group);
    if (filter === 'unfiled') return groups.filter((group) => !group.folderId);
    return groups;
  }, [filter, folders, groups, state.recent]);
  const setFilter = (next: DirectoryFilter) => { updateState({ filter: next }); onFilterChange?.(); };
  const openAlbum = (id: string) => { if (!busy && activeAlbumId !== id) onOpenAlbum(id); };
  useEffect(() => {
    const group = groups.find((group) => group.id === activeAlbumId);
    if (!group) return;
    const ancestors = group.folderId ? folderPath(group.folderId, folders).map((folder) => folder.id) : ['unfiled'];
    const previous = stateRef.current;
    const nextExpanded = [...new Set([...previous.expanded, ...ancestors])];
    const recent = previous.recent[0] === group.id ? previous.recent : [group.id, ...previous.recent.filter((id) => id !== group.id)].slice(0, 20);
    if (recent !== previous.recent || nextExpanded.length !== previous.expanded.length) updateState({ recent, expanded: nextExpanded });
  }, [activeAlbumId, library]);
  const pending = useRef(false);
  async function edit(edit: AlbumDirectoryEdit) {
    if (pending.current || options.busy) return false;
    pending.current = true; setBusy(true); options.onBusyChange?.(true);
    try { const next = await api.editAlbumDirectory(edit); onChanged(next); if (edit.kind === 'albums') options.onAlbumsMoved?.(); return true; }
    catch (cause) { onError(cause instanceof Error ? cause.message : String(cause)); return false; }
    finally { pending.current = false; setBusy(false); options.onBusyChange?.(false); }
  }
  const openCreate = (parentId: string | null = null) => { if (!busy) setDialog({ kind: 'create', parentId }); };
  const openMoveAlbums = (ids: string[]) => { if (ids.length && !busy) setDialog({ kind: 'albums', ids }); };
  const sidebarOpen = narrow ? narrowOpen : state.open;
  const setSidebarOpen = (open: boolean) => { if (narrow) setNarrowOpen(open); else updateState({ open }); };
  const toggleFavorite = (group: Group) => edit({ kind: 'favorite', id: group.id, favorite: !group.favorite });
  return {
    filter, visibleGroups, title, path, sidebarOpen, setSidebarOpen,
    currentFolderId: typeof filter === 'object' ? filter.folderId : null,
    openMoveAlbums, toggleFavorite,
    sidebarProps: {
      albumsById: options.albumsById, library, groups, folders, activeAlbumId, filter, onFilter: setFilter, onOpenAlbum: openAlbum,
      open: sidebarOpen, onOpenChange: setSidebarOpen, width: state.width, onWidthChange: (width: number) => updateState({ width }),
      expanded: state.expanded, onExpandedChange: (expanded: string[]) => updateState({ expanded }),
      scroll: scrollRef.current, onScrollChange: (scroll: number) => { scrollRef.current = scroll; stateRef.current = { ...stateRef.current, scroll }; try { localStorage.setItem(`foliune.album-directory.${library}`, JSON.stringify(stateRef.current)); } catch { if (!persistenceReported.current) { persistenceReported.current = true; onError(t('目录显示偏好无法保存', 'Directory display preferences could not be saved')); } } },
      onCreate: openCreate, onCreateAlbum: options.onCreateAlbum, onAlbumMenu: options.onAlbumMenu, onManage: (folder: AlbumFolder, kind: 'rename' | 'move' | 'delete') => { if (!busy) setDialog({ kind, folder }); },
      onEdit: edit, busy, onError,
    },
    dialogs: dialog ? <AlbumDirectoryDialogs key={JSON.stringify(dialog)} dialog={dialog} folders={folders} groups={groups} library={library} busy={busy} onClose={() => { if (!pending.current) setDialog(null); }} onSubmit={async (value) => { if (await edit(value)) setDialog(null); }} /> : null,
  };
}
