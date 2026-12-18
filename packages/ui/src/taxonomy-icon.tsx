import {
  LuAccessibility, LuActivity, LuBandage, LuBoxes, LuBriefcaseMedical, LuCross, LuFlaskConical,
  LuFolder, LuFolderTree, LuHand, LuHeartPulse, LuLayoutGrid, LuPawPrint, LuPill, LuShieldCheck,
  LuSmile, LuStethoscope, LuSyringe, LuTag, LuThermometer,
} from 'react-icons/lu';
import type { TaxonomyIconName } from '../../contracts/taxonomy.mjs';

const icons = {
  department: LuLayoutGrid, category: LuFolder, subcategory: LuFolderTree, type: LuTag,
  stethoscope: LuStethoscope, syringe: LuSyringe, gloves: LuHand, bandage: LuBandage,
  equipment: LuActivity, dental: LuSmile, laboratory: LuFlaskConical, infection: LuShieldCheck,
  veterinary: LuPawPrint, medication: LuPill, firstAid: LuCross, stock: LuBoxes,
  accessibility: LuAccessibility, heart: LuHeartPulse, thermometer: LuThermometer, kit: LuBriefcaseMedical,
} satisfies Record<TaxonomyIconName, typeof LuTag>;

export function TaxonomyIcon({ name, size = 20 }: { name: TaxonomyIconName; size?: number }) {
  const Icon = icons[name] ?? LuTag;
  return <Icon size={size} focusable="false" aria-hidden="true" />;
}
