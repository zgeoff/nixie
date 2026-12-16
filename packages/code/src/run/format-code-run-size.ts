const KIBIBYTE = 1024;
const MEBIBYTE = 1024 * 1024;

// A size as the code tool's sentences write it, such as 19.5 MiB.
export function formatCodeRunSize(bytes: number): string {
  if (bytes >= MEBIBYTE) {
    return `${(bytes / MEBIBYTE).toFixed(1)} MiB`;
  }

  if (bytes >= KIBIBYTE) {
    return `${(bytes / KIBIBYTE).toFixed(1)} KiB`;
  }

  return `${bytes} B`;
}
