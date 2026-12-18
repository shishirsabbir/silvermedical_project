export const taxonomyLevels: readonly ['Department', 'Category', 'Subcategory', 'Type'];
export const taxonomyIcons: {
  department: string; category: string; subcategory: string; type: string;
  stethoscope: string; syringe: string; gloves: string; bandage: string;
  equipment: string; dental: string; laboratory: string; infection: string;
  veterinary: string; medication: string; firstAid: string; stock: string;
  accessibility: string; heart: string; thermometer: string; kit: string;
};
export type TaxonomyIconName = keyof typeof taxonomyIcons;
export const catalogueDepartments: readonly {
  id: string; name: string; icon: TaxonomyIconName;
}[];
export const defaultTaxonomyIcons: readonly ['department', 'category', 'subcategory', 'type'];
export interface TaxonomyNode {
  id: string;
  parentId: string | null;
  department: string;
  depth: 0 | 1 | 2 | 3;
  slug: string;
  name: string;
  icon: TaxonomyIconName;
  version: number;
}
