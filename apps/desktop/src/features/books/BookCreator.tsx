import { t } from '../../lib/i18n';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Modal } from '../../components/ui';
import type { CreateBookInput } from '../../lib/book-types';

export function BookCreator({ busy, onClose, onCreate, initialSelected = [] }: {
  busy: boolean;
  onClose: () => void; onCreate: (input: CreateBookInput) => Promise<void>; initialSelected?: string[];
}) {
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  const titleInput = useRef<HTMLInputElement>(null);
  useEffect(() => { titleInput.current?.focus({ preventScroll: true }); }, []);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !title.trim()) return;
    setError('');
    try {
      await onCreate({ title: title.trim(), template: 'draft', pageWidth: 1200, pageHeight: 900,
        chapters: initialSelected.length ? [{ id: crypto.randomUUID(), title: '', photoIds: [...new Set(initialSelected)] }] : [] });
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
  }
  return <Modal title={t('创建画册', 'Create Photo Book')} closeDisabled={busy} onClose={() => { if (!busy) onClose(); }}>
    <form className="stack-form book-name-form" onSubmit={(event) => void submit(event)}>
      <label>{t('画册名称', 'Book Title')}<input ref={titleInput} autoFocus value={title} maxLength={200} required disabled={busy} onChange={(event) => setTitle(event.target.value)} /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="form-actions"><button className="button" type="button" disabled={busy} onClick={onClose}>{t('取消', 'Cancel')}</button><button className="button button-primary" type="submit" disabled={busy || !title.trim()}>{busy ? t('创建中…', 'Creating…') : t('创建', 'Create')}</button></div>
    </form>
  </Modal>;
}
