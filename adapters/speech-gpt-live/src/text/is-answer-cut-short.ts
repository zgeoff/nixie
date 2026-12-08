import { collectWords } from './collect-words';

// the share of the answer's words below which the spoken text counts as short
const shortShare = 3 / 4;

// the share of a sentence's content words that must be spoken for the sentence to count as said
const saidShare = 2 / 3;

// Estimates whether the speech layer left part of an answer unsaid. It paraphrases with other words,
// so a short reply is cut short only when some sentence also lost most of its content words. A reply
// padded with words of its own can pass as whole, so the estimate errs that way.
export function isAnswerCutShort(sentText: string, spokenText: string): boolean {
  const spokenWords = collectWords(spokenText);

  if (spokenWords.length >= collectWords(sentText).length * shortShare) {
    return false;
  }

  const spoken = new Set(spokenWords.map((word) => word.normal));

  return sentText.split(/(?<=[.!?])\s+/u).some((sentence) => {
    const words = [...new Set(collectSentenceWords(sentence))];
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

// A sentence's content words: numbers and words of 4 or more letters, other than filler. A sentence
// with none, such as "Yes, it is.", is all its words, so it is said only when they are.
function collectSentenceWords(sentence: string): string[] {
  const words = collectWords(sentence).map((word) => word.normal);

  const contentWords = words.filter(
    (word) => /\d/u.test(word) || (word.length >= 4 && !fillerWords.has(word)),
  );

  return contentWords.length === 0 ? words : contentWords;
}
