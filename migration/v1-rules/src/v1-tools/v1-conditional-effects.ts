// The effects a v1 tool added only to some calls, at its prepare step, by the tool's v1 name. v2
// can't tell those calls apart, so a hold on such an effect holds every call of the tool.
export const V1_CONDITIONAL_EFFECTS: ReadonlyMap<string, readonly string[]> = new Map([
  // a draw that sends a photo of the user's
  ['image.draw', ['send']],

  // a define that hands the task the self-note tools
  ['task.define', ['policy_widen']],

  // a page whose data sources nixie then read
  ['device.layout_restore', ['fetch']],
  ['device.region', ['fetch']],
  ['widget.publish', ['fetch']],

  // a preview that kept its picture
  ['device.preview', ['write']],
]);
