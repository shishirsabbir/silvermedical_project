export const imageLimits = Object.freeze({
  fileBytes: 12 * 1024 * 1024,
  uploadBytes: 36 * 1024 * 1024,
  sourcePixels: 32_000_000,
  projectPixels: 64_000_000,
  sourceEdge: 16384,
  canvasEdge: 8192,
  canvasPixels: 32_000_000,
  masterEdge: 1000,
  sources: 6,
  layers: 20,
});

export const imageFormats = ['image/jpeg', 'image/png', 'image/webp'];
export const displayWidths = [245, 500, 750, 1000];

export function productImageFilename(slug, sku, sequence) {
  const code = sku ? '-' + sku.replace(/[^a-zA-Z0-9._-]/g, '-') : '';
  const suffix = code + '-' + String(sequence).padStart(2, '0') + '.webp';
  const stem = slug.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 160 - suffix.length).replace(/-+$/g, '');
  return (stem || 'product') + suffix;
}

export function sourceId(value) {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,47}$/.test(value);
}

export function fitImageSize(width, height, edge = imageLimits.canvasEdge) {
  const scale = Math.min(1, edge / Math.max(width, height), Math.sqrt(imageLimits.canvasPixels / (width * height)));
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}

export function createImageProject(width, height, source, name) {
  const frame = fitImageSize(width, height);
  return {
    version: 1, ...frame, background: '',
    layers: [{
      id: 'original', type: 'image', source, name: name.slice(0, 160),
      x: 0, y: 0, ...frame, rotation: 0, flipX: false, flipY: false,
      opacity: 100, brightness: 100, contrast: 100, saturation: 100, hidden: false,
    }],
  };
}

export function validateImageProject(project) {
  const invalid = () => { throw new Error('The image project contains invalid layers or settings.'); };
  const number = (value, low, high) => {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < low || value > high) invalid();
    return value;
  };
  const text = (value, max) => {
    if (typeof value !== 'string' || value.length > max) invalid();
    return value;
  };
  const bool = value => {
    if (typeof value !== 'boolean') invalid();
    return value;
  };
  const colour = value => {
    if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) invalid();
    return value;
  };
  if (project?.version !== 1 || !Array.isArray(project.layers) || project.layers.length < 1 || project.layers.length > imageLimits.layers)
    invalid();
  const width = number(project.width, 1, imageLimits.canvasEdge);
  const height = number(project.height, 1, imageLimits.canvasEdge);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width * height > imageLimits.canvasPixels)
    throw new Error('Enter a canvas size within the image editor limits.');
  const ids = new Set();
  const sources = new Set();
  const layers = project.layers.map(layer => {
    if (!sourceId(layer?.id) || ids.has(layer.id)) invalid();
    ids.add(layer.id);
    const geometry = {
      id: layer.id, name: text(layer.name, 160),
      x: number(layer.x, -32768, 32768), y: number(layer.y, -32768, 32768),
      width: number(layer.width, 1, 32768), height: number(layer.height, 1, 32768),
      rotation: number(layer.rotation, -360, 360), opacity: number(layer.opacity, 0, 100),
      flipX: bool(layer.flipX), flipY: bool(layer.flipY), hidden: bool(layer.hidden),
    };
    if (layer.type === 'image') {
      if (!sourceId(layer.source)) invalid();
      sources.add(layer.source);
      return {
        ...geometry, type: 'image', source: layer.source,
        brightness: number(layer.brightness, 0, 200), contrast: number(layer.contrast, 0, 200),
        saturation: number(layer.saturation, 0, 200),
      };
    }
    if (layer.type === 'text') {
      return { ...geometry, type: 'text', text: text(layer.text, 2000), color: colour(layer.color), fontSize: number(layer.fontSize, 6, 2048) };
    }
    if (layer.type === 'shape' && ['rectangle', 'ellipse'].includes(layer.shape)) {
      return { ...geometry, type: 'shape', shape: layer.shape, color: colour(layer.color) };
    }
    return invalid();
  });
  if (sources.size > imageLimits.sources || layers.every(layer => layer.hidden)) invalid();
  return { version: 1, width, height, background: project.background === '' ? '' : colour(project.background), layers };
}

export function mediaSrcSet(sizes) {
  return sizes?.map(({ url, width }) => url + ' ' + width + 'w').join(', ') || undefined;
}
