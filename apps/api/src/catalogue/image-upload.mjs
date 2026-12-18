import sharp from 'sharp';
import {
  createImageProject, displayWidths, fitImageSize, imageLimits, sourceId, validateImageProject,
} from '../../../../packages/contracts/media-project.mjs';
import { fail } from './products.mjs';

const mimeTypes = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const sharpOptions = { limitInputPixels: imageLimits.sourcePixels, failOn: 'warning' };

function animatedPng(data) {
  for (let pos = 8; pos + 12 <= data.length;) {
    const type = data.toString('ascii', pos + 4, pos + 8);
    if (type === 'acTL') return true;
    if (type === 'IDAT' || type === 'IEND') return false;
    pos += data.readUInt32BE(pos) + 12;
  }
  return false;
}

async function inspectRaster(data) {
  try {
    const meta = await sharp(data, sharpOptions).metadata();
    if (!Object.hasOwn(mimeTypes, meta.format) || !meta.width || !meta.height ||
      Math.max(meta.width, meta.height) > imageLimits.sourceEdge || (meta.pages ?? 1) > 1 ||
      (meta.format === 'png' && animatedPng(data))) fail(400, 'Use a still JPEG, PNG or WebP within the image size limits.');
    const turned = meta.orientation >= 5 && meta.orientation <= 8;
    return {
      width: turned ? meta.height : meta.width, height: turned ? meta.width : meta.height,
      type: mimeTypes[meta.format],
      cleanWebp: meta.format === 'webp' && !meta.hasAlpha && !meta.exif && !meta.xmp && !meta.iptc && !meta.icc && !meta.orientation,
    };
  } catch (error) {
    if (error.statusCode) throw error;
    fail(400, 'Unable to decode the image within the size limit.');
  }
}

export async function readImageUpload(request) {
  let metadata;
  let data;
  let total = 0;
  const sources = new Map();
  for await (const part of request.parts({
    limits: { fieldSize: 96 * 1024, fieldNameSize: 80, fields: 1,
      fileSize: imageLimits.fileBytes, files: imageLimits.sources + 1, parts: imageLimits.sources + 2 },
  })) {
    if (part.type === 'field') {
      if (part.fieldname !== 'metadata' || part.valueTruncated || part.fieldnameTruncated)
        fail(400, 'Invalid image upload details.');
      try { metadata = typeof part.value === 'string' ? JSON.parse(part.value) : part.value; }
      catch { fail(400, 'Invalid image upload details.'); }
      continue;
    }
    const chunks = [];
    let bytes = 0;
    for await (const chunk of part.file) {
      total += chunk.length;
      bytes += chunk.length;
      if (total > imageLimits.uploadBytes) fail(413, 'The image and its editable sources exceed 36 MiB.');
      chunks.push(chunk);
    }
    if (part.file.truncated) fail(413, 'Each image file must be 12 MiB or less.');
    if (!bytes) fail(400, 'Choose a non-empty image file.');
    const buffer = Buffer.concat(chunks, bytes);
    if (part.fieldname === 'image' && !data) data = buffer;
    else if (part.fieldname.startsWith('source-')) {
      const id = part.fieldname.slice('source-'.length);
      if (!sourceId(id) || sources.has(id)) fail(400, 'Invalid image source.');
      sources.set(id, buffer);
    } else fail(400, 'Send one image with its editable sources.');
  }
  if (!metadata || !data) fail(400, 'Choose an image and its product destination.');
  if (sources.size && !metadata.project) fail(400, 'Send an image project with its editable sources.');
  let project;
  if (metadata.project !== undefined) {
    try { project = validateImageProject(metadata.project); }
    catch (error) { fail(400, error.message); }
    if (!sources.size || sources.size > imageLimits.sources ||
      project.layers.some(layer => layer.type === 'image' && !sources.has(layer.source)))
      fail(400, 'The editable project is missing an image source.');
  }
  return { sku: metadata.sku, filename: metadata.filename, version: metadata.version, kind: 'image', data, sources, project };
}

export async function prepareImage(data, filename, project, sources = new Map()) {
  const input = await inspectRaster(data);
  const edited = Boolean(project);
  if (!edited) {
    sources = new Map([['original', data]]);
    project = createImageProject(input.width, input.height, 'original', filename);
  } else {
    // Older staff clients export the working canvas at up to 2048 px.
    const legacy = fitImageSize(project.width, project.height, 2048);
    const square = input.width === imageLimits.masterEdge && input.height === imageLimits.masterEdge;
    if (!square && (input.width !== legacy.width || input.height !== legacy.height))
      fail(400, 'Export the image at the project’s optimised dimensions.');
  }
  project = { ...project, background: '#ffffff' };
  const master = input.cleanWebp && input.width === imageLimits.masterEdge &&
    input.height === imageLimits.masterEdge && data.length <= 2 * 1024 * 1024
    ? { data, info: input }
    : await encodeWebp(sharp(data, sharpOptions).autoOrient().flatten({ background: '#ffffff' }).resize({
      width: imageLimits.masterEdge, height: imageLimits.masterEdge, fit: 'contain', position: 'centre', background: '#ffffff',
    }), 88);
  if (master.data === data) await decodePixels(data);
  const sourceTypes = Object.create(null);
  let totalPixels = 0;
  for (const [id, bytes] of sources) {
    const source = edited ? await inspectRaster(bytes) : input;
    totalPixels += source.width * source.height;
    if (totalPixels > imageLimits.projectPixels) fail(400, 'The images in this project exceed the combined pixel limit.');
    if (edited && bytes !== data) await decodePixels(bytes);
    sourceTypes[id] = source.type;
  }
  const variants = [];
  for (const width of displayWidths) {
    if (width >= master.info.width) break;
    const result = await encodeWebp(sharp(master.data, sharpOptions).resize({ width }), 80);
    variants.push({ width, height: result.info.height, body: result.data });
  }
  const formats = variants.map(({ width, height, body }) => ({ size: width, width, height, bytes: body.length }));
  formats.push({ size: 'master', width: master.info.width, height: master.info.height, bytes: master.data.length });
  return { body: master.data, mime: 'image/webp', variants, formats, project, sources, sourceTypes };
}

async function decodePixels(data) {
  try { await sharp(data, sharpOptions).stats(); }
  catch { fail(400, 'Unable to decode the image pixels.'); }
}

async function encodeWebp(image, quality) {
  try { return await image.webp({ quality }).toBuffer({ resolveWithObject: true }); }
  catch { fail(400, 'Unable to optimise the image within the size limits.'); }
}
