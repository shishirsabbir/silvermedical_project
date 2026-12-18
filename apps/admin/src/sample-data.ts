import { catalogue } from '../../storefront/features/catalogue/catalogue';

export const statuses = ['Ready', 'In review', 'On hold'] as const;
export type ReviewStatus = typeof statuses[number];

// Staff review labels belong to this design preview. All catalogue rows are samples.
const sampleReviews: Record<string, ReviewStatus> = {
  stethoscope: 'Ready', gloves: 'In review', otoscope: 'On hold',
  monitor: 'In review', gauze: 'Ready', instruments: 'In review',
};
const photos = import.meta.glob<string>('../../storefront/public/images/catalogue/*.webp', {
  eager: true, import: 'default', query: '?url',
});

export const records = catalogue.filter(item => item.slug in sampleReviews).map(item => ({
  sku: item.sku, name: item.name, department: item.category, pack: item.pack, stock: item.stock,
  status: sampleReviews[item.slug], image: photos['../../storefront/public' + item.image],
  filename: item.image.split('/').pop()!,
}));
export type SampleRecord = typeof records[number];
export const reviewQueue = records.filter(item => item.status === 'In review');

export function findRecords(query: string, status: string, source = records) {
  const term = query.trim().toLowerCase();
  return source.filter(item =>
    (!status || item.status === status) &&
    [item.sku, item.name, item.department].some(value => value.toLowerCase().includes(term)),
  );
}
