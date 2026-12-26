// Text that a model wrote, such as a reminder's note, in a block of its own, so it never passes for
// nixie's own words or the user's. The ID is a fresh random one, so a closing tag in the text closes
// nothing.
export function renderModelText(text: string, blockID: string): string {
  return `<model-text id="${blockID}">${text}</model-text id="${blockID}">`;
}
