import type { GuestPage } from '@heynixie/computer-wire';

type PageControl = GuestPage['controls'][number];

// A control of a page by the name it reads as, which fails the test when the page has none.
export function findTestControl(page: GuestPage, name: string): PageControl {
  const found = page.controls.find((control) => control.name === name);

  if (found === undefined) {
    throw new Error(`no control reads as ${name}`);
  }

  return found;
}

// What an act on a control names: the page it was read on, and what it read as.
export function buildControlAsk(page: GuestPage, name: string) {
  const found = findTestControl(page, name);

  return {
    tab: page.tab,
    page: page.page,
    control: found.control,
    expect: {
      role: found.role,
      name: found.name,
      address: found.address,
      isPlainLink: found.isPlainLink,
      frame: found.frame,
      pageAddress: page.address,
    },
    withPicture: false,
  };
}
