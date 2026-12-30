import { t } from '../../lib/i18n';
import { useState, type CSSProperties } from 'react';
import { ImageOff } from 'lucide-react';
import type { BookBinding, BookPage, BookTemplate } from '../../lib/book-types';
import type { Photo } from '../../lib/types';
import { BookText } from './BookText';
import { bindingInk, folioFor } from './book-binding';
import './book-design.css';
import './book-cover-fonts.css';
import {
  canReadOriginal,
  isLocalPhoto,
  originalReadUrl,
  photoUnavailableLabel,
} from '../../lib/photo-availability';

export function BookPageView({
  page,
  pageWidth,
  pageHeight,
  photos,
  number,
  template,
  binding,
  surface = true,
  side = number % 2 ? 'right' : 'left',
  previousPage,
  nextPage,
  thumbnail = false,
  measurement = false,
  selectedItem,
  onSelectItem,
  onRelink,
  cropItem,
  selectedText,
  onSelectText,
  onTextChange,
  onTextFocus,
  onTextBlur,
  onTextGeometry,
}: {
  page: BookPage;
  pageWidth: number;
  pageHeight: number;
  photos: Photo[];
  number: number;
  template?: BookTemplate;
  binding?: BookBinding;
  surface?: boolean;
  side?: 'left' | 'right';
  thumbnail?: boolean;
  measurement?: boolean;
  previousPage?: BookPage;
  nextPage?: BookPage;
  selectedItem?: number;
  onSelectItem?: (index: number) => void;
  onRelink?: (photo: Photo) => Promise<void>;
  cropItem?: number;
  selectedText?: string;
  onSelectText?: (id: string) => void;
  onTextChange?: (id: string, text: string) => void;
  onTextGeometry?: (id: string, geometry: { x: number; y: number; width: number }) => void;
  onTextFocus?: () => void;
  onTextBlur?: () => void;
}) {
  const [repairing, setRepairing] = useState(false);
  const [error, setError] = useState('');
  async function repair(photo: Photo) {
    if (!onRelink) return;
    setRepairing(true);
    setError('');
    try {
      await onRelink(photo);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setRepairing(false);
    }
  }
  const designed = !!template && !['draft', 'white', 'full', 'pair'].includes(template);
  const pageNumber = designed ? number - 1 : number;
  const spreadNumber = String(Math.max(1, Math.ceil(pageNumber / 2))).padStart(2, '0');
  const panorama =
    !page.role &&
    !nextPage?.role &&
    page.motif === 'panorama' &&
    side === 'left' &&
    page.items.length === 1 &&
    nextPage?.motif === 'continuation' &&
    nextPage.chapterId === page.chapterId &&
    !nextPage.items.length;
  const continuation =
    !page.role &&
    !previousPage?.role &&
    page.motif === 'continuation' &&
    side === 'right' &&
    !page.items.length &&
    previousPage?.motif === 'panorama' &&
    previousPage.chapterId === page.chapterId &&
    previousPage.items.length === 1;
  const motif =
    page.motif === 'panorama'
      ? panorama
        ? 'panorama'
        : undefined
      : page.motif === 'continuation'
        ? continuation
          ? 'continuation'
          : undefined
        : page.motif;
  const items = continuation
    ? [{ ...previousPage!.items[0], x: 0, y: 0, width: 100, height: 100, fit: 'cover' as const }]
    : page.items;
  const index = template === 'studio' ? `(${spreadNumber})` : spreadNumber;
  const titleUnits = Array.from(page.title).reduce(
    (sum, char) => sum + (/[^\u0000-\u007f]/.test(char) ? 1 : 0.54),
    0,
  );
  const roleLabel =
    page.role === 'cover'
      ? t('封面', 'Cover')
      : page.role === 'back'
        ? t('封底', 'Back Cover')
        : t(`第 ${pageNumber} 页`, `Page ${pageNumber}`);
  return (
    <div
      className="book-page"
      data-book-drop-page={measurement ? undefined : number - 1}
      data-template={template}
      data-binding-surface={surface || undefined} data-binding-kind={binding?.kind} data-binding-material={binding?.material} data-binding-finish={binding?.finish} data-binding-paper={binding?.paper} data-cover-style={binding?.style}
      data-folio-position={binding?.position}
      data-role={page.role}
      data-motif={motif}
      data-spread={spreadNumber}
      data-full={
        (items.length === 1 &&
          items[0].fit === 'cover' &&
          items[0].x === 0 &&
          items[0].y === 0 &&
          items[0].width === 100 &&
          items[0].height === 100) ||
        undefined
      }
      data-empty={!items.length || undefined}
      data-side={side}
      style={
        {
          aspectRatio: `${pageWidth}/${pageHeight}`,
          ...(binding ? { '--binding-color':binding.color,'--binding-thread':binding.thread,'--binding-ink':bindingInk(binding),'--binding-paper':binding.paperColor,'--binding-grain-value':binding.grain/100,'--binding-folio-color':binding.folioColor,'--binding-folio-size':`${binding.folioSize}cqw` } : {}),
          '--book-title-size': `${Math.max(1.2, Math.min(9, 28 / Math.sqrt(Math.max(1, page.title.length))))}cqw`,
          '--book-index-scale': Math.min(1, 2 / spreadNumber.length),
          '--book-display-size': `${Math.max(4, Math.min(39, 82 / Math.max(2, titleUnits)))}cqw`,
          '--book-body-title-size': `${Math.max(1.2, Math.min(2.8, 15 / Math.sqrt(Math.max(1, page.title.length))))}cqw`,
        } as CSSProperties
      }
      aria-label={measurement ? undefined : roleLabel}
    >
      {(motif === 'index' || motif === 'number' || (template === 'studio' && motif === 'pause')) && (
        <span className="book-page-index" aria-hidden="true">
          {index}
        </span>
      )}
      {!measurement && items.map((item, index) => {
        const photo = photos.find((p) => p.id === item.photoId);
        const style = {
          left: `${panorama ? 0 : item.x}%`,
          top: `${panorama ? 0 : item.y}%`,
          width: `${panorama ? 100 : item.width}%`,
          height: `${panorama ? 100 : item.height}%`,
        };
        return (
          <div
            key={`${index}-${item.photoId}`}
            data-book-drop-page={number - 1}
            data-book-drop-item={index}
            className={`book-photo ${cropItem === index ? 'book-photo-cropping' : ''} ${onSelectItem && selectedItem === index ? 'book-photo-selected' : ''}`}
            style={style}
          >
            <PagePhoto
              key={`${thumbnail ? photo?.thumbnailUrl : photo?.originalUrl}:${photo?.originalAvailable}:${photo?.availability}`}
              item={item}
              photo={photo}
              thumbnail={thumbnail}
              onRepair={onRelink ? repair : undefined}
              repairing={repairing}
              error={error}
            />
            {cropItem === index && (
              <span className="book-crop-grid" aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
              </span>
            )}
            {onSelectItem && (
              <button
                type="button"
                className="book-photo-target"
                onClick={() => onSelectItem(index)}
                aria-label={t(
                  `编辑照片 ${photo?.title || index + 1}`,
                  `Edit photo ${photo?.title || index + 1}`,
                )}
              />
            )}
          </div>
        );
      })}
      {(['title', 'caption'] as const).map(
        (kind) =>
          (page[kind] || selectedText === kind) && (
            <BookText
              key={kind}
              id={kind}
              kind={kind}
              value={page[kind]}
              style={page[kind === 'title' ? 'titleStyle' : 'captionStyle']}
              selected={selectedText === kind}
              onSelect={onSelectText ? () => onSelectText(kind) : undefined}
              onChange={onTextChange ? (text) => onTextChange(kind, text) : undefined}
              onGeometry={onTextGeometry ? (geometry) => onTextGeometry(kind, geometry) : undefined}
              onFocus={onTextFocus}
              onBlur={onTextBlur}
            />
          ),
      )}
      {(page.textBoxes ?? []).map((box) => (
        <BookText
          key={box.id}
          id={box.id}
          kind="box"
          value={box.text}
          style={box.style}
          position={box}
          selected={selectedText === box.id}
          onSelect={onSelectText ? () => onSelectText(box.id) : undefined}
          onChange={onTextChange ? (text) => onTextChange(box.id, text) : undefined}
          onGeometry={onTextGeometry ? (geometry) => onTextGeometry(box.id, geometry) : undefined}
          onFocus={onTextFocus}
          onBlur={onTextBlur}
        />
      ))}
      {!page.role && binding?.folio !== 'off' && (binding?.folio !== 'right' || side === 'right') && (
        <span className="book-page-number" data-folio-custom={binding && binding.folio !== 'preset' || undefined}>{binding ? folioFor(binding,pageNumber) : designed ? String(number - 1).padStart(2, '0') : number}</span>
      )}
      {(designed || binding) && surface && <span className="book-surface" aria-hidden="true" />}
    </div>
  );
}

function PagePhoto({
  item,
  photo,
  thumbnail,
  onRepair,
  repairing,
  error,
}: {
  item: BookPage['items'][number];
  photo?: Photo;
  thumbnail: boolean;
  onRepair?: (photo: Photo) => Promise<void>;
  repairing: boolean;
  error: string;
}) {
  const [failed, setFailed] = useState(false);
  const [readSession] = useState(() => crypto.randomUUID());
  if (thumbnail && photo?.thumbnailAvailable && !failed)
    return (
      <img
        src={photo.thumbnailUrl}
        loading="lazy"
        alt={photo.title || photo.originalName}
        onError={() => setFailed(true)}
        style={{
          objectFit: item.fit,
          objectPosition: `${item.cropX}% ${item.cropY}%`,
          scale: item.zoom ?? 1,
          transformOrigin: `${item.cropX}% ${item.cropY}%`,
        }}
      />
    );
  if (thumbnail)
    return (
      <div className="book-missing">
        <ImageOff size={17} strokeWidth={1.2} aria-hidden="true" />
        <span>{t('缩略图不可用', 'Thumbnail unavailable')}</span>
      </div>
    );
  if (photo && canReadOriginal(photo) && !failed)
    return (
      <img
        src={originalReadUrl(photo, readSession)}
        data-book-turn-thumbnail={photo.thumbnailAvailable ? photo.thumbnailUrl : undefined}
        alt={photo.title || photo.originalName}
        onError={() => setFailed(true)}
        style={{
          objectFit: item.fit,
          objectPosition: `${item.cropX}% ${item.cropY}%`,
          scale: item.zoom ?? 1,
          transformOrigin: `${item.cropX}% ${item.cropY}%`,
        }}
      />
    );
  return (
    <div className="book-missing">
      {photo?.availability && <ImageOff size={17} strokeWidth={1.2} aria-hidden="true" />}
      <span>{photoUnavailableLabel(photo)}</span>
      <span>{photo?.title || photo?.originalName || t('照片不可用', 'Photo unavailable')}</span>
      {!photo?.availability && !isLocalPhoto(photo) && (
        <>
          {photo && onRepair ? (
            <button
              type="button"
              className="button"
              disabled={repairing}
              onClick={() => void onRepair(photo)}
            >
              {repairing ? t('处理中…', 'Working…') : t('重新定位', 'Relink')}
            </button>
          ) : (
            <span>{t('请在图库中重新定位', 'Relink the file in the library')}</span>
          )}
          {error && <span role="alert">{error}</span>}
        </>
      )}
    </div>
  );
}
