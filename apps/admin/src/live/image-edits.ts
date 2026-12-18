import { imageLimits, type ImageDimensions, type ImageLayer, type ImageProject } from '@silver-medical/contracts/media-project';

export interface Frame extends ImageDimensions { x: number; y: number }
export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
export const fullFrame = ({ width, height }: ImageDimensions): Frame => ({ x: 0, y: 0, width, height });

export const catalogueCanvas = { name: 'Catalogue square', width: imageLimits.masterEdge, height: imageLimits.masterEdge };

// Fit the entire composition uniformly, including rotated layers and text.
export function fitProjectToCanvas(project: ImageProject, size: ImageDimensions): ImageProject {
  if (project.width === size.width && project.height === size.height) return project;
  const scale = Math.min(size.width / project.width, size.height / project.height);
  const left = (size.width - project.width * scale) / 2;
  const top = (size.height - project.height * scale) / 2;
  return { ...project, width: size.width, height: size.height,
    layers: project.layers.map(layer => ({ ...layer, x: left + layer.x * scale, y: top + layer.y * scale,
      width: Math.max(1, layer.width * scale), height: Math.max(1, layer.height * scale),
      ...(layer.type === 'text' ? { fontSize: clamp(Math.round(layer.fontSize * scale), 6, 2048) } : {}),
    })) };
}

export const aspectRatios = [
  { label: '1:1 Square', value: 1 },
  { label: '4:5 Portrait', value: 4 / 5 },
  { label: '4:3 Landscape', value: 4 / 3 },
  { label: '16:9 Wide', value: 16 / 9 },
];

export function aspectFrame({ width, height }: ImageDimensions, ratio: number): Frame {
  const w = clamp(Math.round(height * ratio), 1, width);
  const h = clamp(Math.round(width / ratio), 1, height);
  return { x: Math.floor((width - w) / 2), y: Math.floor((height - h) / 2), width: w, height: h };
}

export function cropProject(project: ImageProject, crop: Frame): ImageProject {
  return { ...project, width: crop.width, height: crop.height,
    layers: project.layers.map(layer => ({ ...layer, x: layer.x - crop.x, y: layer.y - crop.y })) };
}

export function rotateProject(project: ImageProject): ImageProject {
  return { ...project, width: project.height, height: project.width,
    layers: project.layers.map(layer => ({ ...layer,
      x: project.height - layer.y - layer.height / 2 - layer.width / 2,
      y: layer.x + layer.width / 2 - layer.height / 2,
      rotation: (layer.rotation + 90) % 360,
    })) };
}

export function resizeProject(project: ImageProject, { width, height }: ImageDimensions): ImageProject {
  const sx = width / project.width, sy = height / project.height;
  return { ...project, width, height,
    layers: project.layers.map(layer => ({ ...layer, x: layer.x * sx, y: layer.y * sy,
      width: Math.max(1, layer.width * sx), height: Math.max(1, layer.height * sy),
      ...(layer.type === 'text' ? { fontSize: clamp(Math.round(layer.fontSize * sy), 6, 2048) } : {}),
    })) };
}

function bounds(layer: ImageLayer) {
  const angle = layer.rotation * Math.PI / 180;
  const width = Math.abs(layer.width * Math.cos(angle)) + Math.abs(layer.height * Math.sin(angle));
  const height = Math.abs(layer.width * Math.sin(angle)) + Math.abs(layer.height * Math.cos(angle));
  return { width, height, x: layer.x + (layer.width - width) / 2, y: layer.y + (layer.height - height) / 2 };
}

export function alignLayer(project: ImageProject, layer: ImageLayer, tolerance: number) {
  const anchors = [fullFrame(project), ...project.layers.filter(other => other.id !== layer.id && !other.hidden).map(bounds)];
  const moved = bounds(layer);
  function match(axis: 'x' | 'y', dimension: 'width' | 'height') {
    let nearest = tolerance;
    let delta = 0;
    let line: number | undefined;
    for (const anchor of anchors) {
      for (const target of [anchor[axis], anchor[axis] + anchor[dimension] / 2, anchor[axis] + anchor[dimension]]) {
        for (const point of [moved[axis], moved[axis] + moved[dimension] / 2, moved[axis] + moved[dimension]]) {
          if (Math.abs(target - point) < nearest) {
            nearest = Math.abs(target - point);
            delta = target - point;
            line = target;
          }
        }
      }
    }
    return { delta, line };
  }
  const horizontal = match('x', 'width'), vertical = match('y', 'height');
  return { layer: { ...layer, x: layer.x + horizontal.delta, y: layer.y + vertical.delta }, x: horizontal.line, y: vertical.line };
}
