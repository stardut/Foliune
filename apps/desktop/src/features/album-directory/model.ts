import type { AlbumFolder, Group } from '../../lib/types';
export type DirectoryFilter = 'all' | 'favorites' | 'recent' | 'unfiled' | { folderId: string };
export function descendantIds(id: string, folders: AlbumFolder[]) {
  const ids = new Set([id]);
  const visit = (parent: string) => {
    for (const folder of folders) if (folder.parentId === parent && !ids.has(folder.id)) { ids.add(folder.id); visit(folder.id); }
  };
  visit(id);
  return ids;
}
export function folderPath(id: string | null, folders: AlbumFolder[]) {
  const path: AlbumFolder[] = [];
  const seen = new Set<string>();
  while (id && !seen.has(id)) {
    seen.add(id);
    const folder = folders.find((item) => item.id === id);
    if (!folder) break;
    path.unshift(folder);
    id = folder.parentId;
  }
  return path;
}
export function foldersByName(folders: AlbumFolder[]) { return [...folders].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })); }
export function albumsInFolder(groups: Group[], folderId: string | null) { return groups.filter((group) => (group.folderId ?? null) === folderId); }
