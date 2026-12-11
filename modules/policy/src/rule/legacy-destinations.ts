// What an allow rule with no destinations meant for a send or a write before rules named their
// destinations: nixie's own places, the places you know, and the places of the task run.
export const legacyDestinations: readonly string[] = ['@known', '@self', '@task'];
