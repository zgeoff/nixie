export const programs = {
  describeNotebook: 'return await api.describe("notebook")',
  describeReminders: 'return await api.describe("reminders")',
  remindAboutOrchard: [
    'const notes = await api.notebook.search({ tag: "orchard" })',
    'if (notes.length === 0) return []',
    'return await api.reminders.set({ text: notes[0].title, at: "2030-04-08T09:00:00Z" })',
  ].join('\n'),
  saveThenRemind: [
    'const note = await api.notebook.save({ title: "Inspect seedlings" })',
    'await api.reminders.set({ text: note.title, at: "2030-04-08T09:00:00Z" })',
    'return await api.notebook.save({ title: "Reminder scheduled" })',
  ].join('\n'),
} as const;
