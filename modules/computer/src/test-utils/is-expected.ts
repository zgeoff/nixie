import type { PageControl } from '@heynixie/computer-wire';

export function isExpected(
  control: PageControl,
  name: string,
  expect: Pick<PageControl, 'address' | 'name' | 'role'>,
): boolean {
  return (
    control.control === name &&
    control.role === expect.role &&
    control.name === expect.name &&
    control.address === expect.address
  );
}
