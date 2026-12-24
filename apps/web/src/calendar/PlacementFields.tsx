import { describedBy, Field, inputClass } from '../components/form-controls.tsx';
import type { Problems } from '../lib/form-problems.ts';
import { PLACEMENT_LABELS, type PlacementField, type PlacementValues } from './model/placement.ts';

/** The date, start time and duration of one occurrence placed by hand. */
export function PlacementFields({
  values,
  errors,
  register,
  onChange,
}: {
  values: PlacementValues;
  errors: Problems<PlacementField>['fields'];
  register: (field: PlacementField) => (element: HTMLElement | null) => void;
  onChange: (field: PlacementField, value: string) => void;
}) {
  const input = (field: PlacementField) => ({
    id: `place-${field}`,
    ref: register(field),
    value: values[field],
    onChange: (event: { target: { value: string } }) => onChange(field, event.target.value),
    className: inputClass,
    ...describedBy(`place-${field}`, { error: errors[field] }),
  });
  const field = (name: PlacementField) => ({
    id: `place-${name}`,
    label: PLACEMENT_LABELS[name],
    error: errors[name],
  });
  return (
    <>
      <Field {...field('date')}>
        <input type="date" {...input('date')} />
      </Field>
      <Field {...field('startTime')}>
        <input type="time" {...input('startTime')} />
      </Field>
      <Field {...field('durationMin')}>
        <input type="number" inputMode="numeric" min={1} max={1440} {...input('durationMin')} />
      </Field>
    </>
  );
}
