// The credits that the reason doesn't name yet. A credit reads as the page shows it, such as: the rule
// “allow-reads”. The reason names the same rule with no quotes.
export function collectUnnamedCredits(
  reason: string,
  credits: readonly string[],
): readonly string[] {
  return credits.filter((credit) => !isNamed(reason, credit.replace(/“(?<name>.*)”/su, '$<name>')));
}

// A longer name that starts or ends with this one is another rule.
function isNamed(reason: string, name: string): boolean {
  return reason.split(name).some((before, index, parts) => {
    const after = parts[index + 1];

    // A dot ends a sentence, or joins two parts of a name.
    return (
      after !== undefined && !/[\p{L}\p{N}_-]$/u.test(before) && !/^\.?[\p{L}\p{N}_-]/u.test(after)
    );
  });
}
