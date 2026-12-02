/**
 * Batched MEI validation helpers. Pure functions (no DOM, no workers) so
 * they can be checked outside the browser.
 *
 * Several snippets are validated in one xmllint call by putting each one in
 * its own <layer> of the MEI template, on its own lines. xmllint reports
 * errors as "file_0.xml:LINE: message", so each error is mapped back to the
 * snippet whose line range contains LINE.
 */

/** Result of validating one MEI snippet. */
export type MeiResult = { isValid: boolean; errorMsg: string | null };

/** One snippet's place in a batch document (1-based line numbers). */
export interface BatchEntry {
  value: string;
  /** Line of the wrapping <layer> tag. */
  firstLine: number;
  /** First line of the snippet itself. */
  valueLine: number;
  /** Line of the closing </layer> tag. */
  lastLine: number;
}

export interface Batch {
  xml: string;
  entries: BatchEntry[];
}

const TEMPLATE_LAYER = /<layer n="1">\s*<\/layer>/;
const ERROR_LOCATION = /^[^:\s]+:(\d+):\s*/;

export function formatErrors(errors: string[]): string {
  return errors.map((line) => line + '\n').join('');
}

/** Split the MEI template around its empty <layer n="1">. */
export function splitTemplate(template: string): {
  head: string;
  tail: string;
} {
  const match = TEMPLATE_LAYER.exec(template);
  if (!match) throw new Error('The MEI template has no empty <layer n="1">');
  return {
    head: template.slice(0, match.index),
    tail: template.slice(match.index + match[0].length),
  };
}

function countLines(text: string): number {
  return text.split('\n').length;
}

/**
 * Build one document holding every value in its own layer. Values must be
 * distinct and well-formed XML fragments (so none can close its layer early).
 */
export function buildBatch(
  values: string[],
  head: string,
  tail: string,
): Batch {
  const parts = [head];
  const entries: BatchEntry[] = [];
  let line = countLines(head);
  values.forEach((value, i) => {
    // XML parsers turn \r\n and \r into \n; do it here so line numbers match.
    const text = value.replace(/\r\n?/g, '\n');
    const valueLine = line + 1;
    const lastLine = valueLine + countLines(text);
    entries.push({ value, firstLine: line, valueLine, lastLine });
    parts.push(`<layer n="${i + 1}">\n${text}\n</layer>\n`);
    line = lastLine + 1;
  });
  parts.push(tail);
  return { xml: parts.join(''), entries };
}

/**
 * Turn xmllint's errors for a batch into a result per value. Line numbers
 * are rewritten relative to the value ("Line 2: ..."); errors on the wrapping
 * <layer> keep just the message.
 *
 * Returns null when an error cannot be attributed to a value, so the caller
 * can retry with smaller batches. In a batch of one, every error belongs to
 * that value.
 */
export function mapErrors(
  batch: Batch,
  errors: string[] | null,
): Map<string, MeiResult> | null {
  const messages = new Map<string, string[]>(
    batch.entries.map((entry) => [entry.value, []]),
  );
  for (const error of errors ?? []) {
    const location = ERROR_LOCATION.exec(error);
    const line = location ? Number(location[1]) : NaN;
    const message = location ? error.slice(location[0].length) : error;
    const entry =
      batch.entries.find((e) => line >= e.firstLine && line <= e.lastLine) ??
      (batch.entries.length === 1 ? batch.entries[0] : undefined);
    if (!entry) return null;
    const relative = line - entry.valueLine + 1;
    const inValue =
      relative >= 1 && relative <= entry.lastLine - entry.valueLine;
    messages
      .get(entry.value)
      .push(inValue ? `Line ${relative}: ${message}` : message);
  }

  const results = new Map<string, MeiResult>();
  messages.forEach((lines, value) => {
    results.set(
      value,
      lines.length === 0
        ? { isValid: true, errorMsg: null }
        : { isValid: false, errorMsg: formatErrors(lines) },
    );
  });
  return results;
}
