export function formatRecordedAt(time: number): string {
  const iso = new Date(time).toISOString();

  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}
