import { t } from '../../lib/i18n';
import { useRef, useState } from 'react';
import { Clock3, MapPin, Plus } from 'lucide-react';
import { PLAN_MAX_DATE, PLAN_MAX_TITLE, type ShootPlanInput } from '../../lib/planning-types';
import type { LibrarySnapshot, Photo } from '../../lib/types';
import { DatePickerField } from '../../components/DatePickerField';
import { PlanField } from './PlanFields';
import { PlanParts } from './PlanParts';
import { sharedFields } from './plan-content';

export function PlanDocument({ value, snapshot, photos, disabled, executionDateErrorId, onChange, onSnapshot, onSourceBusyChange }: {
  value: ShootPlanInput; snapshot: LibrarySnapshot; photos: Photo[]; onSnapshot: (snapshot: LibrarySnapshot) => void; onSourceBusyChange: (busy: boolean) => void;
  disabled: boolean; executionDateErrorId?: string; onChange: (value: ShootPlanInput) => void;
}) {
  const overview = useRef<HTMLDivElement>(null);
  const [addedFields, setAddedFields] = useState<ReadonlySet<string>>(() => new Set());
  const optionalFields = [['shootDate', t('时间', 'Time')], ['location', t('地点', 'Location')], ...sharedFields] as const;
  const visible = optionalFields.filter(([key]) => value[key].trim() || addedFields.has(key));
  const available = optionalFields.filter(([key]) => !value[key].trim() && !addedFields.has(key));
  const scheduleFields = visible.filter(([key]) => key === 'shootDate' || key === 'location');
  const preparationFields = visible.filter(([key]) => key !== 'shootDate' && key !== 'location');
  const renderField = ([key, label]: typeof optionalFields[number]) => <div key={key} className={`plan-overview-item plan-overview-${key}`} data-plan-field={key} onFocus={() => setAddedFields((current) => new Set([...current, key]))} onBlur={() => {
    if (!value[key].trim()) setAddedFields((current) => { const next = new Set(current); next.delete(key); return next; });
  }}>
    {key === 'shootDate' && <Clock3 size={14} aria-hidden="true" />}
    {key === 'location' && <MapPin size={14} aria-hidden="true" />}
    <PlanField label={label} value={value[key]} placeholder={label} maxLength={key === 'shootDate' ? PLAN_MAX_DATE : undefined} onChange={(text) => onChange({ ...value, [key]: text })} />
  </div>;
  return <article className="plan-document"><fieldset className="plan-document-fields" disabled={disabled}>
    <header className="plan-document-heading">
      <label className="plan-title-field"><span>{t('策划名称', 'Plan Name')}</span><input name="title" required maxLength={PLAN_MAX_TITLE} aria-label={t('策划名称', 'Plan Name')} placeholder={t('为这次拍摄命名', 'Give this shoot a name')} value={value.title} onChange={(event) => onChange({ ...value, title: event.target.value })} /></label>
      <div ref={overview} className="plan-overview-fields">
        <div className="plan-overview-schedule">
          <DatePickerField label={t('日期', 'Date')} name="executionDate" value={value.executionDate} disabled={disabled} errorId={executionDateErrorId}
            onChange={(executionDate) => onChange({ ...value, executionDate })} />
          {scheduleFields.map(renderField)}
        </div>
        {preparationFields.length > 0 && <div className="plan-overview-preparation">{preparationFields.map(renderField)}</div>}
      </div>
      {available.length > 0 && <details className="plan-add-fields"><summary><Plus size={13} />{t('添加信息', 'Add Details')}</summary><div className="plan-field-options">{available.map(([key, label]) => <button key={key} type="button" className="button" onClick={(event) => {
        setAddedFields((current) => new Set([...current, key]));
        event.currentTarget.closest('details')?.removeAttribute('open');
        requestAnimationFrame(() => overview.current?.querySelector<HTMLTextAreaElement>(`[data-plan-field="${key}"] textarea`)?.focus());
      }}>{label}</button>)}</div></details>}
    </header>
    <PlanParts snapshot={snapshot} value={value} photos={photos} onSnapshot={onSnapshot} onSourceBusyChange={onSourceBusyChange} disabled={disabled} onChange={onChange} />
  </fieldset></article>;
}
