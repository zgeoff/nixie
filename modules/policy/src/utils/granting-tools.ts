// An allow rule that lists one of these tools by its exact name lets the tool do more than a match
// on its effect does, so a list that narrows the match can still widen what the rule grants.
export const grantingTools: ReadonlySet<string> = new Set(['skill.write']);
