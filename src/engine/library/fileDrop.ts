/**
 * Flattens a drag-and-drop `DataTransfer` (which may contain nested folders)
 * into a plain list of image `File`s, using the non-standard but universally
 * supported `webkitGetAsEntry` API (Chrome is required for WebGPU anyway).
 */

const IMAGE_EXTENSIONS = /\.(png|jpe?g|webp|gif|bmp|avif)$/i;

const ACCEPTED = 'PNG, JPEG, WebP, GIF, BMP or AVIF';

/** What a drop held: the images to add, and how many files were not images. */
export interface CollectedFiles {
  images: File[];
  ignored: number;
}

function isImageFile(file: File): boolean {
  return file.type.startsWith('image/') || IMAGE_EXTENSIONS.test(file.name);
}

function walkEntry(entry: FileSystemEntry, out: CollectedFiles): Promise<void> {
  return new Promise((resolve) => {
    if (entry.isFile) {
      (entry as FileSystemFileEntry).file(
        (file) => {
          if (isImageFile(file)) out.images.push(file);
          else out.ignored += 1;
          resolve();
        },
        () => resolve(),
      );
      return;
    }
    if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      const readBatch = () => {
        reader.readEntries(
          (entries) => {
            if (entries.length === 0) {
              resolve();
              return;
            }
            // readEntries may not return every entry in one call; keep reading.
            void Promise.all(entries.map((child) => walkEntry(child, out))).then(readBatch);
          },
          () => resolve(),
        );
      };
      readBatch();
      return;
    }
    resolve();
  });
}

/**
 * Extract every image `File` from a drop event's `DataTransfer`, recursing into
 * dropped folders, and count the files that were not images so the page can say
 * so rather than do nothing.
 */
export async function collectImageFilesFromDataTransfer(dataTransfer: DataTransfer): Promise<CollectedFiles> {
  const items = dataTransfer.items;
  if (items && items.length > 0 && typeof items[0]?.webkitGetAsEntry === 'function') {
    const entries = Array.from(items)
      .map((item) => item.webkitGetAsEntry())
      .filter((entry): entry is FileSystemEntry => entry !== null);
    if (entries.length > 0) {
      const out: CollectedFiles = { images: [], ignored: 0 };
      await Promise.all(entries.map((entry) => walkEntry(entry, out)));
      return out;
    }
  }
  const all = Array.from(dataTransfer.files);
  const images = all.filter(isImageFile);
  return { images, ignored: all.length - images.length };
}

/** The message for a drop that held files that are not images (`accepted` of the rest were added). */
export function describeIgnoredFiles(ignored: number, accepted: number): string {
  if (accepted === 0) {
    return ignored === 1
      ? `That file is not an image. Drop a ${ACCEPTED} file.`
      : `Those files are not images. Drop ${ACCEPTED} files.`;
  }
  return `${ignored} ${ignored === 1 ? 'file was' : 'files were'} ignored: only ${ACCEPTED} images can be added.`;
}

/** The message for images that were dropped but could not be decoded or stored. */
export function describeUnsavedFiles(failed: number, total: number): string {
  if (total === 1) {
    return 'That file could not be added: it is not a readable image, or your browser could not store it.';
  }
  return `${failed} of ${total} files could not be added: they are not readable images, or your browser could not store them.`;
}
