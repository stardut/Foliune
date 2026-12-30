import { memo, type CSSProperties } from 'react';
import type { BookBinding, BookPage, BookTemplate } from '../../lib/book-types';
import type { Photo } from '../../lib/types';
import { BookPageView } from './BookPageView';

/** Static cover study: no camera, measurements, observers or animation loop. */
export const BookBindingThumbnail = memo(function BookBindingThumbnail({ page, template, pageWidth, pageHeight, photos, binding, perspective = false }: {
  page?: BookPage; template: BookTemplate; pageWidth: number; pageHeight: number; photos: Photo[]; binding: BookBinding; perspective?: boolean;
}) {
  return <span
    className={`binding-thumbnail${perspective ? ' is-perspective' : ''}`}
    data-kind={binding.kind}
    data-material={binding.material}
    style={{ '--thumb-ratio': pageWidth / pageHeight, '--thumb-color': binding.color, '--thumb-paper': binding.paperColor, '--thumb-thread': binding.thread } as CSSProperties}
    aria-hidden="true"
  >
    <span className="binding-thumbnail-face">
      {page && <BookPageView
        thumbnail surface={false} page={page} template={template} pageWidth={pageWidth}
        pageHeight={pageHeight} photos={photos} number={1} binding={binding}
      />}
    </span>
    {binding.kind === 'sewn' && <span className="binding-thumbnail-stitches" />}
  </span>;
});
