// What the add box reads in a line like `Fire the kiln @pottery ~2h`: the title, the project
// and the estimate. What it doesn't understand stays in the title, just as it was typed.

import { parseEstimate } from '@tasks/core';

interface NamedProject {
  id: string;
  name: string;
}

/** A project, and how much of the text named it. */
interface Found {
  project: NamedProject;
  length: number;
}

export interface QuickAdd {
  /** The line without the parts that were read. */
  title: string;
  /** `text` is the part it was read from. */
  project: { id: string; name: string; text: string } | null;
  estimate: { minutes: number; text: string } | null;
}

/** An `@` or `~` that starts a word. The one in `me@example.com` doesn't. */
const SYMBOL = /(?<!\S)[@~](?=\S)/g;

const lower = (text: string) => text.toLowerCase();

/**
 * Reads the first `@` that names a project and the first `~` that's an estimate. Parts in
 * `kept` stay in the title: the user removed their chip. Compared without regard to capitals.
 */
export function readQuickAdd(
  line: string,
  projects: readonly NamedProject[],
  kept: readonly string[] = [],
): QuickAdd {
  let project: QuickAdd['project'] = null;
  let estimate: QuickAdd['estimate'] = null;
  const parts: { start: number; end: number }[] = [];

  for (const { index: start } of line.matchAll(SYMBOL)) {
    // Inside a project's name that was read already, like `@R ~ D`.
    if (parts.some((part) => start < part.end)) continue;
    const rest = line.slice(start + 1);
    const take = (length: number): string | null => {
      const end = start + 1 + length;
      const text = line.slice(start, end);
      if (kept.some((part) => lower(part) === lower(text))) return null;
      parts.push({ start, end });
      return text;
    };
    if (line[start] === '@') {
      const found: Found | null = project === null ? findProject(rest, projects) : null;
      const text: string | null = found && take(found.length);
      if (found && text) project = { id: found.project.id, name: found.project.name, text };
    } else {
      // The sheet takes `1h 30m` too. Reading only the `1h` would leave "30m" in the title.
      const word = /^\d+h\s+\d+m(?!\S)/i.exec(rest)?.[0] ?? firstWord(rest);
      // `~5` could be "about 5", so here the unit is needed.
      const minutes: number | null =
        estimate === null && /[hm]$/i.test(word) ? parseEstimate(word) : null;
      const text: string | null = minutes === null ? null : take(word.length);
      if (minutes && text) estimate = { minutes, text };
    }
  }

  const title = parts.reduceRight(
    (left, { start, end }) => `${left.slice(0, start).trimEnd()} ${left.slice(end).trimStart()}`,
    line,
  );
  return { title: title.trim(), project, estimate };
}

const firstWord = (text: string) => /^\S*/.exec(text)?.[0] ?? '';

/**
 * The project named at the start of `text`: by its whole name, the longest one that fits, or
 * else by a first word that only one project's name starts with. `null` for none or several.
 */
function findProject(text: string, projects: readonly NamedProject[]): Found | null {
  const only = (found: readonly NamedProject[], length: number) => {
    const [project] = found;
    return project && found.length === 1 ? { project, length } : null;
  };
  const named = projects.filter(({ name }) => {
    const next = text.charAt(name.length);
    return lower(text.slice(0, name.length)) === lower(name) && next.trim() === '';
  });
  if (named.length > 0) {
    const longest = Math.max(...named.map(({ name }) => name.length));
    return only(
      named.filter(({ name }) => name.length === longest),
      longest,
    );
  }
  const word = firstWord(text);
  return only(
    projects.filter(({ name }) => lower(name).startsWith(lower(word))),
    word.length,
  );
}
