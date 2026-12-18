import type { DescriptionNode } from './catalogue-authoring.mjs';
import type { MediaImageSize } from './media-project.mjs';

export interface DeliveryAddress {
  name: string;
  address: string;
  postcode: string;
  territory: string;
}

export interface Customer {
  id: string;
  email: string;
  name: string;
  verified: boolean;
  professionalStatus: string;
  entitlements: string[];
  addresses: DeliveryAddress[];
}

export interface ProductRow {
  sku: string;
  slug: string;
  name: string;
  department: string;
  pack: string;
  pricePence: number;
  currency?: string;
  taxBps: number;
  stock: number;
  description: string;
  descriptionContent?: DescriptionNode;
  variant: string;
  family: string;
  manufacturerRef: string;
  image: string;
  sizes?: MediaImageSize[];
  professional: boolean;
  requiredEntitlement: string;
  sample: boolean;
  territories: string[];
  providers: string[];
  deliveryServices?: ('standard' | 'express')[];
  documents?: { id: string; filename: string; url: string }[];
  images?: { id: string; url: string; thumbUrl: string; primary: boolean; width?: number; height?: number; sizes?: MediaImageSize[] }[];
  buying?: { minimumPacks: number; orderMultiple: number };
  productData?: {
    brand?: string;
    mpn?: string;
    gtin?: string;
    summary?: string;
    photoCredit?: { label: string; sourceUrl: string; license: string; licenseUrl: string };
    pack?: { level: string; quantity: number; unit: string };
    specifications: { label: string; value: unknown }[];
    compatibility: { relation: string; model: string; conditions?: string }[];
  };
}

export interface StaffProduct extends ProductRow {
  deliveryProfileId?: string;
  containedPackLevel?: string;
  fulfilmentMethod?: 'own_stock' | 'dropshipping';
  supplierSku?: string;
  supplierUrl?: string;
  taxonomyId?: string;
  status: string;
  evidenceRef: string;
  feedApproved: boolean;
  regime: string;
  version: number;
  catalogue?: CatalogueManifest;
  publicationIssues?: string[];
  receiving?: { expiryTracking: boolean; tracking: string; lanes: { id: string; supplierCode: string }[] };
}

export interface CatalogueAttributeDefinition {
  key: string;
  label: string;
  valueType: 'text' | 'enum' | 'boolean' | 'integer' | 'decimal' | 'measurement' | 'range';
  unit?: string;
  allowedValues?: string[];
  role: 'variant_axis' | 'specification';
  filterable: boolean;
  comparable: boolean;
  requiredForPublish: boolean;
}

export interface CatalogueManifest {
  schemaVersion: '1.0.0';
  sources?: { id: string; kind: string; checkedOn: string; title: string; locator: string; access: string }[];
  parties?: { id: string; name: string; roles: string[] }[];
  families?: { id: string; brandName: string; modelName: string; manufacturerId: string; primaryCategoryId: string }[];
  categories?: { id: string; label: string; templateId: string }[];
  templates?: { id: string; revision: number; attributes: CatalogueAttributeDefinition[] }[];
  skus: {
    sku: string;
    revision: number;
    familyId: string;
    templateRevision: number;
    status: string;
    identifiers: { type: string; value: string; issuerId?: string; sourceIds: string[]; verification: string }[];
    attributes: { key: string; value: unknown; sourceIds: string[] }[];
    pack: {
      level: string;
      configuration: string;
      quantity?: number;
      unit?: string;
      child?: { sku: string; quantity: number };
      assembly?: string;
      components?: { sku: string; quantity: number }[];
      compositionEvidenceIds?: string[];
    };
    inventoryPolicy: {
      method: string;
      stockItemId?: string;
      unitsPerSellablePack?: number;
      tracking: string;
      expiryTracking: boolean;
      minimumShelfLifeDaysOnDelivery?: number;
      deliveryProfileId: string;
    };
    shippingPackage?: { lengthMm: number; widthMm: number; heightMm: number; weightG: number };
    sourceIds?: string[];
  }[];
  supplyLanes?: { id: string; status: string; [key: string]: unknown }[];
  [section: string]: unknown;
}

export interface QuoteLine {
  sku: string;
  productRevision?: number;
  name: string;
  quantity: number;
  unitPence: number;
  pack: string;
  linePence: number;
  taxPence: number;
  taxBps: number;
}

export interface Quote {
  currency?: string;
  returnsPolicy?: { instructions: string; days: number | null };
  subtotalPence: number;
  shippingPence: number;
  totalPence: number;
  taxPence: number;
  lines: QuoteLine[];
}

export interface OpenMarket {
  territory: string;
  name: string;
  currency: string;
}

export interface CheckoutQuote extends Quote {
  expiresAt: string;
  token: string;
}

export interface Shipment {
  id: string;
  carrier: string;
  tracking: string;
  created_at: string;
  lines: { sku: string; quantity: number }[];
}

export interface Order extends Quote, DeliveryAddress {
  id: string;
  reference: string;
  email: string;
  createdAt: string;
  expiresAt: string;
  status: string;
  provider: string;
  delivery: string;
  refundedPence: number;
  tracking: string;
  carrier: string;
  returnReason: string;
  shipments?: Shipment[];
}

export interface StaffOrder extends Order {
  allocations: {
    sku: string;
    lotId: string;
    lot: string;
    serial: string;
    location: string;
    allocated: number;
    shipped: number;
    returned: number;
  }[];
}
