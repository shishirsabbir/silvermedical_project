export const imageLimits: Readonly<{
  fileBytes: number; uploadBytes: number; sourcePixels: number; projectPixels: number; sourceEdge: number;
  canvasEdge: number; canvasPixels: number; masterEdge: number; sources: number; layers: number;
}>;
export const imageFormats: readonly string[];
export const displayWidths: readonly number[];
export function productImageFilename(slug: string, sku: string | undefined, sequence: number): string;

export interface ImageDimensions {
  width: number;
  height: number;
}
export interface MediaImageSize extends ImageDimensions {
  url: string;
  bytes: number;
}
export interface ImageLayerGeometry extends ImageDimensions {
  id: string;
  name: string;
  x: number;
  y: number;
  rotation: number;
  opacity: number;
  flipX: boolean;
  flipY: boolean;
  hidden: boolean;
}
export type ImageLayer = ImageLayerGeometry & (
  | { type: 'image'; source: string; brightness: number; contrast: number; saturation: number }
  | { type: 'text'; text: string; color: string; fontSize: number }
  | { type: 'shape'; shape: 'rectangle' | 'ellipse'; color: string }
);
export interface ImageProject extends ImageDimensions {
  version: 1;
  background: string;
  layers: ImageLayer[];
}
export interface ImageProjectSource {
  id: string;
  url: string;
}
export interface StoredImageProject {
  project: ImageProject | null;
  sources: ImageProjectSource[];
}
export function sourceId(value: unknown): value is string;
export function fitImageSize(width: number, height: number, edge?: number): ImageDimensions;
export function createImageProject(width: number, height: number, source: string, name: string): ImageProject;
export function validateImageProject(project: unknown): ImageProject;
export function mediaSrcSet(sizes?: readonly MediaImageSize[]): string | undefined;
