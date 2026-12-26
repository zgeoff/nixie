// What became of an answer that nixie held, once nixie holds it no more.
export function formatReleased(choice: string): string {
  return choice === 'approve'
    ? 'Approved. nixie no longer holds this.'
    : 'nixie no longer holds your answer.';
}
