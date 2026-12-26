// Whether an address is of a page of the browser's own, such as its history, which can name any site.
// A new tab names none.
export function isBrowserPage(address: string): boolean {
  return /^(?:chrome|devtools):/iu.test(address) && !/^chrome:\/\/new-?tab/iu.test(address);
}
