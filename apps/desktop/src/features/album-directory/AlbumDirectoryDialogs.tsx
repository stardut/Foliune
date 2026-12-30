import { useState } from 'react';
import { ChevronRight, Folder, FolderOpen } from 'lucide-react';
import { Modal } from '../../components/ui';
import { t } from '../../lib/i18n';
import type { AlbumDirectoryEdit, AlbumFolder, Group, LibraryKind } from '../../lib/types';
import { descendantIds, folderPath, foldersByName } from './model';

export type DirectoryDialog = { kind: 'create'; parentId: string | null } | { kind: 'rename' | 'move' | 'delete'; folder: AlbumFolder } | { kind: 'albums'; ids: string[] };
export function AlbumDirectoryDialogs({ dialog, folders, groups, library, busy, onClose, onSubmit }: {
  dialog: DirectoryDialog; folders: AlbumFolder[]; groups: Group[]; library: LibraryKind; busy: boolean;
  onClose: () => void; onSubmit: (edit: AlbumDirectoryEdit) => Promise<void>;
}) {
  const [name, setName] = useState(dialog.kind === 'rename' ? dialog.folder.name : '');
  const [destination, setDestination] = useState<string | null>(dialog.kind === 'create' ? dialog.parentId : dialog.kind === 'move' ? dialog.folder.parentId : null);
  const [expanded, setExpanded] = useState(() => new Set(folders.map((folder) => folder.id)));
  const forbidden = dialog.kind === 'move' ? descendantIds(dialog.folder.id, folders) : new Set<string>();
  const title = dialog.kind === 'create' ? t('新建目录', 'New folder') : dialog.kind === 'rename' ? t('重命名目录', 'Rename folder') : dialog.kind === 'delete' ? t('删除目录', 'Delete folder') : dialog.kind === 'albums' ? t(`移动 ${dialog.ids.length} 本相簿`, `Move ${dialog.ids.length} album${dialog.ids.length === 1 ? '' : 's'}`) : t('移动目录', 'Move folder');
  const targetName = dialog.kind === 'delete' ? dialog.folder.name : '';
  const unchangedMove = dialog.kind === 'move' && destination === dialog.folder.parentId;
  const unchangedAlbums = dialog.kind === 'albums' && groups.filter((group) => dialog.ids.includes(group.id)).every((group) => (group.folderId ?? null) === destination);
  function folderRow(folder: AlbumFolder, depth: number) {
    if (forbidden.has(folder.id)) return null;
    const children = foldersByName(folders.filter((item) => item.parentId === folder.id && !forbidden.has(item.id)));
    const isExpanded = expanded.has(folder.id);
    return <div key={folder.id} role="none">
      <div className={`directory-destination-row${destination === folder.id ? ' is-selected' : ''}`} style={{ paddingLeft: 12 + depth * 18 }}>
        <button type="button" className="directory-disclosure" aria-label={isExpanded ? t('收起目录', 'Collapse folder') : t('展开目录', 'Expand folder')} disabled={!children.length || busy} onClick={() => setExpanded((previous) => { const next = new Set(previous); if (next.has(folder.id)) next.delete(folder.id); else next.add(folder.id); return next; })}><ChevronRight size={12} className={isExpanded ? 'is-expanded' : ''} /></button>
        <button type="button" className="directory-destination-target" aria-pressed={destination === folder.id} disabled={busy} onClick={() => setDestination(folder.id)}><Folder size={15} /><span>{folder.name}</span></button>
      </div>
      {isExpanded && children.map((child) => folderRow(child, depth + 1))}
    </div>;
  }
  async function submit() {
    if (busy) return;
    if (dialog.kind === 'create') await onSubmit({ kind: 'create', library, parentId: destination, name: name.trim() });
    else if (dialog.kind === 'rename') await onSubmit({ kind: 'rename', id: dialog.folder.id, name: name.trim() });
    else if (dialog.kind === 'delete') await onSubmit({ kind: 'delete', id: dialog.folder.id });
    else if (dialog.kind === 'move') await onSubmit({ kind: 'move', id: dialog.folder.id, parentId: destination });
    else if (dialog.kind === 'albums') await onSubmit({ kind: 'albums', ids: dialog.ids, folderId: destination });
  }
  return <Modal title={title} onClose={onClose} closeDisabled={busy}>
    <form className="directory-dialog" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      {(dialog.kind === 'create' || dialog.kind === 'rename') && <label className="field"><span>{t('目录名称', 'Folder name')}</span><input autoFocus value={name} onChange={(event) => setName(event.target.value)} maxLength={120} disabled={busy} required /></label>}
      {dialog.kind === 'delete' ? <p className="directory-delete-message">{t(`删除「${targetName}」？直属相簿和子目录将移到上一级，照片保持不变。`, `Delete “${targetName}”? Its albums and child folders will move to the parent folder. Photos remain unchanged.`)}</p> : dialog.kind !== 'rename' && <>
        <div className="directory-destination" aria-label={t('目标目录', 'Destination folder')}>
          <div className={`directory-destination-row${destination === null ? ' is-selected' : ''}`}><button type="button" className="directory-destination-target" aria-pressed={destination === null} onClick={() => setDestination(null)} disabled={busy}><FolderOpen size={15} /><span>{dialog.kind === 'albums' ? t('未分类', 'Unfiled') : t('我的目录', 'My folders')}</span></button></div>
          {foldersByName(folders.filter((folder) => !folder.parentId)).map((folder) => folderRow(folder, 0))}
        </div>
        <p className="directory-destination-path">{destination ? folderPath(destination, folders).map((folder) => folder.name).join(' / ') : dialog.kind === 'albums' ? t('未分类', 'Unfiled') : t('我的目录', 'My folders')}</p>
      </>}
      <div className="form-actions"><button type="button" className="button" onClick={onClose} disabled={busy}>{t('取消', 'Cancel')}</button><button type="submit" className={`button ${dialog.kind === 'delete' ? 'button-danger' : 'button-primary'}`} disabled={busy || ((dialog.kind === 'create' || dialog.kind === 'rename') && !name.trim()) || unchangedMove || unchangedAlbums}>{busy ? t('保存中…', 'Saving…') : dialog.kind === 'delete' ? t('删除目录', 'Delete folder') : dialog.kind === 'create' ? t('创建目录', 'Create folder') : dialog.kind === 'rename' ? t('保存', 'Save') : t('移动', 'Move')}</button></div>
    </form>
  </Modal>;
}
