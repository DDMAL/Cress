import { validationStatus } from '../Types';

/** Result of validating one MEI snippet. */
export type MeiResult = { isValid: boolean; errorMsg: string | null };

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

function formatErrors(errors: string[]): string {
  return errors.map((line) => line + '\n').join('');
}

export class ValidationTools {
  private resources: Promise<{ schema: string; template: string }> | null =
    null;

  constructor() {
    // Start downloading the schema early; a failure is reported by the first
    // validateMany() call instead of as an unhandled rejection here.
    this.loadResources().catch(() => {});
  }

  private loadResources(): Promise<{ schema: string; template: string }> {
    if (this.resources === null) {
      this.resources = Promise.all([
        fetchText('assets/validation/mei-all.rng'),
        fetchText('assets/validation/mei_template.mei'),
      ]).then(([schema, template]) => ({ schema, template }));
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
  public async validateMany(values: string[]): Promise<Map<string, MeiResult>> {
    const { schema, template } = await this.loadResources();
    const results = new Map<string, MeiResult>();
    await Promise.all(
      values.map((value) =>
        this.validateOne(value, schema, template).then((result) => {
          if (result) results.set(value, result);
        }),
      ),
    );
    return results;
  }

  /** Resolves with null when the validation itself failed. */
  private validateOne(
    value: string,
    schema: string,
    meiTemplate: string,
  ): Promise<MeiResult | null> {
    return new Promise((resolve) => {
      try {
        const parser = new DOMParser();

        // Check if user's MEI input is well-formed XML before inserting
        const wrappedValue = `<root>${value}</root>`;
        const userDoc = parser.parseFromString(wrappedValue, 'text/xml');
        const parseError = userDoc.querySelector('parsererror');
        if (parseError) {
          resolve({
            isValid: false,
            errorMsg: formatErrors([parseError.textContent || 'Malformed XML']),
          });
          return;
        }

        const meiDoc = parser.parseFromString(meiTemplate, 'text/xml');
        const layer = meiDoc.documentElement.querySelector('layer');
        layer.innerHTML = value;
        const toBeValidated = new XMLSerializer().serializeToString(meiDoc);

        const worker = new Worker(
          __ASSET_PREFIX__ + 'workers/ValidationWorker.js',
        );
        worker.onmessage = (message: { data: string[] | null }) => {
          worker.terminate();
          const errors = message.data;
          resolve(
            !errors || errors.length === 0
              ? { isValid: true, errorMsg: null }
              : { isValid: false, errorMsg: formatErrors(errors) },
          );
        };
        worker.onerror = (event) => {
          worker.terminate();
          console.error('MEI validation worker failed:', event.message);
          resolve(null);
        };
        worker.postMessage({ mei: toBeValidated, schema });
      } catch (e) {
        console.error('MEI validation failed:', e);
        resolve(null);
      }
    });
  }
}
