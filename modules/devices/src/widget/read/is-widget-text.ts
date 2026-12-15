export function isWidgetText(mediaType: string): boolean {
  return (
    mediaType.startsWith('text/') ||
    ['application/javascript', 'application/json', 'image/svg+xml'].includes(mediaType)
  );
}
