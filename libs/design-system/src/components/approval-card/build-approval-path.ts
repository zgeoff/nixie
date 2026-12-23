// The outline of the phone's approval card, with a notch 122 by 56 cut from the bottom right corner.
export function buildApprovalPath(width: number, height: number): string {
  return `M22 0h${width - 44}a22 22 0 0 1 22 22v${height - 100}a22 22 0 0 1-22 22h-82a18 18 0 0 0-18 18v16a22 22 0 0 1-22 22h-${width - 166}a22 22 0 0 1-22-22v-${height - 44}a22 22 0 0 1 22-22z`;
}
