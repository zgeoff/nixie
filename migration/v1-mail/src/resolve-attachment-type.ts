// The type of an attachment by the end of its name, because v1 kept no type beside it.
export function resolveAttachmentType(name: string): string {
  const [type = ''] = Bun.file(name).type.split(';');

  return type === '' ? 'application/octet-stream' : type;
}
