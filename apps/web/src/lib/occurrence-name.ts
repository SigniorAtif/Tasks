// How a request names one occurrence.

import { extraIdOf, type ISODate, type Occurrence, paths } from '@tasks/core';

/** Which occurrence: its series and the date the rule generated (D-022), or an extra's id. */
export interface OccurrenceName {
  seriesId: string;
  /** `null` for an extra. */
  originalDate: ISODate | null;
  extraId?: string | undefined;
}

/** What to call `occ` in a change to it. */
export const occurrenceName = (occ: Occurrence): OccurrenceName => ({
  seriesId: occ.seriesId,
  originalDate: occ.originalDate,
  ...(occ.extra && { extraId: extraIdOf(occ) }),
});

/** Where it lives in the API: an extra has an address of its own. */
export const occurrencePath = ({ seriesId, originalDate, extraId }: OccurrenceName): string =>
  extraId === undefined
    ? `${paths.occurrences}/${seriesId}/${originalDate}`
    : `${paths.extras}/${extraId}`;
