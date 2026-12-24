export interface HealFacts {
  // Whether nixie reads every change of the settings, and every charge.
  readonly hasSettings: boolean;
  readonly hasCharges: boolean;

  // What the user's last allowance let nixie go on without.
  readonly isSetAgain: boolean;
  readonly lostThrough: string | null;
}

export interface HealedMarks {
  readonly isSetAgain?: false;
  readonly lostThrough?: null;
}

// The marks to take off, because nixie reads again what they went on without. One that stayed would
// hide the next loss.
export function collectHealed(facts: HealFacts): HealedMarks {
  return {
    ...(facts.hasSettings && facts.isSetAgain ? { isSetAgain: false } : {}),
    ...(facts.hasCharges && facts.lostThrough !== null ? { lostThrough: null } : {}),
  };
}
