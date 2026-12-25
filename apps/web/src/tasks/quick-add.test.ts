import { describe, expect, it } from 'vitest';
import { readQuickAdd } from './quick-add.ts';

const names = (...list: string[]) => list.map((name) => ({ id: name, name }));
const projects = names('Pottery', 'Chem', 'Chem Lab', 'Run', 'Rust');

/** The title, project and minutes read from a line. */
function read(line: string, from = projects, kept: string[] = []) {
  const { title, project, estimate } = readQuickAdd(line, from, kept);
  return [title, project?.name ?? null, estimate?.minutes ?? null];
}

describe('readQuickAdd', () => {
  it('reads a project and an estimate, wherever they are', () => {
    expect(read('Fire the kiln @Pottery ~2h')).toEqual(['Fire the kiln', 'Pottery', 120]);
    expect(read('~30m @pottery Fire the kiln')).toEqual(['Fire the kiln', 'Pottery', 30]);
    expect(read('Fire @pottery the ~1h30m kiln')).toEqual(['Fire the kiln', 'Pottery', 90]);
  });

  it('says which part of the line each was read from', () => {
    expect(readQuickAdd('Fire it @pot ~2H', projects)).toMatchObject({
      project: { id: 'Pottery', text: '@pot' },
      estimate: { text: '~2H' },
    });
  });

  it('takes a whole name before the start of one, and the longest that fits', () => {
    expect(read('Report @chem')).toEqual(['Report', 'Chem', null]);
    expect(read('@Chem Lab report')).toEqual(['report', 'Chem Lab', null]);
    expect(read('@Chem Labels')).toEqual(['Labels', 'Chem', null]);
    expect(read('Clean up @pot')).toEqual(['Clean up', 'Pottery', null]);
  });

  it('leaves a name of no project, or of more than one', () => {
    for (const line of ['Call @dentist', 'Go @ru', 'Meet @ noon', 'Glaze @pottery, twice', '@']) {
      expect(read(line)).toEqual([line, null, null]);
    }
    expect(read('Plan @run', names('Run', 'run'))).toEqual(['Plan @run', null, null]);
  });

  it('leaves an address, and a symbol inside a word', () => {
    for (const line of ['Write to me@example.com', 'Write to a@pottery', 'cd a~2h']) {
      expect(read(line)).toEqual([line, null, null]);
    }
  });

  it('takes hours and minutes with a space between them', () => {
    expect(read('Essay ~1h 30m')).toEqual(['Essay', null, 90]);
    expect(read('Essay ~1h 30 pages')).toEqual(['Essay 30 pages', null, 60]);
    expect(read('Essay ~1h 30m', projects, ['~1h 30m'])).toEqual(['Essay ~1h 30m', null, null]);
  });

  it('leaves what is no estimate', () => {
    for (const line of ['Buy ~5', 'Buy ~0m', 'Wait ~2h30', 'Wait ~soon', 'Wait ~99999h', '~ 2h']) {
      expect(read(line)).toEqual([line, null, null]);
    }
  });

  it('reads the first of each, and leaves the others', () => {
    expect(read('Go @run @pottery ~1h ~2h')).toEqual(['Go @pottery ~2h', 'Run', 60]);
    expect(read('Go @nobody @run')).toEqual(['Go @nobody', 'Run', null]);
  });

  it('puts a part back in the title when its chip was removed', () => {
    const line = 'Fire it @Pottery ~2h';
    expect(read(line, projects, ['@pottery'])).toEqual(['Fire it @Pottery', null, 120]);
    expect(read(line, projects, ['@pottery', '~2h'])).toEqual([line, null, null]);
    // Not even as the start of it.
    expect(read('Clean @Chem Lab', projects, ['@chem lab'])).toEqual([
      'Clean @Chem Lab',
      null,
      null,
    ]);
  });

  it("doesn't look for symbols inside a project's name", () => {
    expect(read('Plan @Run ~2h club', names('Run ~2h club'))).toEqual([
      'Plan',
      'Run ~2h club',
      null,
    ]);
  });

  it('can leave no title at all, and keeps the spaces of the rest', () => {
    expect(read('@run ~5m')).toEqual(['', 'Run', 5]);
    expect(read('a  b @run')).toEqual(['a  b', 'Run', null]);
  });
});
