export interface ProposalLine {
  // what the entry would cover, such as shop.example and every subdomain
  readonly words: string;
  readonly level: 'known' | 'blocked';
  readonly name: string | null;
  readonly why: string;

  // whether the place is blocked now
  readonly isLift: boolean;
}

export interface DrawnProposal {
  readonly sentence: string;

  // one for each place, in the order of the input, so a client can match the two
  readonly lines: readonly string[];

  // the places that a yes would let nixie reach again
  readonly lifted: readonly string[];
}

// The words of a proposal's card. Each line opens with what nixie read, before the words that the
// assistant wrote.
export function renderProposal(places: readonly ProposalLine[]): DrawnProposal {
  const known = places.filter((place) => place.level === 'known').length;

  return {
    sentence: renderSentence(known, places.length - known),
    lines: places.map((place) => {
      const verb = place.level === 'known' ? 'Know' : 'Block';
      const name = place.name === null ? '' : ` (${place.name})`;

      return `${verb} ${place.words}${name}: ${place.why}`;
    }),
    lifted: places.filter((place) => place.isLift).map((place) => place.words),
  };
}

function renderSentence(known: number, blocked: number): string {
  if (blocked === 0) {
    return `Mark ${renderCount(known)} known`;
  }

  return known === 0
    ? `Block ${renderCount(blocked)}`
    : `Mark ${renderCount(known)} known and block ${String(blocked)}`;
}

function renderCount(count: number): string {
  return count === 1 ? 'a place' : `${String(count)} places`;
}
