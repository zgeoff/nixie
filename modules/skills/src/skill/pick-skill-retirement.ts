export function pickSkillRetirement(
  currentID: string | undefined,
  expectedID: string,
  retired: boolean | undefined,
): 'retire' | 'restore' | 'refused' {
  if (currentID !== expectedID) {
    return 'refused';
  }

  return retired === false ? 'restore' : 'retire';
}
