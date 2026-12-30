import type { DragEvent } from 'react';
import type { LibraryKind } from '../../lib/types';

type DirectoryDrag = { kind: 'albums'; ids: string[]; library: LibraryKind } | { kind: 'folder'; id: string; library: LibraryKind };
let currentDrag: DirectoryDrag | null = null;
export function beginAlbumDrag(event: DragEvent, ids: string[], library: LibraryKind) {
  currentDrag = { kind: 'albums', ids: [...new Set(ids)], library };
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('application/x-foliune-albums', 'internal');
}
export function beginFolderDrag(event: DragEvent, id: string, library: LibraryKind) {
  currentDrag = { kind: 'folder', id, library };
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('application/x-foliune-folder', 'internal');
}
export function endAlbumDrag() { currentDrag = null; }
export function getDirectoryDrag() { return currentDrag; }
