export interface DescriptionNode {
  type: string;
  content?: DescriptionNode[];
  text?: string;
  attrs?: { start?: number; level?: number };
  marks?: { type: string; attrs?: { href: string } }[];
}

export function productSlug(name: string): string;
export function webUrl(value: unknown): string | null;
export const containedPackLevels: Record<string, readonly string[] | undefined>;
export function productDescription(value: unknown): { content: DescriptionNode | null; text: string };
