import Handsontable from 'handsontable';

/** Display size of an image, in pixels. */
export type ImageSize = { width: number; height: number };

/** Used until an image's size is known, and for images that fail to load. */
const FALLBACK_SIZE: ImageSize = { width: 60, height: 40 };

function isImageValue(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    (value.includes('http') || value.includes('base64'))
  );
}

/**
 * Renders the image column.
 *
 * Image sizes are cached by the image value itself, not by row index, so
 * they stay with their image when rows are sorted, moved, inserted or
 * removed. (Two rows holding the identical image share one size.)
 */
export class ImageTools {
  private sizes = new Map<string, ImageSize>();
  private loading = new Map<string, Promise<ImageSize>>();
  private renderScheduled = false;
  private readOnly: boolean;

  constructor(readOnly = false) {
    this.readOnly = readOnly;
  }

  /** The display size of an image, measuring it if needed. Never rejects. */
  getSize(value: string): Promise<ImageSize> {
    const cached = this.sizes.get(value);
    if (cached) return Promise.resolve(cached);
    let pending = this.loading.get(value);
    if (!pending) {
      pending = this.getImageDimensions(value)
        .then(([width, height]) => ({ width, height }))
        .catch(() => FALLBACK_SIZE)
        .then((size) => {
          // A manual resize made while measuring wins.
          if (!this.sizes.has(value)) this.sizes.set(value, size);
          this.loading.delete(value);
          return this.sizes.get(value);
        });
      this.loading.set(value, pending);
    }
    return pending;
  }

  /** Re-render once for any number of sizes that arrive together. */
  private scheduleRender(instance: Handsontable) {
    if (this.renderScheduled) return;
    this.renderScheduled = true;
    requestAnimationFrame(() => {
      this.renderScheduled = false;
      if (!instance.isDestroyed) instance.render();
    });
  }

  // Get image dimensions
  getImageDimensions(base64String: string): Promise<[number, number]> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const maxWidth = 60;
      const maxHeight = 60;
      img.onload = () => {
        const widthRatio = maxWidth / img.width;
        const heightRatio = maxHeight / img.height;
        let ratio;
        if (img.width > maxWidth || img.height > maxHeight) {
          ratio = Math.min(widthRatio, heightRatio);
        } else {
          ratio = Math.max(widthRatio, heightRatio);
        }
        img.width *= ratio;
        img.height *= ratio;
        resolve([img.width, img.height]);
      };
      img.onerror = reject;
      img.src = base64String;
    });
  }

  // Image Renderer Functions
  public imgRender(
    instance: Handsontable,
    td: HTMLElement,
    row: number,
    col: number,
    prop: string,
    value: any,
    cellProperties: Handsontable.CellProperties,
  ) {
    Handsontable.dom.empty(td);

    // Files exported from older tools store "no image" as the literal text
    // "[]"; treat it (and whitespace) like an empty cell so the upload control
    // shows. The cell value itself is left untouched.
    const trimmed = typeof value === 'string' ? value.trim() : value;
    if (trimmed === '[]' || trimmed === '') value = null;

    if (isImageValue(value)) {
      const container = document.createElement('div');
      container.classList.add('img-cell-container');

      const imgContainer = document.createElement('div');
      imgContainer.classList.add('img-container');

      const img = this.createImageElement(value);
      const size = this.sizes.get(value);
      if (!size) {
        this.getSize(value).then(() => this.scheduleRender(instance));
      }
      img.style.width = `${(size ?? FALLBACK_SIZE).width}px`;
      img.style.height = `${(size ?? FALLBACK_SIZE).height}px`;
      imgContainer.appendChild(img);

      // Read-only foreign view (#151): show the image but no resize handle and
      // no delete/change buttons, so the cell cannot be mutated.
      if (!this.readOnly) {
        const resizeHandle = this.createResizeHandle();
        this.makeImageResizable(img, resizeHandle, value);
        imgContainer.appendChild(resizeHandle);
      }

      container.appendChild(imgContainer);

      if (!this.readOnly) {
        const buttons = this.createButtons(instance, row, col);
        container.appendChild(buttons);
      }

      td.appendChild(container);
      cellProperties.readOnly = true;
    } else if (!value) {
      // Read-only: render an empty cell instead of the upload control, so a
      // foreign image column can never receive a new upload.
      if (!this.readOnly) {
        const input = this.handleImgUpload(instance, row, col);
        td.appendChild(input);
      }
      cellProperties.readOnly = true;
    } else {
      td.innerText = value;
    }
    return td;
  }

  // Image Upload Functions
  handleImgUpload(instance: Handsontable, row: number, col: number) {
    const container = document.createElement('div');
    container.classList.add('upload-img-container');

    const uploadImgButton = document.createElement('button');
    uploadImgButton.classList.add('upload-img-btn');

    const uploadImgIcon = document.createElement('img');
    uploadImgIcon.src = './Cress-gh/assets/img/upload-img.svg';
    uploadImgIcon.alt = 'Upload';
    uploadImgButton.appendChild(uploadImgIcon);

    const imgInput = document.createElement('input');
    imgInput.type = 'file';
    imgInput.accept = 'image/*';
    imgInput.style.display = 'none';

    uploadImgButton.addEventListener('click', () => {
      imgInput.click();
    });

    imgInput.addEventListener('change', (event) => {
      const file = (event.target as HTMLInputElement).files[0];
      if (file) {
        const reader = new FileReader();
        reader.onload = (e) => {
          const base64String = e.target.result as string;
          // The renderer measures the new image.
          instance.setDataAtCell(row, col, base64String);
        };
        reader.readAsDataURL(file);
      }
    });

    container.appendChild(uploadImgButton);
    container.appendChild(imgInput);
    return container;
  }

  createImageElement(value: string) {
    const img = document.createElement('img');
    img.style.overflow = 'hidden';
    img.style.maxWidth = '100%';
    img.style.maxHeight = '100%';
    img.src = value;
    img.addEventListener('mousedown', (event) => {
      event.preventDefault();
    });
    return img;
  }

  createResizeHandle() {
    const resizeHandle = document.createElement('div');
    resizeHandle.style.width = '10px';
    resizeHandle.style.height = '10px';
    resizeHandle.style.backgroundColor = 'gray';
    resizeHandle.style.position = 'absolute';
    resizeHandle.style.right = '0';
    resizeHandle.style.bottom = '0';
    resizeHandle.style.cursor = 'se-resize';
    return resizeHandle;
  }

  makeImageResizable(
    img: HTMLImageElement,
    resizeHandle: HTMLElement,
    value: string,
  ) {
    resizeHandle.addEventListener('mousedown', (event) => {
      event.preventDefault();
      const startX = event.clientX;
      const startY = event.clientY;
      const startWidth = img.offsetWidth;
      const startHeight = img.offsetHeight;

      const onMouseMove = (e: MouseEvent) => {
        const newWidth = startWidth + (e.clientX - startX);
        const newHeight = startHeight + (e.clientY - startY);
        img.style.width = `${newWidth}px`;
        img.style.height = `${newHeight}px`;
        this.sizes.set(value, { width: newWidth, height: newHeight });
      };

      const onMouseUp = () => {
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('mouseup', onMouseUp);
      };

      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
    });
  }

  createButtons(instance: Handsontable, row: number, col: number) {
    const buttonContainer = document.createElement('div');
    buttonContainer.classList.add('img-btn-container');

    const deleteButton = document.createElement('button');
    deleteButton.classList.add('icon-btn');
    const deleteIcon = document.createElement('img');
    deleteIcon.src = './Cress-gh/assets/img/remove-doc.svg';
    deleteIcon.alt = 'Delete';
    deleteIcon.title = 'Delete Image';
    deleteButton.appendChild(deleteIcon);
    deleteButton.addEventListener('click', () => {
      instance.setDataAtCell(row, col, '');
      instance.render();
    });

    const changeButton = document.createElement('button');
    changeButton.classList.add('icon-btn');
    const changeIcon = document.createElement('img');
    changeIcon.src = './Cress-gh/assets/img/rename-doc.svg';
    changeIcon.alt = 'Change';
    changeIcon.title = 'Change Image';
    changeButton.appendChild(changeIcon);
    changeButton.addEventListener('click', () => {
      const changeInput = this.handleImgUpload(instance, row, col);
      changeInput.querySelector('input').click();
    });

    buttonContainer.appendChild(deleteButton);
    buttonContainer.appendChild(changeButton);

    return buttonContainer;
  }
}
