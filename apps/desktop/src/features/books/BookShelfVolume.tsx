import { memo, type CSSProperties } from 'react';
import type { BookSummary } from '../../lib/book-types';
import type { Photo } from '../../lib/types';
import { t } from '../../lib/i18n';
import { BookCover } from './BookCover';
import { BookPageView } from './BookPageView';
import { defaultBinding } from './book-binding';
import { validCoverSize } from './book-cover-design';

export const BookShelfVolume = memo(function BookShelfVolume({ book, photoMap, busy }: {
  book: BookSummary; photoMap: ReadonlyMap<string, Photo>; busy: boolean;
}) {
  const cover = book.shelfCover;
  const coverPhotos = cover?.page.items.flatMap(({ photoId }) => {
    const photo = photoMap.get(photoId);
    return photo ? [photo] : [];
  }) ?? [];
  const available = !!cover && coverPhotos.length === cover.page.items.length
    && coverPhotos.every((photo) => photo.originalAvailable && photo.thumbnailAvailable && validCoverSize(photo.width, photo.height));
  const fallbackPhoto = book.coverPhotoId ? photoMap.get(book.coverPhotoId) : undefined;
  const binding = cover?.binding ?? defaultBinding(cover?.template ?? 'gallery');
  const style = {
    '--shelf-ratio': available ? cover.pageWidth / cover.pageHeight : 1,
    '--shelf-color': binding.color,
    '--shelf-paper': binding.paperColor,
    '--shelf-thread': binding.thread,
  } as CSSProperties;
  return <>
    <div className="book-shelf-stage">
      <div className={`book-shelf-volume${available ? '' : ' is-fallback'}`}
        data-kind={binding.kind} data-material={binding.material} data-finish={binding.finish} style={style}>
        {available ? <button type="button" className="book-cover book-shelf-trigger" disabled={busy}
          aria-label={t(`打开画册 ${book.title}`, `Open photo book ${book.title}`)} title={book.title}>
          <span className="book-shelf-object">
            <i className="book-shelf-spine" aria-hidden="true" />
            <span className="book-shelf-front">
              <BookPageView thumbnail surface={false} page={cover.page} template={cover.template}
                pageWidth={cover.pageWidth} pageHeight={cover.pageHeight} photos={coverPhotos} number={1} binding={binding} />
            </span>
            <i className="book-shelf-paper" aria-hidden="true" />
            {binding.kind === 'sewn' && <i className="book-shelf-stitches" aria-hidden="true" />}
          </span>
        </button> : <BookCover key={`${fallbackPhoto?.id}:${fallbackPhoto?.thumbnailUrl}:${fallbackPhoto?.availability}`}
          title={book.title} photo={fallbackPhoto} hasPhotos={book.photoCount > 0} busy={busy} />}
      </div>
    </div>
    <h2 className="book-shelf-title"><span title={book.title}>{book.title}</span></h2>
  </>;
});
