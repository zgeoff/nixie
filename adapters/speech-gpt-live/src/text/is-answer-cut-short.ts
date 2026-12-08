import { collectWords } from './collect-words';

// the share of the answer's words below which the spoken text counts as short
const shortShare = 3 / 4;

// the share of a sentence's content words that must be spoken for the sentence to count as said
const saidShare = 2 / 3;

// Estimates whether the speech layer left part of an answer unsaid: a sentence with none of its words
// spoken, or a short reply with a sentence that lost most of them. It paraphrases with other words, so
// a padded reply can pass as whole, and the estimate errs that way.
export function isAnswerCutShort(sentText: string, spokenText: string): boolean {
  const spokenWords = collectWords(spokenText);

  const spoken = new Set(spokenWords.map((word) => word.normal));

  const sentences = sentText
    .split(/(?<=[.!?])\s+/u)
    .map((sentence) => {
      const words = [...new Set(collectSentenceWords(sentence))];

      return {
        wordCount: words.length,
        saidCount: words.filter((word) => spoken.has(word)).length,
      };
    })
    .filter((sentence) => sentence.wordCount > 0);

  if (sentences.some((sentence) => sentence.saidCount === 0)) {
    return true;
  }

  if (spokenWords.length >= collectWords(sentText).length * shortShare) {
    return false;
  }

  return sentences.some((sentence) => sentence.saidCount < sentence.wordCount * saidShare);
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
