// A person types a code by hand, so case, spaces and dashes don't matter, O reads as 0, and I and L
// read as 1. The alphabet holds none of O, I and L.
export function normalizeEnrolmentCode(code: string): string {
  return code
    .toUpperCase()
    .replaceAll(/[\s-]/gu, '')
    .replaceAll('O', '0')
    .replaceAll(/[IL]/gu, '1');
}
