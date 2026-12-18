import { useEffect, useState } from 'react';
import { Barcode, Boxes, ClipboardCheck, FileJson, Link2, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import { Checkbox, Button, Textarea } from 'tilework-ui';
import type { CatalogueAttributeDefinition, CatalogueManifest, StaffProduct } from '@silver-medical/contracts';
import { containedPackLevels } from '@silver-medical/contracts/catalogue-authoring';
import { formText, useResource } from './api';
import { Field, LoadState, SelectField } from './kit';
import { MarketCheckboxes } from './market-options';

const packLevels = ['each', 'pair', 'pack', 'box', 'case', 'kit', 'pallet', 'other'];
const format = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const label = (value: string) => value.replaceAll('_', ' ').replace(/^./, first => first.toUpperCase());
const first = (form: FormData, key: string) => formText(form,key);

function numeric(value: string) {
  return value === '' ? undefined : Number(value);
}

type SpecRow = { id: string; label: string; key: string; kind: CatalogueAttributeDefinition['valueType']; value: string; unit: string; filterable: boolean; comparable: boolean; required: boolean; role: CatalogueAttributeDefinition['role']; sourceIds: string[] };
type Component = { id: string; sku: string; quantity: number };
type FitRow = { id: string; model: string; kind: 'compatible_with' | 'requires_adapter'; conditions: string; ledgerIndex?: number };

export function catalogueFields(form: FormData, current?: StaffProduct): CatalogueManifest | undefined {
  const raw = first(form,'catalogue-json');
  if (form.has('catalogue-json-mode')) {
    if (!raw) throw new Error('Paste a catalogue JSON record or switch to the guided editor.');
    try {
      const parsed = JSON.parse(raw) as CatalogueManifest;
      if (!parsed || !Array.isArray(parsed.skus) || parsed.skus.length !== 1) throw new Error();
      return parsed;
    } catch {
      throw new Error('Enter a valid catalogue JSON record containing one SKU.');
    }
  }
  const previous = current?.catalogue;
  const sku = current?.sku ?? 'NEW-PRODUCT';
  const brand = first(form,'product-brand');
  const manufacturer = first(form,'product-manufacturer');
  const gtin = first(form,'product-gtin');
  const size = first(form,'product-count');
  const packKind = first(form,'product-pack-kind');
  const sourceUrl = first(form,'product-source');
  const specRows = JSON.parse(first(form,'catalogue-specs') || '[]') as SpecRow[];
  const components = JSON.parse(first(form,'catalogue-components') || '[]') as Component[];
  const fitRows = JSON.parse(first(form,'catalogue-fit') || '[]') as FitRow[];
  const hasMarketScope = ['scope-supplier', 'scope-code', 'scope-evidence', 'scope-photo-rights', 'scope-market']
    .some(key => first(form, key));
  if (!previous && ![brand, manufacturer, gtin, size, sourceUrl].some(Boolean) &&
    !specRows.length && !fitRows.length && !components.length && !hasMarketScope) return undefined;
  if (!brand || !manufacturer) throw new Error('Add the brand and manufacturer in Product identifiers.');
  const source = 'editor-source';
  const prefix = (current ? 'sku-' + format(sku) : 'draft-' + (format(first(form,'slug')) || 'product'))
    .slice(0,90).replace(/-$/,'');
  const currentItem = previous?.skus[0];
  const familyId = currentItem?.familyId ?? prefix;
  const previousFamily = previous?.families?.find(row=>row.id===familyId);
  const manufacturerId = previousFamily?.manufacturerId ?? prefix+'-maker';
  const categoryId = previousFamily?.primaryCategoryId ?? first(form,'department');
  const previousCategory = previous?.categories?.find(row=>row.id===categoryId);
  const templateId = previousCategory?.templateId ?? prefix;
  const revision = currentItem?.revision ?? 1;
  const templateRevision = currentItem?.templateRevision ?? 1;
  const ref = {sku,revision};
  const verified = form.has('product-verified');
  const sourceKind = first(form,'product-source-kind');
  if (verified && (!sourceUrl || sourceKind === 'supplier')) throw new Error('Use a manufacturer or packaging source before marking identifiers verified.');
  const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const lastSource = previous?.sources?.find(row=>row.id===source);
  const useSource = { id:source, kind:sourceUrl ? sourceKind : 'internal_review', checkedOn:today,
    title:sourceUrl ? 'Product data source' : 'Staff draft entry', locator:sourceUrl || 'urn:silvermedical:catalogue:draft:'+sku, access:'internal' };
  const sources = [...(previous?.sources?.filter(row=>row.id!==source) ?? []),
    lastSource?.locator===useSource.locator && lastSource?.kind===useSource.kind ? lastSource : useSource];
  const mpn = first(form,'manufacturerRef');
  const identifiers = (currentItem?.identifiers ?? []).filter(row=> !['gtin','mpn'].includes(row.type));
  if (mpn) identifiers.push({type:'mpn',value:mpn,issuerId:manufacturerId,verification:verified?'verified':'reported',sourceIds:[source]});
  if (gtin) identifiers.push({type:'gtin',value:gtin,verification:verified?'verified':'reported',sourceIds:[source]});
  const unit = format(first(form,'product-unit'));
  const level = first(form,'product-pack-level');
  const pack: CatalogueManifest['skus'][number]['pack'] = {level,configuration:packKind};
  if (packKind === 'assortment') {
    if (!components.length || components.some(part=>!part.sku.trim())) throw new Error('Add an existing SKU and quantity for every kit component.');
    pack.assembly = first(form,'product-assembly');
    pack.components = components.map(part=>({sku:part.sku.trim().toUpperCase(),quantity:part.quantity}));
    pack.compositionEvidenceIds = currentItem?.pack.compositionEvidenceIds ?? [source];
  } else {
    const childSku = first(form,'product-child').toUpperCase();
    if (childSku && packKind === 'homogeneous_pack') pack.child = {sku:childSku,quantity:Number(size)};
    else {
      if (!unit && !first(form,'contained-pack-level')) throw new Error('Enter the counting unit for the sellable pack.');
      pack.unit = unit || undefined;
      pack.quantity = packKind === 'single_item' ? 1 : Number(size);
    }
  }
  const attributes: CatalogueManifest['skus'][number]['attributes'] = [];
  const definitions: CatalogueAttributeDefinition[] = [];
  const previousTemplate = previous?.templates?.find(row=>row.id===templateId && row.revision===templateRevision);
  for (const row of specRows) {
    const key = row.key || format(row.label);
    if (!key || !row.label.trim()) throw new Error('Name each specification or remove the empty row.');
    if (row.kind === 'enum' || row.kind === 'range') {
      const definition = previousTemplate?.attributes.find(field=>field.key===key);
      if (definition) definitions.push(definition);
      const value = currentItem?.attributes.find(field=>field.key===key);
      if (value) attributes.push(value);
      continue;
    }
    const field: CatalogueAttributeDefinition = {key,label:row.label.trim(),valueType:row.kind,role:row.role,
      filterable:row.filterable,comparable:row.comparable,requiredForPublish:row.required};
    if (row.kind === 'measurement') {
      field.unit=format(row.unit);
      if (!field.unit) throw new Error('Enter a unit for '+row.label+'.');
    }
    definitions.push(field);
    if (row.value === '') continue;
    const value = row.kind === 'boolean' ? row.value === 'true' : row.kind === 'integer' ? Number(row.value)
      : row.kind === 'decimal' ? {decimal:row.value} : row.kind === 'measurement' ? {decimal:row.value,unit:field.unit} : row.value;
    attributes.push({key,value,sourceIds:row.sourceIds.length?row.sourceIds:[source]});
  }
  if (!definitions.length) {
    definitions.push({key:'description-note',label:'Specification note',valueType:'text',role:'specification',filterable:false,comparable:false,requiredForPublish:false});
  }
  const tracking = first(form,'product-tracking');
  const expiryTracking = form.has('product-expiry');
  const method = first(form,'product-stock-method');
  const inventoryPolicy: CatalogueManifest['skus'][number]['inventoryPolicy'] = {
    method, tracking, expiryTracking, deliveryProfileId:first(form,'product-delivery') || 'standard',
  };
  if (method === 'own_stock' || method === 'shared_stock') {
    inventoryPolicy.stockItemId=currentItem?.inventoryPolicy.stockItemId ?? prefix;
    inventoryPolicy.unitsPerSellablePack=currentItem?.inventoryPolicy.unitsPerSellablePack ?? 1;
  }
  const shelf = numeric(first(form,'product-shelf'));
  if (expiryTracking && shelf !== undefined) inventoryPolicy.minimumShelfLifeDaysOnDelivery=shelf;
  const weightG = numeric(first(form,'pack-weight'));
  const lengthMm = numeric(first(form,'pack-length'));
  const widthMm = numeric(first(form,'pack-width'));
  const heightMm = numeric(first(form,'pack-height'));
  let shippingPackage = currentItem?.shippingPackage;
  if ([weightG,lengthMm,widthMm,heightMm].some(value=>value!==undefined)) {
    if (!weightG || !lengthMm || !widthMm || !heightMm) throw new Error('Enter all four shipping measurements, or clear them.');
    shippingPackage={weightG,lengthMm,widthMm,heightMm};
  } else if (currentItem?.shippingPackage) shippingPackage=undefined;
  const persisted = Array.isArray(previous?.relationships) ? previous.relationships : [];
  const relationships = persisted.filter(row=>!row.target?.modelRef || !['compatible_with','requires_adapter'].includes(row.relation));
  for (const row of fitRows) {
    if (!row.model.trim()) throw new Error('Enter a device model or remove the empty compatibility row.');
    const original = row.ledgerIndex === undefined ? undefined : persisted[row.ledgerIndex];
    const conditions = row.conditions.trim() || undefined;
    if (original && original.relation===row.kind && original.target.modelRef===row.model.trim() && original.conditions===conditions) {
      relationships.push(original);
    } else relationships.push({from:ref,relation:row.kind,target:{manufacturerId,modelRef:row.model.trim()},conditions,status:'pending',sourceIds:[source]});
  }
  const supplierName = first(form,'scope-supplier');
  const supplierCode = first(form,'scope-code');
  const evidence = first(form,'scope-evidence');
  const markets = form.getAll('scope-market').map(String);
  const photoRights = first(form,'scope-photo-rights');
  const expiry = first(form,'scope-expiry');
  const regime = first(form,'regime');
  const scoped = supplierName || supplierCode || evidence || markets.length || photoRights;
  const supplierId = 'editor-supplier';
  const evidenceId = 'editor-evidence';
  const rightsId = 'editor-photo-rights';
  const laneId = 'editor-lane';
  const parties = [...(previous?.parties?.filter(row=>row.id!==manufacturerId && row.id!==supplierId) ?? []),
    {id:manufacturerId,name:manufacturer,roles:previous?.parties?.find(row=>row.id===manufacturerId)?.roles ?? ['manufacturer']}];
  const documents = Array.isArray(previous?.documents) ? previous.documents.filter(row=>row.id!==evidenceId) : [];
  const listings = Array.isArray(previous?.listings) ? previous.listings.filter(row=>!row.documentIds?.includes(evidenceId)) : [];
  const eligibility = Array.isArray(previous?.eligibility) ? previous.eligibility.filter(row=>row.supplyLaneId!==laneId) : [];
  const supplyLanes = previous?.supplyLanes?.filter(row=>row.id!==laneId) ?? [];
  if (scoped) {
    if (!supplierName || !supplierCode || !evidence || !photoRights || !markets.length) {
      throw new Error('For a prepared review, enter the supplier, code, evidence, photo rights and at least one market.');
    }
    if (['unclassified','other'].includes(regime)) throw new Error('Choose the product regime before preparing market review.');
    const oldEvidence = previous?.sources?.find(row=>row.id===evidenceId);
    const oldRights = previous?.sources?.find(row=>row.id===rightsId);
    const oldLane = previous?.supplyLanes?.find(row=>row.id===laneId);
    const oldDoc = Array.isArray(previous?.documents) && previous.documents.find(row=>row.id===evidenceId);
    const oldMarkets = oldLane?.markets;
    const sameMarkets = Array.isArray(oldMarkets) && oldMarkets.length === markets.length &&
      markets.every(market => oldMarkets.includes(market));
    const preserve = oldEvidence?.locator===evidence && oldRights?.locator===photoRights
      && oldLane?.supplierCode===supplierCode && previous?.parties?.find(row=>row.id===supplierId)?.name===supplierName
      && sameMarkets && (oldDoc?.validUntil ?? '')===expiry
      && previous?.listings && current?.regime===regime;
    for (const [id,locator,title] of [[evidenceId,evidence,'Supplier evidence'],[rightsId,photoRights,'Product image rights']]) {
      const existing = sources.findIndex(row=>row.id===id);
      const old = existing>=0 ? sources.splice(existing,1)[0] : undefined;
      sources.push(old?.locator===locator ? old : {id,locator,title,kind:'internal_review',checkedOn:today,access:'internal'});
    }
    parties.push({id:supplierId,name:supplierName,roles:['supplier']});
    supplyLanes.push(preserve ? oldLane! : {id:laneId,item:ref,supplierId,supplierCode,markets,supplierPackQty:1,sourceIds:[evidenceId],status:'pending'});
    documents.push(preserve && oldDoc ? oldDoc : {id:evidenceId,type:'other',documentRevision:'Current',items:[ref],markets,
      language:(oldDoc && oldDoc.language) || 'en-GB',validUntil:expiry||undefined,sourceId:evidenceId,visibility:'internal',status:'pending'});
    const buyer = {type:form.has('professional')?'professional':'consumer',entitlementIds:[first(form,'requiredEntitlement')].filter(Boolean)};
    for (const market of markets) {
      const oldListing = Array.isArray(previous?.listings) && previous.listings.find(row=>row.market===market && row.documentIds?.includes(evidenceId));
      const oldScope = Array.isArray(previous?.eligibility) && previous.eligibility.find(row=>row.market===market && row.supplyLaneId===laneId);
      const summary = (first(form,'description')||first(form,'name')).slice(0,500);
      const sameListing = preserve && oldListing && oldListing.title===first(form,'name') && oldListing.slug===first(form,'slug') && oldListing.summary===summary;
      const locale = (oldListing && oldListing.locale) || first(form,'scope-market-locale-'+market) || 'en-GB';
      listings.push(sameListing ? oldListing : {item:ref,market,locale,slug:first(form,'slug'),title:first(form,'name'),
        summary,status:'pending',documentIds:[evidenceId]});
      eligibility.push(preserve && oldScope && JSON.stringify(oldScope.buyer)===JSON.stringify(buyer) ? oldScope :
        {item:ref,market,supplyLaneId:laneId,buyer,channel:'storefront',listing:'pending',sale:'pending',
          profiles:[{route:regime==='ordinary'?'ordinary_goods':regime,evidenceIds:[evidenceId],assessmentSourceIds:[evidenceId]}]});
    }
  }
  return {
    ...previous,
    schemaVersion:'1.0.0',
    sources,
    parties,
    families:[...(previous?.families?.filter(row=>row.id!==familyId) ?? []),{...previousFamily,id:familyId,brandName:brand,modelName:first(form,'family')||first(form,'name'),manufacturerId,primaryCategoryId:categoryId}],
    categories:[...(previous?.categories?.filter(row=>row.id!==categoryId) ?? []),{...previousCategory,id:categoryId,label:label(categoryId),templateId}],
    templates:[...(previous?.templates?.filter(row=>row.id!==templateId||row.revision!==templateRevision) ?? []),{id:templateId,revision:templateRevision,attributes:definitions}],
    skus:[{...currentItem,...ref,familyId,templateRevision,status:'draft',identifiers,attributes,pack,inventoryPolicy,shippingPackage,sourceIds:[...new Set([...(currentItem?.sourceIds ?? []),source])]}],
    relationships,
    ...(scoped || previous?.supplyLanes ? {supplyLanes,documents,listings,eligibility} : {}),
  };
}

type PackContext = { department: string; family: string; variant: string; preview: boolean };

type DeliveryProfile = {
  id: string;
  name: string;
  description: string;
  services: ('standard' | 'express')[];
};

function DeliveryProfileSelect({ saved, preview }: { saved: string; preview: boolean }) {
  const [selected, setSelected] = useState(saved);
  useEffect(() => setSelected(saved), [saved]);
  const resource = useResource<{ items: DeliveryProfile[] }>(preview ? '' : '/admin/delivery-profiles', true);
  const profiles = resource.data?.items ?? [];
  const profile = profiles.find(item => item.id === selected);
  const enabled = Boolean(profiles.length && !resource.error);
  return <div className="author-delivery-profile">
    <SelectField label="Delivery profile" value={selected} disabled={!enabled} aria-describedby="author-delivery-profile-help"
      onChange={event => {
        const id = event.target.value;
        if (profiles.some(item => item.id === id)) setSelected(id);
      }}>
      {!profile && <option value={selected}>{selected === 'standard' ? 'Standard parcel' : 'Saved profile · ' + selected}</option>}
      {profiles.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </SelectField>
    <input type="hidden" name="product-delivery" value={selected} />
    <p id="author-delivery-profile-help" className="author-help">
      {profile?.description && <>{profile.description} </>}
      {profile && (profile.services.length
        ? <>Eligible for {profile.services.map(label).join(' and ')} delivery. </>
        : <>No delivery services are eligible. </>)}
      The profile controls eligible delivery services. The market sets delivery prices and availability.
    </p>
    {!preview && (!resource.data || resource.error) && <LoadState error={resource.error}
      retry={resource.reload} stale={Boolean(resource.data)} />}
    {!preview && resource.data && !resource.error && !profiles.length &&
      <p className="author-help" role="status">No profiles are available. The current assignment will be kept.</p>}
  </div>;
}

function ContainedPack({ level, context, item }: { level: string; context: PackContext; item?: StaffProduct }) {
  const levels = Object.hasOwn(containedPackLevels,level) ? containedPackLevels[level] ?? [] : [];
  const originalPack = item?.catalogue?.skus[0]?.pack;
  const existing = originalPack?.level === level ? originalPack.child?.sku : undefined;
  const savedLevel = existing ? item?.containedPackLevel : undefined;
  const [innerLevel, setInnerLevel] = useState(() => {
    if (originalPack?.level === level && !existing && levels.length) return 'none';
    return savedLevel && levels.includes(savedLevel) ? savedLevel : levels[0] ?? '';
  });
  const [selection, setSelection] = useState<{ path: string; sku: string } | null>(null);
  const { department, family, variant, preview } = context;
  const path = !preview && department && family.trim() && innerLevel && innerLevel !== 'none'
    ? '/admin/catalogue/pack-candidates?' + new URLSearchParams({
      department, family:family.trim(), variant:variant.trim(), level:innerLevel, sku:item?.sku ?? '',
    }) : '';
  const [requestPath, setRequestPath] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setRequestPath(path),180);
    return () => clearTimeout(timer);
  }, [path]);
  const resource = useResource<{ items: { sku: string; name: string; pack: string }[] }>(requestPath);
  const matches = requestPath === path ? resource.data?.items : undefined;
  const enabled = innerLevel !== 'none' && Boolean(innerLevel);
  const original = existing && !selection && department===item?.department && family===item.family && variant===item.variant ? existing : '';
  const picked = enabled ? (selection?.path === path ? selection.sku : original) || (matches?.length === 1 ? matches[0].sku : '') : '';
  const missingOriginal = picked && original && !matches?.some(row=>row.sku===picked);
  return <>
    {levels.length > 0 && <SelectField label="Inner pack level" value={innerLevel} required={false}
      onChange={event => { setInnerLevel(event.target.value); setSelection({ path:'',sku:'' }); }}>
      {levels.map(value => <option key={value} value={value}>{label(value)}</option>)}
      <option value="none">Contents sold only in this pack</option>
    </SelectField>}
    <div className="author-contained">
      <SelectField label="Contained SKU" name="product-child" value={picked} required={false}
        disabled={!enabled || (matches?.length ?? 0) < 2}
        onChange={event=>setSelection({path,sku:event.target.value})}>
        <option value="">{matches?.length ? 'Choose a matching pack' : 'No contained SKU'}</option>
        {missingOriginal && <option value={picked}>{picked} · Saved contained pack</option>}
        {matches?.map(row=><option key={row.sku} value={row.sku}>{row.sku} · {row.name} · {row.pack}</option>)}
      </SelectField>
      {enabled && (matches?.length ?? 0) < 2 && <input type="hidden" name="product-child" value={picked} />}
      <input type="hidden" name="contained-pack-level" value={enabled ? innerLevel : ''} />
      {enabled && <small role="status" className="author-help">
        {!path ? 'Enter the same product family and variant as the inner pack.' :
          requestPath === path && resource.error ? 'Could not load matching packs. Matches will be checked when you save.' :
          !matches ? 'Checking for matching packs…' :
          matches.length === 1 && picked===matches[0].sku ? 'Matched by family, variant and inner pack level.' :
          matches.length > 1 ? 'Select the pack included in this SKU.' :
          picked ? 'The saved contained pack is selected.' : 'No separately sellable pack matches these details.'}
      </small>}
    </div>
  </>;
}

export function CatalogueProductFields({ item, onEdit, ...context }: PackContext & { item?: StaffProduct; onEdit: () => void }) {
  const stored = item?.catalogue;
  const current = stored?.skus[0];
  const family = stored?.families?.find(row=>row.id===current?.familyId);
  const category = stored?.categories?.find(row=>row.id===family?.primaryCategoryId);
  const manufacturer = stored?.parties?.find(row=>row.id===family?.manufacturerId);
  const template = stored?.templates?.find(row=>row.id===category?.templateId && row.revision===current?.templateRevision);
  const source = stored?.sources?.find(row=>row.id==='editor-source');
  const lane = stored?.supplyLanes?.find(row=>row.id==='editor-lane');
  const evidence = stored?.sources?.find(row=>row.id==='editor-evidence');
  const rights = stored?.sources?.find(row=>row.id==='editor-photo-rights');
  const evidenceDoc = Array.isArray(stored?.documents) ? stored.documents.find(row=>row.id==='editor-evidence') : undefined;
  const [packLevel, setPackLevel] = useState(current?.pack.level ?? 'box');
  const [mode,setMode] = useState<'guided'|'json'>(stored && !source ? 'json' : 'guided');
  const [raw,setRaw] = useState(() => stored ? JSON.stringify(stored,null,2) : '');
  const [jsonError,setJsonError] = useState('');
  const [configuration,setConfiguration] = useState(current?.pack.configuration ?? 'homogeneous_pack');
  const [expires,setExpires] = useState(current?.inventoryPolicy.expiryTracking ?? false);
  const [components,setComponents] = useState<Component[]>(()=>current?.pack.components?.map(row=>({...row,id:crypto.randomUUID()})) ?? []);
  const [fit,setFit] = useState<FitRow[]>(()=>(Array.isArray(stored?.relationships) ? stored.relationships : []).flatMap((row,index)=>
    row.target?.modelRef && ['compatible_with','requires_adapter'].includes(row.relation)
      ? [{id:crypto.randomUUID(),model:row.target.modelRef,kind:row.relation,conditions:row.conditions ?? '',ledgerIndex:index}] : []));
  const [specs,setSpecs] = useState<SpecRow[]>(()=> (template?.attributes ?? []).filter(def=>def.key!=='description-note').map(def=>{
    const row = current?.attributes.find(value=>value.key===def.key);
    const val = row?.value;
    const value = val && typeof val==='object' && 'decimal' in val ? String(val.decimal) : val===undefined?'':String(val);
    return { id:crypto.randomUUID(),label:def.label,key:def.key,kind:def.valueType,value,unit:def.unit ?? '',
      role:def.role,filterable:def.filterable,comparable:def.comparable,required:def.requiredForPublish,sourceIds:row?.sourceIds ?? [] };
  }));
  const [verified,setVerified] = useState(current?.identifiers.some(row=>['gtin','mpn'].includes(row.type) && row.verification==='verified') ?? false);
  function specChange(id: string, patch: Partial<SpecRow>) {
    setSpecs(rows=>rows.map(row=>row.id===id?{...row,...patch}:row));
  }
  async function loadJson(file?: File) {
    if (!file) return;
    setJsonError('');
    if (file.size>512*1024) { setJsonError('Choose a JSON file under 512 KB.'); return; }
    try { setRaw(JSON.stringify(JSON.parse(await file.text()),null,2)); }
    catch { setJsonError('This file does not contain valid JSON.'); }
  }
  return <>
    <section className="panel author-section" id="author-identity">
      <header className="author-section-heading"><Barcode size={19} aria-hidden="true" /><h2>Product identifiers</h2></header>
      <div className="author-mode" aria-label="Catalogue entry method">
        <Button type="button" variant={mode==='guided'?'primary':'default'} aria-pressed={mode==='guided'} onClick={()=>setMode('guided')}>Guided entry</Button>
        <Button type="button" variant={mode==='json'?'primary':'default'} aria-pressed={mode==='json'} onClick={()=>setMode('json')}><FileJson size={16} aria-hidden="true"/> Catalogue JSON</Button>
      </div>
      {mode==='json' && <>
        <p className="author-help">Use the v1 contract to enter supplier lanes, documents, market approvals and detailed offers for this SKU.</p>
        <input name="catalogue-json-mode" type="hidden" value="1" />
        <Field label="Load a catalogue JSON file" type="file" accept=".json,application/json" onChange={event=>void loadJson(event.currentTarget.files?.[0])} />
        {jsonError && <p className="live-error" role="alert">{jsonError}</p>}
        <Textarea className="author-json" name="catalogue-json" label="Catalogue JSON v1.0.0" value={raw} onChange={event=>setRaw(event.target.value)} rows={15} spellCheck={false} />
      </>}
      <div hidden={mode!=='guided'} className="author-structured-fields">
        <div className="field-grid">
          <Field label="Brand" name="product-brand" maxLength={200} defaultValue={family?.brandName} />
          <Field label="Manufacturer" name="product-manufacturer" maxLength={200} defaultValue={manufacturer?.name} />
          <Field label="GTIN / barcode" name="product-gtin" inputMode="numeric" maxLength={14} defaultValue={current?.identifiers.find(row=>row.type==='gtin')?.value} />
          <SelectField label="Identifier source" name="product-source-kind" defaultValue={source?.kind==='internal_review'?'manufacturer':source?.kind ?? 'manufacturer'}>
            <option value="manufacturer">Manufacturer document</option><option value="physical_label">Packaging or label</option><option value="supplier">Supplier file</option>
          </SelectField>
        </div>
        <Field label="Source link or evidence URI" name="product-source" maxLength={250} placeholder="https://… or urn:…" defaultValue={source?.kind==='internal_review'?'':source?.locator} />
        <label className="check-field"><Checkbox name="product-verified" checked={verified} onChange={event=>setVerified(event.target.checked)}/> Identifiers checked against the source</label>
      </div>
    </section>
    <div hidden={mode!=='guided'} className="author-structured-fields">
      <section className="panel author-section" id="author-pack">
        <header className="author-section-heading"><Boxes size={19} aria-hidden="true" /><h2>Packaging and fulfilment</h2></header>
        <div className="field-grid">
          <SelectField label="Package level" name="product-pack-level" value={packLevel}
            onChange={event=>setPackLevel(event.target.value)}>{packLevels.map(value=><option key={value} value={value}>{label(value)}</option>)}</SelectField>
          <SelectField label="Pack configuration" name="product-pack-kind" value={configuration} onChange={event=>setConfiguration(event.target.value)}>
            <option value="homogeneous_pack">Same items in a pack</option><option value="single_item">Single item</option><option value="assortment">Kit with different items</option>
          </SelectField>
          {configuration !== 'assortment' && <>
            {configuration==='homogeneous_pack' && <Field label="Units in this pack" name="product-count" type="number" min="1" step="1" defaultValue={current?.pack.quantity ?? current?.pack.child?.quantity} />}
            <Field label="Counting unit" name="product-unit" placeholder="e.g. glove, pair, wipe" defaultValue={current?.pack.unit} />
            {configuration==='homogeneous_pack' && <ContainedPack key={packLevel} level={packLevel} context={context} item={item} />}
          </>}
          <SelectField label="Stock method" name="product-stock-method" defaultValue={current?.inventoryPolicy.method ?? 'own_stock'}>
            <option value="own_stock">Stocked sellable packs</option><option value="shared_stock">Shared inventory</option><option value="assemble_on_order">Assemble on order</option><option value="quote_only">Quote only</option>
          </SelectField>
          <SelectField label="Tracking" name="product-tracking" defaultValue={current?.inventoryPolicy.tracking ?? 'lot'}>
            <option value="quantity">Quantity</option><option value="lot">Lot</option><option value="serial">Serial number</option><option value="lot_and_serial">Lot and serial number</option>
          </SelectField>
          <DeliveryProfileSelect saved={item?.deliveryProfileId ?? current?.inventoryPolicy.deliveryProfileId ?? 'standard'} preview={context.preview} />
          {configuration==='assortment' && <SelectField label="Kit assembly" name="product-assembly" defaultValue={current?.pack.assembly ?? 'manufacturer_sealed'}>
            <option value="manufacturer_sealed">Manufacturer sealed</option><option value="store_assembled">Assembled by Silver Medical</option>
          </SelectField>}
        </div>
        {configuration==='assortment' && <>
          <input type="hidden" name="catalogue-components" value={JSON.stringify(components)} />
          {components.map((row,index)=><div className="author-repeat-row" key={row.id}>
            <Field label={'Component '+(index+1)+' SKU'} value={row.sku} onChange={event=>setComponents(rows=>rows.map(item=>item.id===row.id?{...item,sku:event.target.value}:item))} />
            <Field label="Quantity" type="number" min="1" value={row.quantity} onChange={event=>setComponents(rows=>rows.map(item=>item.id===row.id?{...item,quantity:Number(event.target.value)}:item))} />
            <Button type="button" variant="default" aria-label={'Remove component '+(index+1)} onClick={()=>{ setComponents(rows=>rows.filter(item=>item.id!==row.id)); onEdit(); }}><Trash2 size={16}/></Button>
          </div>)}
          <Button className="author-add-row" type="button" variant="default" onClick={()=>{ setComponents(rows=>[...rows,{id:crypto.randomUUID(),sku:'',quantity:1}]); onEdit(); }}><Plus size={16}/> Add component</Button>
        </>}
        <label className="check-field"><Checkbox name="product-expiry" checked={expires} onChange={event=>setExpires(event.target.checked)} /> Require expiry dates at receipt</label>
        {expires && <Field label="Minimum shelf life on delivery (days)" name="product-shelf" type="number" min="0" defaultValue={current?.inventoryPolicy.minimumShelfLifeDaysOnDelivery} />}
        <details className="author-disclosure">
          <summary>Shipping dimensions</summary>
          <div className="field-grid">
            <Field label="Length (mm)" name="pack-length" type="number" min="1" defaultValue={current?.shippingPackage?.lengthMm} />
            <Field label="Width (mm)" name="pack-width" type="number" min="1" defaultValue={current?.shippingPackage?.widthMm} />
            <Field label="Height (mm)" name="pack-height" type="number" min="1" defaultValue={current?.shippingPackage?.heightMm} />
            <Field label="Weight (g)" name="pack-weight" type="number" min="1" defaultValue={current?.shippingPackage?.weightG} />
          </div>
        </details>
      </section>
      <section className="panel author-section" id="author-specifications">
        <header className="author-section-heading"><SlidersHorizontal size={19} aria-hidden="true"/><h2>Specifications</h2></header>
        <input type="hidden" name="catalogue-specs" value={JSON.stringify(specs)} />
        {specs.map((row,index)=><fieldset key={row.id} className="author-item">
          <legend>{row.label||'Specification '+(index+1)}</legend>
          <div className="field-grid">
            <Field label="Name" value={row.label} onChange={event=>specChange(row.id,{label:event.target.value})} />
            <SelectField label="Value type" value={row.kind} onChange={event=>specChange(row.id,{kind:event.target.value as SpecRow['kind'],value:''})}>
              {['text','boolean','integer','decimal','measurement','enum','range'].map(kind=><option key={kind} value={kind} disabled={['enum','range'].includes(kind)}>{label(kind)}</option>)}
            </SelectField>
            {row.kind==='boolean' ? <SelectField label="Value" required={false} value={row.value} onChange={event=>specChange(row.id,{value:event.target.value})}>
              <option value="">Choose</option><option value="true">Yes</option><option value="false">No</option>
            </SelectField> : <Field label="Value" value={row.value} readOnly={['enum','range'].includes(row.kind)} onChange={event=>specChange(row.id,{value:event.target.value})} />}
            {row.kind==='measurement' && <Field label="Unit" value={row.unit} placeholder="e.g. mm" onChange={event=>specChange(row.id,{unit:event.target.value})} />}
          </div>
          <div className="author-item-actions">
            <label className="check-field"><Checkbox checked={row.filterable} onChange={event=>specChange(row.id,{filterable:event.target.checked})}/>Filterable</label>
            <label className="check-field"><Checkbox checked={row.required} onChange={event=>specChange(row.id,{required:event.target.checked})}/>Required for review</label>
            <Button type="button" variant="default" aria-label={'Remove specification '+(index+1)} onClick={()=>{ setSpecs(rows=>rows.filter(item=>item.id!==row.id)); onEdit(); }}><Trash2 size={16}/></Button>
          </div>
        </fieldset>)}
        <Button className="author-add-row" type="button" variant="default" onClick={()=>{ setSpecs(rows=>[...rows,{id:crypto.randomUUID(),label:'',key:'',kind:'text',value:'',unit:'',filterable:true,comparable:true,required:false,role:'specification',sourceIds:[]}]); onEdit(); }}><Plus size={16}/> Add specification</Button>
      </section>
      <section className="panel author-section" id="author-compatibility">
        <header className="author-section-heading"><Link2 size={19} aria-hidden="true"/><h2>Compatibility</h2></header>
        <input type="hidden" name="catalogue-fit" value={JSON.stringify(fit)} />
        <p className="author-help">Enter the exact device model. New claims are saved for review.</p>
        {fit.map((row,index)=><fieldset className="author-item" key={row.id}>
          <legend>{row.model||'Compatibility entry '+(index+1)}</legend>
          <div className="field-grid">
            <Field label="Device model or reference" value={row.model} onChange={event=>setFit(rows=>rows.map(item=>item.id===row.id?{...item,model:event.target.value}:item))} />
            <SelectField label="Relationship" value={row.kind} onChange={event=>setFit(rows=>rows.map(item=>item.id===row.id?{...item,kind:event.target.value as FitRow['kind']}:item))}>
              <option value="compatible_with">Compatible with</option><option value="requires_adapter">Requires adapter</option>
            </SelectField>
          </div>
          <Field label="Fit conditions" value={row.conditions} onChange={event=>setFit(rows=>rows.map(item=>item.id===row.id?{...item,conditions:event.target.value}:item))} />
          <Button className="author-add-row" type="button" variant="default" onClick={()=>{ setFit(rows=>rows.filter(item=>item.id!==row.id)); onEdit(); }}><Trash2 size={16}/> Remove entry</Button>
        </fieldset>)}
        <Button className="author-add-row" type="button" variant="default" onClick={()=>{ setFit(rows=>[...rows,{id:crypto.randomUUID(),model:'',kind:'compatible_with',conditions:''}]); onEdit(); }}><Plus size={16}/> Add compatible model</Button>
      </section>
      <section className="panel author-section" id="author-evidence">
        <header className="author-section-heading"><ClipboardCheck size={19} aria-hidden="true"/><h2>Supplier and review evidence</h2></header>
        <p className="author-help">Prepare one supplier lane and its market review. Add the main photo before recording the approval in Catalogue.</p>
        <div className="field-grid">
          <Field label="Supplier name" name="scope-supplier" maxLength={200} defaultValue={stored?.parties?.find(row=>row.id==='editor-supplier')?.name} />
          <Field label="Supplier product code" name="scope-code" maxLength={160} defaultValue={typeof lane?.supplierCode==='string'?lane.supplierCode:undefined} />
          <Field label="Private evidence URI" name="scope-evidence" maxLength={300} defaultValue={evidence?.locator} />
          <Field label="Evidence expiry" name="scope-expiry" type="date" defaultValue={evidenceDoc?.validUntil} />
          <Field label="Photo rights evidence URI" name="scope-photo-rights" maxLength={300} defaultValue={rights?.locator} />
        </div>
        <fieldset className="choice-set">
          <legend>Markets to review</legend>
          <MarketCheckboxes name="scope-market" selected={Array.isArray(lane?.markets) ? lane.markets : []} preview={context.preview} preserveLocales />
        </fieldset>
      </section>
    </div>
  </>;
}
