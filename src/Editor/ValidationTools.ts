import { validationStatus } from '../Types';
import {
  buildBatch,
  formatErrors,
  mapErrors,
  MeiResult,
  splitTemplate,
} from './MeiBatch';

export type { MeiResult } from './MeiBatch';

/** Snippets per xmllint call; the cost is mostly parsing the schema. */
const CHUNK_SIZE = 100;
/** A request taking longer than this is treated as a crashed worker. */
const REQUEST_TIMEOUT_MS = 60000;

/**
 * The worker could not start or timed out. Retrying with smaller batches
 * would not help, so the values stay unchecked (and are retried on the next
 * change).
 */
class WorkerUnavailableError extends Error {}

/**
 * Update the UI with the validation results. Called when the WebWorker finishes validating.
 */
export function updateStatus(
  status: validationStatus,
  hasInvalid?: boolean,
): void {
  const meiStatus: HTMLSpanElement =
    document.getElementById('validation_status')!;
  switch (status) {
    case 'processing':
      meiStatus.textContent = 'checking...';
      meiStatus.style.color = 'gray';
      break;

    case 'done':
      if (hasInvalid) {
        meiStatus.textContent = 'INVALID';
        meiStatus.style.color = 'red';
      } else {
        meiStatus.textContent = 'VALID';
        meiStatus.style.color = '#4bc14b';
      }
      break;

    default:
      meiStatus.textContent = 'unknown';
      meiStatus.style.color = 'gray';
      break;
  }
}

async function fetchText(path: string): Promise<string> {
  const response = await fetch(__ASSET_PREFIX__ + path);
  if (!response.ok) {
    throw new Error(`Could not load ${path} (HTTP ${response.status})`);
  }
  return response.text();
}

/** Parser error for a value that is not well-formed XML, else null. */
function wellFormednessError(value: string): string | null {
  const doc = new DOMParser().parseFromString(
    `<root>${value}</root>`,
    'text/xml',
  );
  const parseError = doc.querySelector('parsererror');
  return parseError ? parseError.textContent || 'Malformed XML' : null;
}

interface Resources {
  schema: string;
  head: string;
  tail: string;
}

interface Request {
  id: number;
  xml: string;
  priority: boolean;
  resolve: (errors: string[]) => void;
  reject: (error: Error) => void;
}

/**
 * Validates MEI snippets in a single long-lived worker that receives the
 * schema once. Snippets are validated in batches (see MeiBatch), one request
 * at a time; priority requests (edits) go ahead of queued ones.
 */
export class ValidationTools {
  private resources: Promise<Resources> | null = null;
  private worker: Worker | null = null;
  private queue: Request[] = [];
  private running: Request | null = null;
  private timeout: ReturnType<typeof setTimeout> | null = null;
  private nextId = 1;

  constructor() {
    // Start downloading the schema early; a failure is reported by the first
    // validateMany() call instead of as an unhandled rejection here.
    this.loadResources().catch(() => {});
  }

  private loadResources(): Promise<Resources> {
    if (this.resources === null) {
      this.resources = Promise.all([
        fetchText('assets/validation/mei-all.rng'),
        fetchText('assets/validation/mei_template.mei'),
      ]).then(([schema, template]) => ({
        schema,
        ...splitTemplate(template),
      }));
    }
    return this.resources;
  }

  /**
   * Validate several MEI snippets.
   *
   * Resolves with a result for every value that could be checked. A value is
   * left out of the map when its validation could not run (e.g. the worker
   * crashed), so the caller never shows a user error for a tool failure.
   * Rejects only when validation is unavailable altogether (the schema or the
   * template could not be loaded).
   */
  public async validateMany(
    values: string[],
    priority = false,
  ): Promise<Map<string, MeiResult>> {
    const resources = await this.loadResources();
    const results = new Map<string, MeiResult>();
    const wellFormed: string[] = [];
    for (const value of new Set(values)) {
      const error = wellFormednessError(value);
      if (error) {
        results.set(value, { isValid: false, errorMsg: formatErrors([error]) });
      } else {
        wellFormed.push(value);
      }
    }
    const chunks: Promise<void>[] = [];
    for (let i = 0; i < wellFormed.length; i += CHUNK_SIZE) {
      chunks.push(
        this.validateChunk(
          wellFormed.slice(i, i + CHUNK_SIZE),
          resources,
          priority,
          results,
        ),
      );
    }
    await Promise.all(chunks);
    return results;
  }

  /**
   * Validate one batch. If the worker fails or an error cannot be mapped to
   * a value, split the batch in half and retry, down to single values.
   */
  private async validateChunk(
    values: string[],
    resources: Resources,
    priority: boolean,
    results: Map<string, MeiResult>,
  ): Promise<void> {
    const batch = buildBatch(values, resources.head, resources.tail);
    let mapped: Map<string, MeiResult> | null = null;
    try {
      mapped = mapErrors(
        batch,
        await this.request(batch.xml, resources.schema, priority),
      );
    } catch (e) {
      console.error('MEI validation failed:', e);
      if (e instanceof WorkerUnavailableError) return;
    }
    if (mapped) {
      mapped.forEach((result, value) => results.set(value, result));
      return;
    }
    if (values.length === 1) return; // this value could not be validated
    const half = Math.ceil(values.length / 2);
    await Promise.all([
      this.validateChunk(values.slice(0, half), resources, priority, results),
      this.validateChunk(values.slice(half), resources, priority, results),
    ]);
  }

  private request(
    xml: string,
    schema: string,
    priority: boolean,
  ): Promise<string[]> {
    return new Promise((resolve, reject) => {
      const request = { id: this.nextId++, xml, priority, resolve, reject };
      // Priority requests keep their order but go before normal ones.
      const index = priority
        ? this.queue.findIndex((queued) => !queued.priority)
        : -1;
      if (index === -1) this.queue.push(request);
      else this.queue.splice(index, 0, request);
      this.next(schema);
    });
  }

  /** Send the next queued request to the worker if it is idle. */
  private next(schema: string): void {
    if (this.running || this.queue.length === 0) return;
    const request = this.queue.shift();
    this.running = request;
    this.timeout = setTimeout(
      () =>
        this.crashed(
          schema,
          new WorkerUnavailableError('MEI validation timed out'),
        ),
      REQUEST_TIMEOUT_MS,
    );
    this.getWorker(schema).postMessage({ id: request.id, xml: request.xml });
  }

  private finish(schema: string): Request | null {
    const request = this.running;
    this.running = null;
    clearTimeout(this.timeout);
    // Run the next request after the caller has settled this one.
    setTimeout(() => this.next(schema), 0);
    return request;
  }

  /** Drop the worker (a new one is started for the next request). */
  private crashed(schema: string, error: Error): void {
    this.worker?.terminate();
    this.worker = null;
    this.finish(schema)?.reject(error);
  }

  private getWorker(schema: string): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(__ASSET_PREFIX__ + 'workers/ValidationWorker.js');
    worker.onmessage = (
      event: MessageEvent<{ id: number; errors?: string[]; failed?: string }>,
    ) => {
      const { id, errors, failed } = event.data;
      // Ignore a replaced worker, or a reply to a timed-out request.
      if (this.worker !== worker || this.running?.id !== id) return;
      const request = this.finish(schema);
      if (failed !== undefined) request.reject(new Error(failed));
      else request.resolve(errors);
    };
    worker.onerror = (event) => {
      event.preventDefault();
      if (this.worker !== worker) return;
      // An error without a message means the worker script did not load;
      // one with a message came from validating this request's document.
      this.crashed(
        schema,
        event.message
          ? new Error(`MEI validation worker crashed: ${event.message}`)
          : new WorkerUnavailableError('MEI validation worker could not start'),
      );
    };
    worker.postMessage({ type: 'init', schema });
    this.worker = worker;
    return worker;
  }
}
