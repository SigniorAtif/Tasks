import type { ScheduleGroup, Series } from '@tasks/core';
import { describe, expect, it } from 'vitest';
import {
  blankValues,
  changedFields,
  changesTiming,
  checkCreateSeries,
  checkGroup,
  checkUpdateSeries,
  correctsAll,
  fieldMessage,
  firstProblemField,
  impactAsk,
  NEVER,
  NEW_GROUP,
  NO_GROUP,
  neverShowsWarning,
  problemsFromErrors,
  type SeriesFormValues,
  selectableGroups,
  suggestedFirstDay,
  toCreateGroup,
  toCreateSeries,
  toFullUpdate,
  toSplit,
  valuesFromSeries,
  withFirstDay,
  withGroupChosen,
} from './form-values.ts';

// Made-up rows, shaped like the sample timetable (packages/core/.../sample-timetable.ts).
const GROUP_ID = '0199d6a0-0000-7000-8000-000000000001';
const SERIES_ID = '0199d6a0-0000-7000-8000-000000000002';
const NEW_GROUP_ID = '0199d6a0-0000-7000-8000-000000000003';
const TODAY = '2026-10-13';

const sem3: ScheduleGroup = {
  id: GROUP_ID,
  name: 'Classes · Sem 3 (sample)',
  colorToken: 'teal',
  untilDate: '2026-11-27',
  observesHolidays: true,
  attendance: true,
  attendanceThresholdPct: 75,
  attendanceTrackingFrom: null,
};
/** Its last day has passed, so it counts as archived. */
const archived: ScheduleGroup = {
  ...sem3,
  id: '0199d6a0-0000-7000-8000-000000000009',
  name: 'Classes · Sem 2 (sample)',
  untilDate: '2026-07-01',
};

const lab: Series = {
  id: SERIES_ID,
  groupId: GROUP_ID,
  colorToken: null,
  title: 'Digital Systems Lab',
  subject: 'Digital Systems Lab',
  location: 'Lab 5',
  rule: { freq: 'weekly', interval: 2, byDay: ['TH'] },
  startDate: '2026-07-16',
  untilDate: null,
  startTime: '14:00:00',
  durationMin: 120,
  tzid: 'Asia/Kolkata',
  previousSeriesId: null,
};

/** A filled-in form for "Data Structures, Mon/Wed/Fri 08:00 in C-301". */
function filled(overrides: Partial<SeriesFormValues> = {}): SeriesFormValues {
  return {
    ...blankValues(TODAY, [sem3]),
    title: 'DS',
    subject: 'Data Structures',
    location: 'C-301',
    days: ['FR', 'MO', 'WE'],
    startTime: '08:00',
    ...overrides,
  };
}

describe('starting values', () => {
  it('picks the first group that is not archived, or "new group" when there is none', () => {
    expect(blankValues(TODAY, [archived, sem3]).groupId).toBe(GROUP_ID);
    expect(blankValues(TODAY, [archived]).groupId).toBe(NEW_GROUP);
    expect(blankValues(TODAY, []).groupId).toBe(NEW_GROUP);
  });

  it('counts a group as archived once its last day has passed, not on it', () => {
    expect(selectableGroups([archived, sem3], TODAY)).toEqual([sem3]);
    expect(selectableGroups([sem3], '2026-11-27')).toEqual([sem3]);
    expect(selectableGroups([sem3], '2026-11-28')).toEqual([]);
    expect(selectableGroups([{ ...sem3, untilDate: null }], '2099-01-01')).toHaveLength(1);
  });

  it('lists groups in the same order as the Groups screen: by name, numbers counted', () => {
    const named = (id: string, name: string) => ({ ...sem3, id, name, untilDate: null });
    const choices = selectableGroups([named('a', 'Sem 10'), named('b', 'Sem 9')], TODAY);
    expect(choices.map((g) => g.name)).toEqual(['Sem 9', 'Sem 10']);
  });

  it('offers archived groups only when the series already belongs to one', () => {
    expect(selectableGroups([archived, sem3], TODAY, archived.id)).toEqual([archived, sem3]);
  });

  describe("the first day suggests the group's earliest future first day, so a semester's date is typed once", () => {
    const startingOn = (startDate: string, groupId = GROUP_ID): Series => ({
      ...lab,
      id: `0199d6a0-0000-7000-8000-${startDate.replaceAll('-', '').padStart(12, '0')}`,
      groupId,
      startDate,
    });
    const series = [
      startingOn('2026-07-16'),
      startingOn('2027-01-11'),
      startingOn('2027-01-04'),
      startingOn('2026-10-20', archived.id),
    ];

    it('is the earliest first day in the group that is still to come', () => {
      expect(suggestedFirstDay(GROUP_ID, series, TODAY)).toBe('2027-01-04');
      expect(blankValues(TODAY, [sem3], series).startDate).toBe('2027-01-04');
    });

    it('leaves out one-offs: an orientation day is not when the classes start', () => {
      const orientation: Series = { ...startingOn('2026-12-28'), rule: { freq: 'once' } };
      expect(suggestedFirstDay(GROUP_ID, [...series, orientation], TODAY)).toBe('2027-01-04');
    });

    it('counts a series starting today', () => {
      expect(suggestedFirstDay(GROUP_ID, [...series, startingOn(TODAY)], TODAY)).toBe(TODAY);
    });

    it('follows the group picked until the user changes the first day', () => {
      const other = { ...sem3, id: NEW_GROUP_ID };
      const withOther = [...series, startingOn('2027-02-01', NEW_GROUP_ID)];
      const start = blankValues(TODAY, [sem3, other], withOther);
      const moved = withGroupChosen(start, NEW_GROUP_ID, withOther, TODAY);
      expect(moved).toMatchObject({ groupId: NEW_GROUP_ID, startDate: '2027-02-01' });

      const typed = { ...start, startDate: '2026-12-01' };
      expect(withGroupChosen(typed, NEW_GROUP_ID, withOther, TODAY)).toMatchObject({
        groupId: NEW_GROUP_ID,
        startDate: '2026-12-01',
      });
    });

    it('is today when nothing in the group starts later, or for a new group', () => {
      expect(suggestedFirstDay(GROUP_ID, [startingOn('2026-07-16')], TODAY)).toBe(TODAY);
      expect(suggestedFirstDay(NEW_GROUP, series, TODAY)).toBe(TODAY);
      expect(blankValues(TODAY, [], series).startDate).toBe(TODAY);
    });
  });

  it('fills the form from a series, leaving the subject empty when it is the title', () => {
    expect(valuesFromSeries(lab, TODAY)).toMatchObject({
      title: 'Digital Systems Lab',
      subject: '',
      location: 'Lab 5',
      days: ['TH'],
      interval: 2,
      startTime: '14:00',
      durationMin: '120',
      untilDate: '',
    });
  });

  it('shows a daily rule as every day of every week', () => {
    const run = { ...lab, rule: { freq: 'daily' as const, interval: 1 } };
    expect(valuesFromSeries(run, TODAY)).toMatchObject({
      days: ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'],
      interval: 1,
    });
  });
});

describe('request bodies', () => {
  it('builds a create body with the days Monday first and blanks as null', () => {
    expect(
      toCreateSeries(filled({ location: '  ' }), { series: SERIES_ID, group: GROUP_ID }),
    ).toEqual({
      id: SERIES_ID,
      groupId: GROUP_ID,
      colorToken: null,
      title: 'DS',
      subject: 'Data Structures',
      location: null,
      rule: { freq: 'weekly', interval: 1, byDay: ['MO', 'WE', 'FR'] },
      startDate: TODAY,
      untilDate: null,
      startTime: '08:00',
      durationMin: 60,
    });
  });

  it('leaves the subject out of a create when the user left it empty', () => {
    const body = toCreateSeries(filled({ subject: ' ' }), { series: SERIES_ID, group: GROUP_ID });
    expect(body).not.toHaveProperty('subject');
  });

  it('builds the new group from the inline fields, with no first day', () => {
    const values = filled({
      groupId: NEW_GROUP,
      newGroup: { name: 'Sem 4', colorToken: 'violet' },
    });
    expect(toCreateGroup(values, NEW_GROUP_ID)).toEqual({
      id: NEW_GROUP_ID,
      name: 'Sem 4',
      colorToken: 'violet',
    });
  });

  it('sends only what changed in an edit', () => {
    const initial = valuesFromSeries(lab, TODAY);
    expect(changedFields(initial, initial, GROUP_ID)).toEqual({});
    expect(
      changedFields({ ...initial, location: 'Lab 3', durationMin: '90' }, initial, GROUP_ID),
    ).toEqual({ location: 'Lab 3', durationMin: 90 });
  });

  it('sends the whole rule when the days change, and the new group id when it changes', () => {
    const initial = valuesFromSeries(lab, TODAY);
    expect(changedFields({ ...initial, days: ['TH', 'TU'] }, initial, NEW_GROUP_ID)).toEqual({
      groupId: NEW_GROUP_ID,
      rule: { freq: 'weekly', interval: 2, byDay: ['TU', 'TH'] },
    });
  });

  it('does not resend a daily rule the user did not touch', () => {
    const initial = valuesFromSeries({ ...lab, rule: { freq: 'daily', interval: 1 } }, TODAY);
    expect(changedFields({ ...initial, title: 'Lab' }, initial, GROUP_ID)).toEqual({
      title: 'Lab',
      // The subject was following the title, so it follows the new one.
      subject: 'Lab',
    });
  });
});

describe('a class in no group', () => {
  it('sends no group and its own colour, and opens the same way again', () => {
    const values = filled({ groupId: NO_GROUP, colorToken: 'pink' });
    const body = toCreateSeries(values, { series: SERIES_ID, group: NO_GROUP });
    expect(body).toMatchObject({ groupId: null, colorToken: 'pink' });

    const saved: Series = { ...lab, groupId: null, colorToken: 'pink' };
    expect(valuesFromSeries(saved, TODAY)).toMatchObject({ groupId: NO_GROUP, colorToken: 'pink' });
  });

  it('changes group with the colour going along', () => {
    const inGroup = valuesFromSeries(lab, TODAY);
    expect(changedFields({ ...inGroup, groupId: NO_GROUP }, inGroup, NO_GROUP)).toEqual({
      groupId: null,
      colorToken: 'blue',
    });
    const outside = valuesFromSeries({ ...lab, groupId: null, colorToken: 'pink' }, TODAY);
    expect(changedFields({ ...outside, groupId: GROUP_ID }, outside, GROUP_ID)).toEqual({
      groupId: GROUP_ID,
      colorToken: null,
    });
  });
});

describe('a one-off', () => {
  const dentist: Series = {
    ...lab,
    rule: { freq: 'once' },
    startDate: '2026-10-20',
    untilDate: '2026-10-20',
  };

  it('needs no days, and its last day is its only day', () => {
    const values = filled({ interval: NEVER, days: [], untilDate: '2026-12-01' });
    const body = toCreateSeries(values, { series: SERIES_ID, group: GROUP_ID });
    expect(body).toMatchObject({ rule: { freq: 'once' }, startDate: TODAY, untilDate: TODAY });
    expect(checkCreateSeries(body)).toEqual({ fields: {}, other: [] });
  });

  it('gets another day with both dates', () => {
    const initial = valuesFromSeries(dentist, TODAY);
    expect(initial).toMatchObject({ interval: NEVER, untilDate: '' });
    expect(changedFields(initial, initial, GROUP_ID)).toEqual({});
    const moved = { ...initial, startDate: '2026-10-22' };
    expect(changedFields(moved, initial, GROUP_ID)).toEqual({
      startDate: '2026-10-22',
      untilDate: '2026-10-22',
    });
    expect(impactAsk(moved, initial)).toEqual({ firstDay: '2026-10-22', lastDay: '2026-10-22' });
  });

  it('opens up again when it starts repeating', () => {
    const initial = valuesFromSeries(dentist, TODAY);
    const weekly = { ...initial, interval: 1, days: ['TU' as const] };
    expect(changedFields(weekly, initial, GROUP_ID)).toEqual({
      rule: { freq: 'weekly', interval: 1, byDay: ['TU'] },
      untilDate: null,
    });
  });
});

describe('Applies from', () => {
  const ID = '0199d6a0-0000-7000-8000-000000000004';

  it('starts a new timing today, or on the first day of a class still to begin', () => {
    expect(valuesFromSeries(lab, TODAY).appliesFrom).toBe(TODAY);
    const january = valuesFromSeries({ ...lab, startDate: '2027-01-04' }, TODAY);
    expect(january.appliesFrom).toBe('2027-01-04');
  });

  it('is asked for new days, interval, start time or length, and nothing else', () => {
    const initial = valuesFromSeries(lab, TODAY);
    const change = (fields: Partial<SeriesFormValues>) =>
      changesTiming({ ...initial, ...fields }, initial);
    expect(change({ days: ['FR'] })).toBe(true);
    expect(change({ interval: 1 })).toBe(true);
    expect(change({ startTime: '15:00' })).toBe(true);
    expect(change({ durationMin: '90' })).toBe(true);
    expect(change({ title: 'Lab', location: 'Lab 3', untilDate: '2026-11-20' })).toBe(false);
    // Happening once has no "from then on".
    expect(change({ interval: NEVER })).toBe(false);
  });

  it('splits from a later day, and corrects everything from the first', () => {
    const initial = valuesFromSeries(lab, TODAY);
    const later = { ...initial, startTime: '15:00' };
    expect(toSplit(later, initial, ID)).toEqual({ from: TODAY, id: ID });
    expect(toSplit(initial, initial, ID)).toBeUndefined();
    expect(toSplit({ ...later, appliesFrom: lab.startDate }, initial, ID)).toBeUndefined();
  });

  it('always says the day for a class whose timing changed before', () => {
    const initial = valuesFromSeries(lab, TODAY);
    const corrected = { ...initial, startTime: '15:00', appliesFrom: lab.startDate };
    expect(toSplit(corrected, initial, ID, true)).toEqual({ from: lab.startDate, id: ID });
  });

  it('follows the first day of a class that has not begun, until the user picks a day', () => {
    const january = valuesFromSeries({ ...lab, startDate: '2027-01-04' }, TODAY);
    expect(withFirstDay(january, '2026-12-28').appliesFrom).toBe('2026-12-28');
    const picked = { ...january, appliesFrom: '2027-01-11' };
    expect(withFirstDay(picked, '2026-12-28').appliesFrom).toBe('2027-01-11');
    expect(withFirstDay(valuesFromSeries(lab, TODAY), '2026-07-09').appliesFrom).toBe(TODAY);
  });

  it('is not "from the first day" while its year is being typed', () => {
    const initial = valuesFromSeries(lab, TODAY);
    expect(correctsAll({ ...initial, appliesFrom: '0202-10-13' })).toBe(false);
    expect(correctsAll({ ...initial, appliesFrom: lab.startDate })).toBe(true);
  });

  it('has to be a date', () => {
    const initial = valuesFromSeries(lab, TODAY);
    const values = { ...initial, startTime: '15:00', appliesFrom: '' };
    const split = toSplit(values, initial, ID);
    expect(checkUpdateSeries({ ...toFullUpdate(values, GROUP_ID), split }).fields).toEqual({
      appliesFrom: 'Applies from must be a date like 2026-10-13',
    });
  });

  it('is part of the question what new days would hide', () => {
    const initial = valuesFromSeries(lab, TODAY);
    const friday = { ...initial, days: ['FR' as const] };
    expect(impactAsk(friday, initial)).toEqual({ byDay: ['FR'], interval: 2, from: TODAY });
    expect(impactAsk({ ...friday, appliesFrom: lab.startDate }, initial)).toEqual({
      byDay: ['FR'],
      interval: 2,
    });
  });
});

describe('what the impact read is asked about an edit', () => {
  it('asks about the first day, last day and timing Save would send', () => {
    // The lab: Thursdays every 2 weeks since 16 Jul, no last day.
    const initial = valuesFromSeries(lab, TODAY);
    expect(impactAsk(initial, initial)).toBeUndefined();
    expect(impactAsk({ ...initial, location: 'Lab 3' }, initial)).toBeUndefined();
    expect(
      impactAsk(
        { ...initial, startDate: '2026-10-01', untilDate: '2026-11-20', days: ['TH', 'TU'] },
        initial,
      ),
    ).toEqual({
      firstDay: '2026-10-01',
      lastDay: '2026-11-20',
      byDay: ['TU', 'TH'],
      interval: 2,
      from: TODAY,
    });
    expect(impactAsk({ ...initial, interval: 1 }, initial)).toEqual({
      byDay: ['TH'],
      interval: 1,
      from: TODAY,
    });
  });

  it('asks about another group, but not about a new one or none, which end nothing', () => {
    const initial = valuesFromSeries(lab, TODAY);
    expect(impactAsk({ ...initial, groupId: archived.id }, initial)).toEqual({
      groupId: archived.id,
    });
    expect(impactAsk({ ...initial, groupId: NEW_GROUP }, initial)).toBeUndefined();
    expect(impactAsk({ ...initial, groupId: NO_GROUP }, initial)).toBeUndefined();
  });

  it('asks nothing about a change that hides nothing or is not filled in', () => {
    const initial = valuesFromSeries({ ...lab, untilDate: '2026-11-27' }, TODAY);
    // A cleared last day hides nothing; an empty first day and no days aren't a change yet.
    expect(
      impactAsk({ ...initial, untilDate: '', startDate: '', days: [] }, initial),
    ).toBeUndefined();
  });
});

describe('checking with the shared schemas', () => {
  const ids = { series: SERIES_ID, group: GROUP_ID };

  it('passes a complete form', () => {
    expect(checkCreateSeries(toCreateSeries(filled(), ids))).toEqual({ fields: {}, other: [] });
  });

  it('puts each schema message on its field, with the label in front', () => {
    const values = filled({
      title: '',
      days: [],
      durationMin: '',
      untilDate: '2026-10-01',
    });
    expect(checkCreateSeries(toCreateSeries(values, ids)).fields).toEqual({
      title: 'Title must not be empty',
      days: 'Pick at least one day',
      durationMin: 'Duration in minutes must be a number',
      untilDate: 'Last day must be on or after the first day',
    });
  });

  it('words the checks the schema leaves to zod', () => {
    const tooLong = checkCreateSeries(
      toCreateSeries(filled({ title: 'x'.repeat(81), durationMin: '0' }), ids),
    );
    expect(tooLong.fields).toEqual({
      title: 'Title must be at most 80 characters',
      durationMin: 'Duration in minutes must be at least 1',
    });
    const fraction = checkCreateSeries(toCreateSeries(filled({ durationMin: '1.5' }), ids));
    expect(fraction.fields.durationMin).toBe('Duration in minutes must be a whole number');
  });

  it('checks an edit as a whole, so the date order is checked too', () => {
    const values = filled({ startDate: '2026-10-13', untilDate: '2026-10-12' });
    expect(checkUpdateSeries(toFullUpdate(values, GROUP_ID)).fields).toEqual({
      untilDate: 'Last day must be on or after the first day',
    });
  });

  it('checks the new group with its own schema', () => {
    const values = filled({
      groupId: NEW_GROUP,
      newGroup: { name: ' ', colorToken: 'blue' },
    });
    expect(checkGroup(toCreateGroup(values, NEW_GROUP_ID)).fields).toEqual({
      groupName: 'Group name must not be empty',
    });
  });
});

describe("the server's 422", () => {
  it('maps body paths to fields, deeper paths to their start, the rest to "other"', () => {
    const problems = problemsFromErrors(
      [
        { path: 'rule.byDay.0', message: 'Invalid option' },
        { path: 'startTime', message: 'must be a time like 09:30' },
        { path: 'startTime', message: 'a second message is dropped' },
        { path: 'tzid', message: 'must be a time zone name like Asia/Kolkata' },
      ],
      'series',
    );
    expect(problems).toEqual({
      fields: { days: 'Invalid option', startTime: 'Starts at must be a time like 09:30' },
      other: ['tzid: must be a time zone name like Asia/Kolkata'],
    });
    expect(firstProblemField(problems)).toBe('days');
  });

  it('maps a group body path to the group fields', () => {
    expect(problemsFromErrors([{ path: 'name', message: 'must not be empty' }], 'group')).toEqual({
      fields: { groupName: 'Group name must not be empty' },
      other: [],
    });
  });

  it('capitalises a message that is not about the field name', () => {
    expect(fieldMessage('days', 'pick at least one day')).toBe('Pick at least one day');
  });
});

describe('neverShowsWarning', () => {
  // The group's last day is Friday 27 November.
  const says =
    "Classes · Sem 3 (sample) ends on 27 Nov 2026, before this class starts. It won't show on the calendar.";
  const isNew = blankValues(TODAY, [sem3]);
  const from = (startDate: string, more: Partial<SeriesFormValues> = {}) =>
    filled({ startDate, ...more });

  it("warns about a class that starts after its group's last day", () => {
    expect(neverShowsWarning(from('2026-11-28'), isNew, sem3)).toBe(says);
    expect(neverShowsWarning(from('2026-11-27'), isNew, sem3)).toBeUndefined();
    expect(neverShowsWarning(from('2026-12-01', { interval: NEVER }), isNew, sem3)).toBe(says);
  });

  it('goes by the first day the class meets, not the date typed', () => {
    // From Thursday the 26th on, Mondays first come on the 30th.
    expect(neverShowsWarning(from('2026-11-26', { days: ['MO'] }), isNew, sem3)).toBe(says);
    expect(neverShowsWarning(from('2026-11-26', { days: ['FR'] }), isNew, sem3)).toBeUndefined();
  });

  it('counts the weeks between classes, as the calendar does', () => {
    // Every 2 weeks from Thursday 26 November: that week's Monday has gone, the next is 7 December.
    const dec4 = { ...sem3, untilDate: '2026-12-04' };
    const mondays = (interval: number) => from('2026-11-26', { days: ['MO'], interval });
    expect(neverShowsWarning(mondays(1), isNew, dec4)).toBeUndefined();
    expect(neverShowsWarning(mondays(2), isNew, dec4)).toContain("won't show");
    expect(neverShowsWarning(mondays(2), isNew, { ...dec4, untilDate: '2026-12-07' })).toBe(
      undefined,
    );
  });

  it('is quiet while an earlier timing of the class shows', () => {
    // Thursdays from the 26th, changed to Mondays from the 27th: the 26th still shows.
    const saved: Series = {
      ...lab,
      startDate: '2026-11-26',
      rule: { freq: 'weekly', interval: 1, byDay: ['TH'] },
    };
    const initial = valuesFromSeries(saved, TODAY);
    const mondays: SeriesFormValues = { ...initial, days: ['MO'], appliesFrom: '2026-11-27' };
    expect(neverShowsWarning(mondays, initial, sem3, saved)).toBeUndefined();
    const all = { ...mondays, appliesFrom: '2026-11-26' };
    expect(neverShowsWarning(all, initial, sem3, saved)).toBe(says);

    const newest = { ...saved, startDate: '2026-12-03' };
    const now = valuesFromSeries(newest, TODAY);
    expect(neverShowsWarning(now, now, sem3, newest, [lab])).toBeUndefined();
    const late = { ...lab, startDate: '2026-11-27', untilDate: '2026-12-02' };
    expect(neverShowsWarning(now, now, sem3, newest, [late])).toBe(says);
  });

  it('says nothing without a last day, a whole date or a day of the week', () => {
    expect(
      neverShowsWarning(from('2027-01-04'), isNew, { ...sem3, untilDate: null }),
    ).toBeUndefined();
    expect(neverShowsWarning(from('2027-01-04'), isNew, undefined)).toBeUndefined();
    expect(neverShowsWarning(from(''), isNew, sem3)).toBeUndefined();
    expect(neverShowsWarning(from('2026-12-01', { days: [] }), isNew, sem3)).toBeUndefined();
    expect(neverShowsWarning(from('0202-12-01'), isNew, sem3)).toBeUndefined();
  });
});
