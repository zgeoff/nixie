// Told beside the markers of a message whose pictures one request can't carry, because a model that
// reads only markers can believe it still sees them.
export function renderPicturesLeftOut(count: number): string {
  return `This message held ${String(count)} images, more than one request to this model carries, so nixie left them out. You cannot see them: a marker stands where each one was.`;
}
