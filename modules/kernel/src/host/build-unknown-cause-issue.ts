export function buildUnknownCauseIssue(type: string): string {
  return `the cause type ${type} is not declared: the kernel, a feature or a service's owner declares each cause type`;
}
