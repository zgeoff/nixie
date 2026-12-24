// What the cards for one task's rules share, so one of them closes the others. A feature closes cards by
// subjects of its own alone.
export function toOfferSubject(taskID: string) {
  return { type: 'rules.rule', id: taskID } as const;
}
