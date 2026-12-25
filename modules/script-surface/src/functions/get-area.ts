// The area of a path that a script writes, such as garden for garden.openDoor.
export function getArea(path: string): string {
  return path.slice(0, path.indexOf('.'));
}
