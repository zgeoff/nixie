// The words of a memory between two tags. The fence is fresh and random, so the words can't close the
// block and go on as if nixie said them.
export function renderWords(tag: 'memory-text' | 'memory-quote', words: string, fence: string) {
  return `<${tag} fence="${fence}">\n${words}\n</${tag} fence="${fence}">`;
}
