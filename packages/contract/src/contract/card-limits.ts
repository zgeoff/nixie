// The most a card shows. The API cuts a longer text to fit, and drops fields past the count.
export const cardLimits = {
  sentence: 300,
  label: 60,
  value: 500,
  approveLabel: 40,
  fields: 12,
} as const;
