// Finds the elements of a page that match a selector, with those inside each open shadow root, in the
// order of the page. For the scripts that run inside a frame, so it is a string.
export const FIND_ALL_SCRIPT = `(selector) => {
  const collectIn = (root) => [...root.querySelectorAll('*')].flatMap((el) => [
    ...(el.matches(selector) ? [el] : []),
    ...(el.shadowRoot ? collectIn(el.shadowRoot) : []),
  ]);
  return collectIn(document);
}`;
