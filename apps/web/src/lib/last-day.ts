import type { ISODate } from '@tasks/core';

/**
 * The last day worth asking the server about: `typed`, when there is one and it isn't the
 * `saved` one. Clearing it hides nothing.
 */
export const newLastDay = (
  typed: ISODate | null | undefined,
  saved: ISODate | null | undefined,
): ISODate | undefined => (typed && typed !== saved ? typed : undefined);
