import type { ImageProject } from '@silver-medical/contracts/media-project';
import { api } from './api';
import type { StoredImage } from './editor-images';

export interface PreparedImage {
  key: string;
  file: File;
  project?: ImageProject;
  sources?: Map<string, Blob>;
}

export function uploadImage(sku: string, image: PreparedImage, version?: number) {
  const body = new FormData();
  body.append('metadata', JSON.stringify({ sku, filename: image.file.name, version, project: image.project }));
  body.append('image', image.file);
  for (const [id, source] of image.sources ?? []) body.append('source-' + id, source);
  return api<StoredImage & { productVersion: number; nextImageSequence?: number }>('/admin/media', {
    method: 'POST', headers: { 'Idempotency-Key': image.key }, body,
  });
}
