import type { InvalidInput } from '@heynixie/kernel';

export function toOutputIssue(issue: InvalidInput) {
  return { path: issue.path.map(String), message: issue.message };
}
