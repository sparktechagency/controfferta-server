import { z } from '../../../api-docs/zod';

const files = () =>
  z
    .array(z.string())
    .openapi({
      type: 'array',
      items: { type: 'string', format: 'binary' },
    })
    .optional();

const uploadMedia = z.object({
  body: z.object({
    image: files(),
    media: files(),
    doc: files(),
  }).strict(),
});

export const MediaUploadValidations = {
  uploadMedia,
};
