import { fitImageSize, imageLimits, validateImageProject, type ImageProject } from '@silver-medical/contracts/media-project';
import { rasterHeader } from './image-raster';
import type { PreparedImage } from './image-upload';

export interface ImageSource {
  blob: Blob;
  bitmap: ImageBitmap;
}
export type ImageSources = Map<string, ImageSource>;
export type ImageFormat = 'image/webp' | 'image/png' | 'image/jpeg';

export async function decodeImage(blob: Blob, remainingPixels = imageLimits.sourcePixels): Promise<ImageSource> {
  if (!blob.size || blob.size > imageLimits.fileBytes) throw new Error('Choose an image of 12 MiB or less.');
  const { type, width, height } = rasterHeader(new Uint8Array(await blob.arrayBuffer()));
  if (!width || !height || width * height > imageLimits.sourcePixels || Math.max(width, height) > imageLimits.sourceEdge) {
    throw new Error('Choose an image up to 32 megapixels and 16,384 px per side.');
  }
  if (width * height > remainingPixels) throw new Error('The image layers exceed the combined 64 megapixel limit.');
  const image = blob.type === type ? blob : blob.slice(0, blob.size, type);
  try {
    const bitmap = await createImageBitmap(image, { imageOrientation: 'from-image' });
    return { blob: image, bitmap };
  } catch {
    throw new Error('This image could not be opened. Choose a complete JPEG, PNG or WebP file.');
  }
}

export function closeSources(sources: ImageSources) {
  for (const source of sources.values()) source.bitmap.close();
  sources.clear();
}

export async function loadSources(blobs: Map<string, Blob>, signal: AbortSignal) {
  const sources: ImageSources = new Map();
  let remainingPixels = imageLimits.projectPixels;
  try {
    for (const [id, blob] of blobs) {
      signal.throwIfAborted();
      const source = await decodeImage(blob, remainingPixels);
      remainingPixels -= source.bitmap.width * source.bitmap.height;
      sources.set(id, source);
    }
    signal.throwIfAborted();
    return sources;
  } catch (error) {
    closeSources(sources);
    throw error;
  }
}

export function drawImageProject(canvas: HTMLCanvasElement, project: ImageProject, sources: ImageSources, edge: number,
  output: 'canvas' | 'jpeg' | 'product' = 'canvas') {
  const product = output === 'product';
  const size = product ? { width: imageLimits.masterEdge, height: imageLimits.masterEdge } : fitImageSize(project.width, project.height, edge);
  if (canvas.width !== size.width) canvas.width = size.width;
  if (canvas.height !== size.height) canvas.height = size.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser could not create the image canvas.');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, size.width, size.height);
  ctx.save();
  if (product) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size.width, size.height);
    const scale = size.width / Math.max(project.width, project.height);
    ctx.translate((size.width - project.width * scale) / 2, (size.height - project.height * scale) / 2);
    ctx.scale(scale, scale);
    // Keep layers outside an intentional crop out of the white padding.
    ctx.beginPath();
    ctx.rect(0, 0, project.width, project.height);
    ctx.clip();
  } else ctx.scale(size.width / project.width, size.height / project.height);
  ctx.imageSmoothingQuality = 'high';
  if (!product && (project.background || output === 'jpeg')) {
    ctx.fillStyle = project.background || '#ffffff';
    ctx.fillRect(0, 0, project.width, project.height);
  }
  for (const layer of project.layers) {
    if (layer.hidden) continue;
    const { width, height } = layer;
    ctx.save();
    ctx.translate(layer.x + width / 2, layer.y + height / 2);
    ctx.rotate(layer.rotation * Math.PI / 180);
    ctx.scale(layer.flipX ? -1 : 1, layer.flipY ? -1 : 1);
    ctx.translate(-width / 2, -height / 2);
    ctx.globalAlpha = layer.opacity / 100;
    if (layer.type === 'image') {
      const image = sources.get(layer.source);
      if (image) {
        if (layer.brightness !== 100 || layer.contrast !== 100 || layer.saturation !== 100) {
          ctx.filter = `brightness(${layer.brightness}%) contrast(${layer.contrast}%) saturate(${layer.saturation}%)`;
        }
        ctx.drawImage(image.bitmap, 0, 0, width, height);
      }
    } else if (layer.type === 'text') {
      ctx.fillStyle = layer.color;
      ctx.font = `600 ${layer.fontSize}px system-ui, sans-serif`;
      ctx.textBaseline = 'top';
      ctx.beginPath();
      ctx.rect(0, 0, width, height);
      ctx.clip();
      layer.text.split('\n').forEach((line, index) => ctx.fillText(line, 0, index * layer.fontSize * 1.2, width));
    } else {
      ctx.fillStyle = layer.color;
      if (layer.shape === 'rectangle') ctx.fillRect(0, 0, width, height);
      else {
        ctx.beginPath();
        ctx.ellipse(width / 2, height / 2, width / 2, height / 2, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }
  ctx.restore();
}

export async function renderImage(project: ImageProject, sources: ImageSources, format: ImageFormat, edge: number, product = false) {
  const canvas = document.createElement('canvas');
  try {
    drawImageProject(canvas, project, sources, edge, product ? 'product' : format === 'image/jpeg' ? 'jpeg' : 'canvas');
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(result => result?.type === format ? resolve(result) : reject(new Error('The image could not be exported.')), format, 0.9);
    });
    return blob;
  } finally {
    canvas.width = canvas.height = 1;
  }
}

export async function prepareEditedImage(project: ImageProject, sources: ImageSources, filename: string): Promise<PreparedImage> {
  const clean = validateImageProject(project);
  const blobs = new Map<string, Blob>();
  if (sources.has('original')) blobs.set('original', sources.get('original')!.blob);
  for (const layer of clean.layers) {
    if (layer.type !== 'image') continue;
    const source = sources.get(layer.source);
    if (!source) throw new Error('An editable layer is missing its image.');
    blobs.set(layer.source, source.blob);
  }
  if (!blobs.size) throw new Error('Keep an image layer in the project to save it as a product photo.');
  const image = await renderImage(clean, sources, 'image/webp', imageLimits.masterEdge, true);
  if (image.size > imageLimits.fileBytes || [...blobs.values()].reduce((sum, blob) => sum + blob.size, image.size) > imageLimits.uploadBytes) {
    throw new Error('The image and its editable source files must fit within 36 MiB.');
  }
  return { key: crypto.randomUUID(), file: new File([image], filename, { type: image.type }), project: clean, sources: blobs };
}

export const webpFilename = (name: string, suffix = '') => name.replace(/\.[^.]+$/, '').slice(0, 155 - suffix.length) + suffix + '.webp';
