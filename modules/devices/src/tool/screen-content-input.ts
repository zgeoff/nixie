import { screenMarkdownLimit } from '@heynixie/contract';
import { z } from 'zod';

// The JSON schema of one block of screen content, as a tool takes it.
export const screenContentInput = z
  .strictObject({
    kind: z
      .enum(['markdown', 'image'])
      .describe('markdown to show text, or image to show a stored image.'),
    text: z
      .string()
      .min(1)
      .max(screenMarkdownLimit)
      .exactOptional()
      .describe(
        'For markdown, the text, which renders like a reply with no raw HTML, such as ' +
          '"**Bins** go out tonight".',
      ),
    image: z
      .string()
      .min(1)
      .exactOptional()
      .describe('For an image, its ID from image.list or image.draw, such as k3v9q2m7xa.'),
    fit: z
      .enum(['whole', 'fill'])
      .exactOptional()
      .describe(
        'For an image, whole to show all of it on black, or fill to cover the screen and ' +
          'crop what spills over. Leave it out for whole.',
      ),
  })
  .describe('One block of content: markdown with text, or an image with image.')
  .refine(
    (block) => (block.kind === 'markdown' ? block.text !== undefined : block.image !== undefined),
    'markdown needs text, and image needs image',
  );
