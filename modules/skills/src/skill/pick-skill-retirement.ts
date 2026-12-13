interface RetirementFacts {
  readonly writeID: string;
  readonly hasSource: boolean;
  readonly isActive: boolean;
  readonly isNameFree: boolean;
  readonly isRetired: boolean;
  readonly isOwnerEdited: boolean;
  readonly isAssistantRetired: boolean;
}

export function pickSkillRetirement(
  facts: RetirementFacts,
  expectedID: string | undefined,
  retired: boolean | undefined,
): 'retire' | 'restore' | 'refused' {
  if (
    facts.hasSource ||
    facts.isOwnerEdited ||
    (expectedID !== undefined && facts.writeID !== expectedID)
  ) {
    return 'refused';
  }

  if (retired === false) {
    return facts.isRetired && facts.isNameFree && facts.isAssistantRetired ? 'restore' : 'refused';
  }

  return facts.isActive ? 'retire' : 'refused';
}
