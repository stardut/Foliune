import { getLocale, photoCount, t } from '../lib/i18n';
import type { ContextMenuPosition } from './use-context-menu';
import { useId, useState, type CSSProperties, type DragEvent } from 'react';
import { ChevronRight, Images } from 'lucide-react';
import { Modal } from '../components/ui';
import type { Group, Photo } from '../lib/types';
import type { WorkDirectoryJob } from '../lib/work-directory-api';
import type { LibraryAlbum } from './library-albums';
import { albumCoverRevision, albumCoverStyle } from './album-cover';
import { AlbumCoverImage } from './AlbumCoverImage';
import { WorkDirectorySourceIcon } from './WorkDirectorySourceIcon';

export function AlbumOverview({ albums, busy, jobs = [], retrying, onRetry, onOpen, onMenu, selecting = false, selectedIds, onDragStart, onDragEnd }: {
  albums: LibraryAlbum[];
  busy: boolean;
  selecting?: boolean;
  selectedIds?: ReadonlySet<string>;
  onDragStart?: (event: DragEvent<HTMLButtonElement>, id: string) => void;
  onDragEnd?: () => void;
  jobs?: WorkDirectoryJob[];
  retrying?: ReadonlySet<string>;
  onRetry?: (job: WorkDirectoryJob) => void;
  onOpen: (id: string) => void;
  onMenu: (group: Group, at: ContextMenuPosition, trigger: HTMLElement) => void;
}) {
  const byAlbumId = new Map(jobs.map((job) => [job.albumId, job]));
  const albumIds = new Set(albums.map(({ group }) => group.id));
  const cards = [
    ...albums.map(({ group, photos }) => ({ id: group.id, group, photos, job: byAlbumId.get(group.id) })),
    ...jobs.filter((job) => job.createdAlbum && !albumIds.has(job.albumId)).map((job) => ({ id: job.albumId, group: undefined, photos: [], job })),
  ];
  return <div className="album-overview">
    {cards.map(({ id, group, photos, job }) => <AlbumCard key={id} group={group} photos={photos} job={job}
      selecting={selecting} selected={selectedIds?.has(id)} onDragStart={onDragStart} onDragEnd={onDragEnd} busy={busy} retrying={!!job && !!retrying?.has(job.id)} onRetry={onRetry} onOpen={onOpen} onMenu={onMenu} />)}
  </div>;
}

function AlbumCard({ group, photos, job, busy, retrying, onRetry, onOpen, onMenu, selecting, selected, onDragStart, onDragEnd }: {
  selecting: boolean;
  selected?: boolean;
  onDragStart?: (event: DragEvent<HTMLButtonElement>, id: string) => void;
  onDragEnd?: () => void;
  group?: Group; photos: Photo[]; job?: WorkDirectoryJob; busy: boolean; retrying: boolean;
  onRetry?: (job: WorkDirectoryJob) => void;
  onOpen: (id: string) => void;
  onMenu: (group: Group, at: ContextMenuPosition, trigger: HTMLElement) => void;
}) {
  const statusId = useId();
  const sourceId = `${statusId}-source`;
  const [failureDetails, setFailureDetails] = useState(false);
  const name = group?.name ?? job?.folderName;
  const directorySource = !!group?.boundFolder || (!group && !!job);
  const description = [directorySource && sourceId, job && statusId].filter(Boolean).join(' ') || undefined;
  const isFailed = job?.status === 'failed';
  const isRunning = job?.status === 'running';
  const isReady = isRunning && job.processed === job.fileCount;
  const status = retrying ? t('正在重试', 'Retrying') : isFailed ? t('同步失败', 'Sync Failed') : isReady ? t('写入相簿', 'Saving Album') : isRunning ? t('同步中', 'Syncing') : t('等待同步', 'Waiting to Sync');
  const fraction = job ? job.processed / job.fileCount : 0;
  const savedCover = group?.cover;
  const coverPhoto = savedCover && photos.find((photo) => photo.id === savedCover.photoId);
  const cover = coverPhoto && savedCover ? savedCover : null;
  const photo = coverPhoto || photos[0];
  const content = <>
    <div className={`album-cover ${photo ? '' : 'album-cover-empty'}`} style={cover ? albumCoverStyle(cover) : undefined}>
      {group && photo ? <AlbumCoverImage key={albumCoverRevision(photo, cover)}
        groupId={group.id} photo={photo} cover={cover} /> : <div className="album-empty" aria-hidden="true"><Images size={28} strokeWidth={1.1} /></div>}
      {job && <div className="album-sync-line" data-running={isRunning} style={{ '--sync-fraction': fraction } as CSSProperties} aria-hidden="true"><span /></div>}
    </div>
    <div className="album-caption">
      <div className="album-heading">
        <h2 title={name}>{name}</h2>
        {(group || directorySource) && <div className="album-caption-meta">
          {group && <span className="album-count">{getLocale() === 'zh-CN' ? <>{photos.length.toLocaleString('zh-CN')} <span>张</span></> : photoCount(photos.length)}</span>}
          {directorySource && <WorkDirectorySourceIcon id={sourceId} />}
        </div>}
      </div>
    </div>
  </>;
  return <article className={`album-item${job ? ' album-item-syncing' : ''}`}>
    {group ? <button type="button" className={`album-open${selected ? ' album-selected' : ''}`} aria-pressed={selecting ? !!selected : undefined} draggable={!busy && !!onDragStart} onDragStart={(event) => onDragStart?.(event, group.id)} onDragEnd={onDragEnd} disabled={busy} onClick={() => onOpen(group.id)}
        aria-label={selecting ? t(`${selected ? '取消选择' : '选择'}相簿 ${group.name}`, `${selected ? 'Deselect' : 'Select'} album ${group.name}`) : t(`打开相簿 ${group.name}，${photos.length} 张照片${group.capacity !== null ? `，容量 ${group.capacity} 张` : ''}`,
          `Open album ${group.name}, ${photoCount(photos.length)}${group.capacity !== null ? `, capacity ${photoCount(group.capacity)}` : ''}`)}
        aria-describedby={description}
        onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); onMenu(group, { x: event.clientX, y: event.clientY, source: 'mouse' }, event.currentTarget); }}
        onKeyDown={(event) => {
          if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
          event.preventDefault(); event.stopPropagation();
          const rect = event.currentTarget.getBoundingClientRect();
          onMenu(group, { x: rect.left + 24, y: rect.top + 32, source: 'position' }, event.currentTarget);
        }}>
      {content}
    </button> : <div className="album-open album-open-placeholder">{content}</div>}
    {job && <div className="album-sync-caption">
      <span id={statusId} role="status" className={isFailed ? 'sr-only' : undefined}>{status}</span>
      {isFailed && (job.error
        ? <button type="button" className="text-button album-sync-failure" aria-haspopup="dialog" aria-label={t(`查看「${name}」同步失败原因`, `View sync error for “${name}”`)} onClick={() => setFailureDetails(true)}>
          {status}<ChevronRight size={12} aria-hidden="true" />
        </button>
        : <span className="album-sync-failure-label" aria-hidden="true">{status}</span>)}
      {isFailed ? <button type="button" className="text-button album-sync-retry" onClick={() => onRetry?.(job)}
        disabled={retrying} aria-label={t(`重试同步 ${name}`, `Retry syncing ${name}`)} aria-describedby={statusId}>{t('重试', 'Retry')}</button>
        : <span role="progressbar" aria-label={t(`${name} 同步进度`, `Sync progress for ${name}`)} aria-valuemin={0} aria-valuenow={job.processed} aria-valuemax={job.fileCount}
          aria-valuetext={t(`${job.processed} / ${job.fileCount} 张`, `${job.processed} / ${photoCount(job.fileCount)}`)}>{job.processed.toLocaleString(getLocale())} / {getLocale() === 'zh-CN' ? `${job.fileCount.toLocaleString('zh-CN')} 张` : photoCount(job.fileCount)}</span>}
    </div>}
    {failureDetails && isFailed && job?.error && <Modal title={t(`「${name}」同步失败`, `Could not sync “${name}”`)} onClose={() => setFailureDetails(false)}>
      <p className="form-error work-directory-sync-error">{job.error}</p>
    </Modal>}
  </article>;
}
