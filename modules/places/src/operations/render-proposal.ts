export interface ProposalLine {
  // what the entry would cover, such as shop.example and every subdomain
  readonly words: string;

  // what to call it, and why it is marked, or null for neither
  readonly name: string | null;
  readonly why: string | null;
}

export interface DrawnProposal {
  readonly sentence: string;

  // one for each place, in the order of the input, so a client can match the two
  readonly lines: readonly string[];
}

// The words of the card that marks places known. Each line opens with what nixie read, before the words
// that the caller wrote.
export function renderProposal(places: readonly ProposalLine[]): DrawnProposal {
  const count = places.length === 1 ? 'a place' : `${String(places.length)} places`;

  return {
    sentence: `Mark ${count} known`,
    lines: places.map((place) => {
      const name = place.name === null ? '' : ` as ${place.name}`;
      const why = place.why === null ? '' : `: ${place.why}`;

      return `Know ${place.words}${name}${why}`;
    }),
  };
}
