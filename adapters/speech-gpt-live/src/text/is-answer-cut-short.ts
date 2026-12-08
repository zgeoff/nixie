import { collectWords } from './collect-words';

// the share of a sentence's content words that must be spoken for the sentence to count as said
const saidShare = 2 / 3;

// Estimates whether the speech layer left part of an answer unsaid. It paraphrases and reorders, so a
// sentence of the answer counts as said when most of its content words were spoken, in any order.
// Content words are numbers and words of 4 or more letters, other than filler.
export function isAnswerCutShort(sentText: string, spokenText: string): boolean {
  if (collectWords(spokenText).length === 0) {
    return true;
  }

  const spoken = new Set(collectContentWords(spokenText));

  return sentText.split(/(?<=[.!?])\s+/u).some((sentence) => {
    const words = [...new Set(collectContentWords(sentence))];
    const saidCount = words.filter((word) => spoken.has(word)).length;

    return saidCount < words.length * saidShare;
  });
}

// Words of 4 or more letters that a paraphrase drops or swaps as freely as a short word, so they say
// nothing about whether a sentence was spoken.
const fillerWords: ReadonlySet<string> = new Set([
  'about',
  'also',
  'been',
  'from',
  'have',
  'here',
  'into',
  'just',
  'okay',
  'some',
  'than',
  'that',
  'their',
  'them',
  'then',
  'there',
  'they',
  'this',
  'were',
  'what',
  'when',
  'will',
  'with',
  'would',
  'your',
]);

function collectContentWords(text: string): string[] {
  return collectWords(text)
    .map((word) => word.normal)
    .filter((word) => /\d/u.test(word) || (word.length >= 4 && !fillerWords.has(word)));
}
