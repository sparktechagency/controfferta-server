import { registerApiRoute } from '../../../helpers/openapi-helper';
import { MediaUploadValidations } from './mediaUpload.validation';

export function registerMediaUploadDocs() {
  registerApiRoute({
    method: 'post',
    path: '/media-uploads/upload',
    tags: ['Media Upload'],
    summary: 'Upload image, media, or document files',
    body: MediaUploadValidations.uploadMedia.shape.body,
    contentType: 'multipart/form-data',
    isAuth: true,
  });
}
