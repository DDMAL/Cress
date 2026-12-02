// Keys shown in Help > Hotkeys. Every entry was checked against the editor
// (Handsontable 14 + Cress's own Ctrl/Cmd+S handler); keep it that way when
// adding keys. Handsontable maps Ctrl to Cmd on macOS.
const key = (k: string): string => `<div class="hotkey-entry">${k}</div>`;
const combo = (...keys: string[]): string => keys.map(key).join('<div>+</div>');
const entry = (combos: string[], description: string): string => `
            <div class="hotkey-entry-container">
                <div class="hotkey-container">${combos.join('<div>or</div>')}</div>
                <div class="hotkey-entry-description">${description}</div>
            </div>`;
const section = (title: string, entries: string[]): string => `
        <div class="hotkey-subcategory-container">
            <div class="hotkey-subcategory-title">${title}</div>${entries.join('')}
        </div>`;

/**
 * HTML for Hotkeys modal window
 */
export const hotkeysModal = `
    <div class="cress-modal-window-content" id="cress-modal-window-content-hotkeys">${[
      section('File', [entry([combo('Ctrl/Cmd', 'S')], 'Save')]),
      section('Editing a cell', [
        entry([key('Enter'), key('F2')], 'Edit the selected cell'),
        entry([key('Enter')], 'Finish editing and move down'),
        entry([key('Esc')], 'Cancel editing'),
        entry(
          [combo('Alt', 'Enter'), combo('Ctrl/Cmd', 'Enter')],
          'New line inside a cell',
        ),
        entry([key('Delete'), key('Backspace')], 'Clear the selected cells'),
      ]),
      section('Table', [
        entry([combo('Ctrl/Cmd', 'Z')], 'Undo'),
        entry([combo('Ctrl/Cmd', 'Shift', 'Z')], 'Redo'),
        entry([combo('Ctrl/Cmd', 'C')], 'Copy'),
        entry([combo('Ctrl/Cmd', 'X')], 'Cut'),
        entry([combo('Ctrl/Cmd', 'V')], 'Paste'),
      ]),
    ].join('')}
    </div>`;

export const errorLogsPanelContents = `<div class="panel-heading" id="errorLogHeading">
        <div class="panel-heading-title">Error Log</div>
        <svg class="icon">
            <use id="toggleErrorLog" xlink:href="${__ASSET_PREFIX__}/assets/img/icons.svg#dropdown-down"></use>
        </svg>
    </div>
    <div class="panel-contents" id="errorLogContents" style="overflow: scroll; padding: 0.5em 0.75em; max-height: 300px;"><div>`;
