// The places of one proposal: one to know and one to block.
export function buildProposal() {
  return {
    places: [
      { place: 'shop.example', level: 'known' as const, why: 'You order here.' },
      { place: 'ads.example', level: 'blocked' as const, why: 'It follows you around.' },
    ],
  };
}
