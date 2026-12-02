import Handsontable from 'handsontable';
import { MeiResult, updateStatus, ValidationTools } from './ValidationTools';
import * as Notification from '../utils/Notification';

const MEI_PROP = 'mei';

/** Cache key for a cell value; null for an empty cell. */
function meiKey(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  return typeof value === 'string' ? value : String(value);
}

/**
 * Validates the MEI column and renders invalid cells.
 *
 * Results are cached by the MEI text itself, not by row index, so they stay
 * correct when rows are sorted, moved, inserted or removed, and a slow result
 * for an old value can never overwrite the result for a newer edit. The
 * renderer looks up the cell's current value.
 */
export class MeiTools {
  private results = new Map<string, MeiResult>();
  private inFlight = new Set<string>();
  private validationTools = new ValidationTools();
  private table: Handsontable | null = null;
  private notifiedUnavailable = false;

  /** Validate the loaded MEI column and keep validating as it changes. */
  public attach(table: Handsontable): void {
    this.table = table;
    this.validate();

    table.addHook('afterChange', (changes) => {
      if (!changes) return;
      // Edited values go first so they are checked before the rest.
      const edited = changes
        .filter(
          ([, prop, oldValue, newValue]) =>
            prop === MEI_PROP && oldValue !== newValue,
        )
        .map(([, , , newValue]) => newValue);
      this.validate(edited, true);
    });
    // Removing or adding rows changes the set of values the status covers.
    table.addHook('afterRemoveRow', () => this.validate());
    table.addHook('afterCreateRow', () => this.validate());
  }

  /** Distinct non-empty MEI values currently in the table (all rows). */
  private currentValues(): string[] {
    if (!this.table) return [];
    const col = this.table.propToCol(MEI_PROP);
    if (typeof col !== 'number' || col < 0) return [];
    const keys = this.table.getSourceDataAtCol(col).map(meiKey);
    return [...new Set(keys.filter((key) => key !== null))];
  }

  /**
   * Validate every value that has no result yet and is not already being
   * validated. `first` values are placed at the front of the batch; with
   * `priority` (edits) the batch goes ahead of validation already queued.
   */
  private validate(first: unknown[] = [], priority = false): void {
    const pending = [
      ...new Set([...first.map(meiKey), ...this.currentValues()]),
    ].filter(
      (key) =>
        key !== null && !this.results.has(key) && !this.inFlight.has(key),
    );

    if (pending.length > 0) {
      pending.forEach((key) => this.inFlight.add(key));
      const settle = () => {
        pending.forEach((key) => this.inFlight.delete(key));
        if (pending.some((key) => !this.results.has(key))) {
          this.notifyUnavailable();
        }
        this.table?.render();
        this.refreshStatus();
      };
      this.validationTools.validateMany(pending, priority).then((results) => {
        results.forEach((result, key) => this.results.set(key, result));
        settle();
      }, settle);
    }
    this.refreshStatus();
  }

  private notifyUnavailable(): void {
    if (this.notifiedUnavailable) return;
    this.notifiedUnavailable = true;
    Notification.queueNotification(
      'MEI validation is unavailable right now',
      'error',
    );
  }

  /** Recompute the status from the values currently in the table. */
  private refreshStatus(): void {
    const values = this.currentValues();
    if (values.some((key) => this.inFlight.has(key))) {
      updateStatus('processing');
    } else if (values.some((key) => !this.results.has(key))) {
      // Validation could not run for some values.
      updateStatus('unknown');
    } else {
      const hasInvalid = values.some((key) => !this.results.get(key).isValid);
      updateStatus('done', hasInvalid);
    }
  }

  // Mei Renderer Functions
  public meiRender(
    instance: Handsontable,
    td: HTMLElement,
    row: number,
    col: number,
    prop: string,
    value: any,
    cellProperties: Handsontable.CellProperties,
  ) {
    Handsontable.dom.empty(td);
    // Cells are reused for other rows (scrolling, sorting), so clear the
    // highlight a previous invalid value may have left.
    td.style.backgroundColor = '';

    const key = meiKey(value);
    if (key === null) return td;

    const result = this.results.get(key);
    if (result && !result.isValid) {
      // container for the invalid cell
      const invalidContainer = document.createElement('div');
      invalidContainer.className = 'invalid-container';

      // mei data
      const meiData = document.createElement('span');
      meiData.textContent = key;
      invalidContainer.appendChild(meiData);

      // tooltip icon and text
      const tooltipContainer = document.createElement('div');
      tooltipContainer.className = 'tooltip-container';

      const tooltipContent = document.createElement('div');
      tooltipContent.className = 'tooltip-text';
      tooltipContent.textContent = result.errorMsg;

      const copyBtn = document.createElement('img');
      copyBtn.src = './Cress-gh/assets/img/copy-icon.svg';
      copyBtn.className = 'tooltip-copy';

      const tooltipIcon = document.createElement('img');
      tooltipIcon.src = './Cress-gh/assets/img/info-icon.svg';
      tooltipIcon.className = 'tooltip-icon';

      tooltipContent.appendChild(copyBtn);
      tooltipContainer.appendChild(tooltipContent);
      tooltipContainer.appendChild(tooltipIcon);
      invalidContainer.appendChild(tooltipContainer);

      td.appendChild(invalidContainer);
      td.style.backgroundColor = '#ffbeba';

      copyBtn.addEventListener('click', () => {
        // Copy the tooltipContent's text to the clipboard
        navigator.clipboard
          .writeText(result.errorMsg)
          .then(() => {
            Notification.queueNotification('Copied to clipboard', 'success');
          })
          .catch((err) => {
            Notification.queueNotification('Failed to copy text', 'error');
            console.error('Failed to copy text: ', err);
          });
      });
    } else {
      td.textContent = key;
    }

    return td;
  }
}
