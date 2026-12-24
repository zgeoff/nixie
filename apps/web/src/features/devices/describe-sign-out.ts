import { formatList } from './format-list.ts';

export interface SignOutPlan {
  // The name of each other browser that ends with it.
  readonly ends: readonly string[];

  // The name of each other browser whose maker is gone, so it may end too.
  readonly mayEnd: readonly string[];

  // Whether the browser in use is one that ends, or one that may.
  readonly endsThisOne: 'yes' | 'maybe' | 'no';
}

const NEXT_STEP = 'You then need a code from nixie enrol-code, which you run on the host.';

// What signing a browser out ends beside it, one sentence for each thing to know. Empty when it ends
// alone.
export function describeSignOut(plan: SignOutPlan): readonly string[] {
  const sentences: string[] = [];

  if (plan.ends.length > 0) {
    sentences.push(`This also signs out ${formatNames(plan.ends)}, signed in from it.`);
  }

  if (plan.mayEnd.length > 0) {
    sentences.push(
      `It may also sign out ${formatNames(plan.mayEnd)}, because the browser that signed ${plan.mayEnd.length === 1 ? 'it' : 'them'} in is gone.`,
    );
  }

  if (plan.endsThisOne === 'yes') {
    sentences.push(`This browser was signed in from it, so it ends too. ${NEXT_STEP}`);
  }

  if (plan.endsThisOne === 'maybe') {
    sentences.push(
      `This browser may end too, because the browser that signed it in is gone. ${NEXT_STEP}`,
    );
  }

  return sentences;
}

// What a sign-out ended, by the names nixie answers with, null for one it can't read.
export function describeSignedOut(ended: readonly (string | null)[]): string {
  const names = ended.map((name) => (name === null ? 'a browser with no name' : `“${name}”`));

  return names.length === 0 ? 'It was signed out already.' : `Signed out ${formatList(names)}.`;
}

function formatNames(names: readonly string[]): string {
  return formatList(names.map((name) => `“${name}”`));
}
