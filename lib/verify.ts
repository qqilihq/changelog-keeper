import { blocks } from './blocks.ts';
import { CHANGE_TYPES, parse, type Diagnostic, type ParseOptions, type Release } from './parse.ts';

export interface VerifyOptions extends ParseOptions {
  /** The version being released. */
  version: string;
}

/**
 * Whether the changelog is ready to release `version`: everything `parse`
 * reports, plus a non-empty section for that version as the newest release,
 * and nothing left under Unreleased. It never changes the file -- wording,
 * grouping and date belong in a reviewed commit.
 */
export function verify(markdown: string, options: VerifyOptions): Diagnostic[] {
  const { version } = options;
  const { releases, diagnostics } = parse(markdown, options);
  const problems = [...diagnostics];
  const report = (line: number, message: string) => problems.push({ line, rule: 'release', message });

  const usesLinks = releases.some((release) => release.linked);
  const heading = `## ${usesLinks ? `[${version}]` : version} - ${today()}`;

  const unreleased = releases.find((release) => release.unreleased);
  if (unreleased && hasContent(unreleased.markdown)) {
    report(
      unreleased.line,
      `\`## ${unreleased.heading}\` still has entries. Move them under the release being made:\n\n  ${heading}`,
    );
  }

  const release = releases.find((candidate) => !candidate.unreleased && candidate.version === version);
  if (!release) {
    report(unreleased?.line ?? releases[0]?.line ?? 1, `There is no section for ${version}. Add one:\n\n  ${heading}`);
  } else {
    const newest = releases.find((candidate) => !candidate.unreleased);
    if (newest !== release) {
      report(release.line, `${version} is not the newest release; \`## ${newest?.heading ?? ''}\` is listed above it.`);
    }
    if (!release.sections.some((section) => section.entries.length > 0)) {
      report(release.line, `\`## ${release.heading}\` has no entries${missingEntriesHint(release, options)}.`);
    }
  }

  return problems.sort((a, b) => a.line - b.line);
}

/** Text that is not a list item under a section type, e.g. `TBD`, is not an
 * entry. Says where the entries go when the release has such text. */
function missingEntriesHint(release: Release, options: ParseOptions): string {
  if (release.sections.length === 0 && release.markdown !== '') {
    // Taken from the accepted section types, so that following the hint passes.
    const example = (options.sectionTypes ?? CHANGE_TYPES)[0];
    return ` under a section type${example === undefined ? '' : `, such as \`### ${example}\``}`;
  }
  if (release.sections.some((section) => section.markdown !== '')) {
    return '; write them as a list under the section type';
  }
  return '';
}

/** Whether `markdown` has more than blank lines and HTML comments, such as a
 * `<!-- add entries here -->` left under Unreleased, which GitHub does not show. */
function hasContent(markdown: string): boolean {
  return blocks(markdown).some(
    ({ token }) => token.type !== 'space' && !(token.type === 'html' && onlyComments(token.raw)),
  );
}

/** Scans forward only: a regular expression would search the rest of the text
 * for `-->` again from every `<!--` of a comment that is never closed. */
function onlyComments(html: string): boolean {
  let position = 0;
  for (;;) {
    const start = html.indexOf('<!--', position);
    if (html.slice(position, start === -1 ? undefined : start).trim() !== '') {
      return false;
    }
    if (start === -1) {
      return true;
    }
    // from the second `-`: `<!-->` and `<!--->` are whole, empty comments
    const end = html.indexOf('-->', start + 2);
    if (end === -1) {
      return false;
    }
    position = end + 3;
  }
}

/** The local date as `YYYY-MM-DD`, without locale data, which Node builds with
 * reduced ICU lack: there, `toLocaleDateString('sv-SE')` gives another format. */
function today(): string {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
}
