import { describe, expect, it } from 'vitest';
import { collectImageFilesFromDataTransfer, describeIgnoredFiles, describeUnsavedFiles } from './fileDrop';

/** A drop with no `webkitGetAsEntry` (what the plain `files` fallback serves). */
function dropOf(files: File[]): DataTransfer {
  return { items: [] as unknown as DataTransferItemList, files: files as unknown as FileList } as DataTransfer;
}

describe('collectImageFilesFromDataTransfer', () => {
  it('keeps images and counts what it left out', async () => {
    const png = new File(['x'], 'a.png', { type: 'image/png' });
    const jpg = new File(['x'], 'b.JPG');
    const txt = new File(['x'], 'notes.txt', { type: 'text/plain' });
    const pdf = new File(['x'], 'doc.pdf', { type: 'application/pdf' });
    const { images, ignored } = await collectImageFilesFromDataTransfer(dropOf([png, txt, jpg, pdf]));
    expect(images).toEqual([png, jpg]);
    expect(ignored).toBe(2);
  });

  it('reports nothing ignored for an all-image drop', async () => {
    const { images, ignored } = await collectImageFilesFromDataTransfer(
      dropOf([new File(['x'], 'a.webp', { type: 'image/webp' })]),
    );
    expect(images).toHaveLength(1);
    expect(ignored).toBe(0);
  });
});

describe('drop messages', () => {
  it('tells a person who dropped only non-images what to drop instead', () => {
    expect(describeIgnoredFiles(1, 0)).toMatch(/not an image.*PNG, JPEG, WebP, GIF, BMP or AVIF/);
    expect(describeIgnoredFiles(3, 0)).toMatch(/files are not images/);
  });

  it('says how many were left out of a mixed drop', () => {
    expect(describeIgnoredFiles(1, 4)).toBe('1 file was ignored: only PNG, JPEG, WebP, GIF, BMP or AVIF images can be added.');
    expect(describeIgnoredFiles(2, 4)).toMatch(/^2 files were ignored/);
  });

  it('says how many dropped images could not be stored', () => {
    expect(describeUnsavedFiles(1, 1)).toMatch(/That file could not be added/);
    expect(describeUnsavedFiles(2, 5)).toMatch(/^2 of 5 files could not be added/);
  });
});
