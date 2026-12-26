// Why a send that the policy denied never went, with no full stop at its end. The kernel gives no
// reason, so one text covers a rule and a stop alike.
export function formatHeldBack(ownerName: string): string {
  return `nixie held this call back before it went. A rule refused it, or ${ownerName} stopped the conversation`;
}
