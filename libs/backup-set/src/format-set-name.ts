// The name of a set's folder, padded so that the names sort by number.
export function formatSetName(set: number): string {
  return String(set).padStart(12, '0');
}
