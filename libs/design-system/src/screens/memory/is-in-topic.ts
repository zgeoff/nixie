export function isInTopic(path: string, topic: string): boolean {
  return path === topic || path.startsWith(`${topic}/`);
}
