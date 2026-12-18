import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, BadgePoundSterling, ListChecks, Package, Pencil, Save } from 'lucide-react';
import type { StaffProduct } from '@silver-medical/contracts';
import { catalogueDepartments, type TaxonomyNode } from '@silver-medical/contracts/taxonomy';
import { productDescription, productSlug, webUrl } from '@silver-medical/contracts/catalogue-authoring';
import { Badge, Checkbox, Button as ActionButton, Input } from 'tilework-ui';
import { api, ApiError, formText, save, useResource } from './api';
import { Field, LoadState, SelectField } from './kit';
import { EditorImages, type EditorImage, type StoredImage } from './editor-images';
import { productImageFilename } from '@silver-medical/contracts/media-project';
import { uploadImage } from './image-upload';
import { staffThumbnail } from './product-images';
import { catalogueReviewHref, editProductHref, returnToCatalogue, stockRegisterHref } from './product-routes';
import { CatalogueProductFields, catalogueFields } from './catalogue-product-fields';
import { ProductMarketPrices } from './market-pricing';
import { TaxonomyDialog, TaxonomyPicker, taxonomyPath, useTaxonomy, type TaxonomyEdit } from './taxonomy-controls';
import { DescriptionEditor } from './description-editor';
import './product-editor.css';

const skuPath = (sku: string) => '/admin/products/' + encodeURIComponent(sku);
const regimes = {
  unclassified: 'Awaiting classification',
  ordinary: 'Ordinary goods',
  device: 'Medical device',
  ivd: 'In vitro diagnostic',
  ppe: 'Personal protective equipment',
  biocide: 'Biocide',
  medicine: 'Medicine',
  other: 'Other',
};

function productFields(form: FormData) {
  const slug = formText(form, 'slug');
  const raw = formText(form, 'description-content');
  const rich = raw ? productDescription(JSON.parse(raw)) : null;
  const supplierUrl = formText(form, 'supplierUrl');
  return {
    name: formText(form, 'name'),
    slug,
    department: formText(form, 'department'),
    taxonomyId: formText(form, 'taxonomyId'),
    pack: formText(form, 'pack'),
    description: rich ? rich.text : formText(form, 'description'),
    descriptionContent: rich?.content ?? undefined,
    fulfilmentMethod: formText(form, 'fulfilmentMethod'),
    supplierSku: formText(form, 'supplierSku'),
    supplierUrl: webUrl(supplierUrl) ?? supplierUrl,
    ...(form.has('catalogue-json-mode') ? {} : { deliveryProfileId: formText(form, 'product-delivery') || 'standard' }),
    pricePence: Math.round(Number(form.get('price')) * 100),
    taxBps: Math.round(Number(form.get('tax')) * 100),
    manufacturerRef: formText(form, 'manufacturerRef'),
    variant: formText(form, 'variant'),
    family: formText(form, 'family') || slug,
    regime: formText(form, 'regime'),
    professional: form.has('professional'),
    requiredEntitlement: formText(form, 'requiredEntitlement'),
  };
}

const previewDepartments: TaxonomyNode[] = catalogueDepartments.map(({ id, name, icon }) => ({
  id, slug: id, department: id, name, icon, depth: 0, parentId: null, version: 1,
}));

function ProductTaxonomy({ item, preview, onEdit, onDepartment }: {
  item?: StaffProduct; preview: boolean; onEdit: () => void; onDepartment: (department: string) => void;
}) {
  const resource = useTaxonomy(!preview);
  const [selected, setSelected] = useState(item?.taxonomyId ?? item?.department ?? '');
  const [edit, setEdit] = useState<TaxonomyEdit | null>(null);
  const nodes = preview ? previewDepartments : resource.nodes;
  function choose(id: string) {
    setSelected(id);
    onDepartment(taxonomyPath(nodes, id)[0]?.id ?? '');
  }

  return <div className="author-taxonomy">
    <h3>Catalogue classification</h3>
    {!preview && !resource.data ? <LoadState error={resource.error} retry={resource.reload} /> :
      <TaxonomyPicker intent="product" nodes={nodes} value={selected} onChange={choose}
        onCreate={preview ? undefined : setEdit} />}
    <input type="hidden" name="taxonomyId" value={selected} />
    {edit && <TaxonomyDialog edit={edit} onClose={() => setEdit(null)} onSaved={node => {
      resource.remember(node);
      setSelected(node.id);
      onDepartment(node.department);
      onEdit();
      setEdit(null);
    }} />}
  </div>;
}

interface EditorProps {
  sku?: string;
  preview?: boolean;
  focusImages?: boolean;
}

export default function ProductAuthoringPage({ sku, preview = false, focusImages }: EditorProps) {
  return sku ? (
    <ExistingProduct key={sku} sku={sku} focusImages={focusImages} />
  ) : (
    <ProductForm preview={preview} focusImages={focusImages} />
  );
}

function ExistingProduct({ sku, focusImages }: { sku: string; focusImages?: boolean }) {
  const record = useResource<StaffProduct>(skuPath(sku));
  const media = useResource<{ items: StoredImage[]; nextImageSequence?: number }>('/admin/media?sku=' + encodeURIComponent(sku));
  if (!record.data || !media.data)
    return (
      <LoadState
        error={record.error || media.error}
        retry={() => {
          record.reload();
          media.reload();
        }}
      />
    );
  return <>
    <ProductForm item={record.data} attachments={media.data.items} nextImageSequence={media.data.nextImageSequence} focusImages={focusImages} />
    <div id="author-market-prices" className="author-market-prices" tabIndex={-1}><ProductMarketPrices sku={record.data.sku} /></div>
  </>;
}

function ProductForm({
  item,
  attachments = [],
  nextImageSequence = 1,
  preview = false,
  focusImages,
}: {
  item?: StaffProduct;
  attachments?: StoredImage[];
  nextImageSequence?: number;
  preview?: boolean;
  focusImages?: boolean;
}) {
  const [record, setRecord] = useState(item);
  const [images, setImages] = useState<EditorImage[]>(() =>
    attachments
      .filter((asset) => asset.kind === 'image' && !asset.withdrawn)
      .map((stored) => ({ key: stored.id, filename: stored.filename, stored })),
  );
  const [primary, setPrimary] = useState(
    () => images.find((image) => image.stored?.primary)?.key ?? images[0]?.key ?? '',
  );
  const [slug, setSlug] = useState(item?.slug ?? '');
  const [nextSequence, setNextSequence] = useState(nextImageSequence);
  const [slugUnlocked, setSlugUnlocked] = useState(false);
  const slugId = useId();
  const slugInput = useRef<HTMLInputElement>(null);
  const [fixtureRemoved, setFixtureRemoved] = useState(false);
  const [slugEdited, setSlugEdited] = useState(Boolean(item));
  const [department, setDepartment] = useState(item?.department ?? '');
  const [family, setFamily] = useState(item?.family ?? '');
  const [variant, setVariant] = useState(item?.variant ?? '');
  const [fulfilment, setFulfilment] = useState(item?.fulfilmentMethod ?? 'own_stock');
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);
  const [success, setSuccess] = useState('');
  const [edited, setEdited] = useState(false);
  const [createKey] = useState(() => crypto.randomUUID());
  const saving = useRef(false);
  const toolbar = useRef<HTMLElement>(null);
  const busy = Boolean(progress);
  const editRecord = item ? record : undefined;
  let displaySequence = nextSequence;
  const galleryImages = images.map(image => image.upload
    ? { ...image, filename: productImageFilename(slug, record?.sku, displaySequence++) } : image);

  useEffect(() => {
    if (slugUnlocked) slugInput.current?.focus();
  }, [slugUnlocked]);

  useEffect(() => {
    const header = toolbar.current;
    const form = header?.closest('form');
    if (!header || !form) return;
    const observer = new ResizeObserver(() => {
      form.style.setProperty('--author-header-height', header.offsetHeight + 'px');
    });
    observer.observe(header);
    return () => observer.disconnect();
  }, []);

  function markEdited() {
    setEdited(true);
    setSuccess('');
  }

  function addImages(files: EditorImage[]) {
    const currentPrimary = images.find((image) => !image.removed && image.key === primary);
    if (!currentPrimary) setPrimary(images.find((image) => !image.removed)?.key ?? files[0].key);
    setImages((current) => [...current, ...files]);
    markEdited();
  }

  function removeImage(key: string) {
    const next = images.flatMap((image) => {
      if (image.key !== key) return [image];
      return image.stored ? [{ ...image, removed: true }] : [];
    });
    setImages(next);
    if (primary === key) setPrimary(next.find((image) => !image.removed)?.key ?? '');
    markEdited();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current || preview) return;
    const form = new FormData(event.currentTarget);
    const editingRoute = window.location.hash;
    let current = record;
    let gallery = [...galleryImages];
    let operation = '';
    saving.current = true;
    setError('');
    setStale(false);
    setSuccess('');
    setProgress('Saving product details…');
    try {
      const basics = productFields(form);
      const guidedCatalogue = !form.has('catalogue-json-mode');
      const innerLevel = guidedCatalogue ? formText(form, 'contained-pack-level') || undefined : undefined;
      const catalogue = catalogueFields(form,current);
      const catalogueChanged = catalogue !== undefined && JSON.stringify(catalogue) !== JSON.stringify(current?.catalogue);
      const payload = catalogueChanged ? { ...basics, catalogue, guidedCatalogue, containedPackLevel: innerLevel } : basics;
      if (!current) {
        current = await api<StaffProduct>('/admin/products', {
          method: 'POST',
          headers: { 'Idempotency-Key': createKey },
          body: JSON.stringify({ ...payload, slug: slugEdited ? basics.slug : undefined,
            family: formText(form,'family') || undefined }),
        });
        setRecord(current);
        setSlug(current.slug);
        setSlugEdited(true);
        setFamily(current.family);
      } else if (
        catalogueChanged || (Object.keys(basics) as (keyof typeof basics)[])
          .some((key) => JSON.stringify(basics[key]) !== JSON.stringify(current![key]))
      ) {
        current = await save<StaffProduct>(
          skuPath(current.sku),
          { ...payload, version: current.version },
          'PATCH',
        );
        setRecord(current);
      }
      let version: number = current.version;
      const uploads = gallery.filter((image) => image.upload);
      for (const [index, image] of uploads.entries()) {
        operation = 'Uploading ' + image.filename;
        setProgress(operation + ' (' + (index + 1) + ' of ' + uploads.length + ')…');
        const stored = await uploadImage(current.sku, image.upload!, version);
        version = stored.productVersion;
        gallery = gallery.map((entry) =>
          entry.key === image.key ? { ...entry, filename: stored.filename, stored, upload: undefined } : entry,
        );
        setNextSequence(stored.nextImageSequence ?? nextSequence + index + 1);
        setImages(gallery);
        current = {
          ...current,
          version,
          status: 'draft',
          image: stored.primary ? '/api/v1/media/' + stored.id : current.image,
        };
        setRecord(current);
      }
      const chosen =
        gallery.find((image) => !image.removed && image.key === primary) ??
        gallery.find((image) => !image.removed);
      if (chosen?.stored && !chosen.stored.primary) {
        operation = 'Setting main image';
        setProgress(operation + '…');
        const result = await save<{ productVersion: number }>(
          '/admin/media/' + chosen.stored.id + '/primary',
          { version },
        );
        version = result.productVersion;
        gallery = gallery.map((image) => ({
          ...image,
          stored: image.stored && { ...image.stored, primary: image.key === chosen.key },
        }));
        setImages(gallery);
        current = { ...current, version, status: 'draft', image: '/api/v1/media/' + chosen.stored.id };
        setRecord(current);
      }
      for (const image of gallery.filter((image) => image.removed && image.stored)) {
        operation = 'Removing ' + image.filename;
        setProgress(operation + '…');
        const result = await save<{ productVersion: number }>(
          '/admin/media/' + image.stored!.id + '/withdraw',
          { version },
        );
        version = result.productVersion;
        gallery = gallery.filter((entry) => entry.key !== image.key);
        setImages(gallery);
        current = {
          ...current,
          version,
          status: 'draft',
          image: chosen?.stored ? '/api/v1/media/' + chosen.stored.id : '',
        };
        setRecord(current);
      }
      if (fixtureRemoved && current.sample && current.image.startsWith('/images/catalogue/')) {
        operation = 'Removing catalogue photo';
        setProgress(operation + '…');
        const result = await save<{ productVersion: number }>(
          skuPath(current.sku) + '/remove-fixture-image',
          {
            version,
          },
        );
        current = { ...current, version: result.productVersion, status: 'draft', image: '' };
        setRecord(current);
        setFixtureRemoved(false);
      }
      if (!item && window.location.hash === editingRoute) {
        window.location.hash = editProductHref(current.sku, false, returnToCatalogue(editingRoute));
      }
      else {
        setRecord(await api<StaffProduct>(skuPath(current.sku)));
        setEdited(false);
        setSuccess('Product saved.');
      }
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : 'The request failed.';
      setError(
        operation && current
          ? 'Draft ' +
              current.sku +
              ' is saved. ' +
              operation +
              ' failed. ' +
              reason +
              ' Use Save changes to retry.'
          : reason,
      );
      requestAnimationFrame(() => document.getElementById('author-errors')?.focus());
      setStale(cause instanceof ApiError && cause.status === 409 && Boolean(current));
    } finally {
      saving.current = false;
      setProgress('');
    }
  }

  const fixtureUrl = record?.image.startsWith('/images/catalogue/') && staffThumbnail(record, true);
  const fixture =
    fixtureUrl && record
      ? {
          src: fixtureUrl,
          filename: record.image.slice(record.image.lastIndexOf('/') + 1),
          removed: fixtureRemoved,
          onRemove: record.sample
            ? (removed: boolean) => {
                setFixtureRemoved(removed);
                markEdited();
              }
            : undefined,
        }
      : undefined;
  return (
    <form onSubmit={submit} className="product-author" onChange={event => {
      if (event.currentTarget.contains(event.target)) markEdited();
    }}>
      <header ref={toolbar} className="author-toolbar" aria-label={editRecord ? 'Edit product' : 'Add product'}>
        <a href={returnToCatalogue()} className="tilework-button author-back" data-variant="subtle">
          <ArrowLeft size={16} aria-hidden="true" /> Back to catalogue
        </a>
        <div className="author-heading">
          <h1 className="author-product-name">{editRecord?.name ?? 'Add product'}</h1>
          {editRecord && <div className="author-product-meta">
            <code>{editRecord.sku}</code>
            <Badge className="author-status" data-state={editRecord.status}>
              {{ approved: 'Approved', draft: 'Draft', held: 'On hold', archived: 'Archived' }[editRecord.status] ?? editRecord.status}
            </Badge>
          </div>}
        </div>
        <ActionButton
          className="author-save"
          variant="primary"
          type="submit"
          disabled={busy || preview}
          aria-describedby={preview ? 'editor-preview-note' : record?.status === 'approved' && edited ? 'author-draft-note' : undefined}
        >
          <Save size={16} aria-hidden="true" />
          {record ? 'Save changes' : 'Save draft'}
        </ActionButton>
        {record?.status === 'approved' && edited &&
          <p id="author-draft-note" className="author-draft-note" role="status">Saving edits returns this product to draft.</p>}
      </header>
      <div aria-live="polite">
        {busy && (
          <p className="author-feedback" role="status">
            {progress}
          </p>
        )}
        {success && <p className="live-message author-feedback">{success}</p>}
      </div>
      {error && (
        <div id="author-errors" tabIndex={-1} role="alert" className="live-error author-feedback">
          {error}
          {record && !item && !stale && (
            <a className="text-action" href={editProductHref(record.sku, false, returnToCatalogue())}>
              Open saved draft
            </a>
          )}
          {stale && record && (
            <button
              className="text-action"
              type="button"
              onClick={() => {
                if (!item) window.location.hash = editProductHref(record.sku, false, returnToCatalogue());
                else window.location.reload();
              }}
            >
              Reload saved version
            </button>
          )}
        </div>
      )}
      <fieldset disabled={busy} className="author-layout">
        <section className="panel author-section author-details" id="author-details">
          <header className="author-section-heading">
            <Package size={19} aria-hidden="true" />
            <h2>Product details</h2>
          </header>
          <Field
            label="Product name"
            name="name"
            maxLength={200}
            defaultValue={item?.name}
            required
            onChange={(event) => {
              const name = event.currentTarget.value.trim();
              if (!slugEdited) setSlug(name ? productSlug(name) || 'product' : '');
            }}
          />
          <div className="field-grid">
            <Field
              label="SKU"
              value={record?.sku ?? ''}
              placeholder="Assigned when you save"
              readOnly
            />
            <div className="tilework-field-label author-slug">
              <label htmlFor={slugId}>URL slug</label>
              <div className="author-slug-control">
                <Input ref={slugInput} id={slugId} name="slug" value={slug} maxLength={96}
                  placeholder="Generated from the product name" pattern="[a-z0-9]+(-[a-z0-9]+)*"
                  readOnly={!slugUnlocked} required={slugUnlocked}
                  onChange={(event) => { setSlug(event.target.value); setSlugEdited(true); }} />
                <ActionButton type="button" variant="default" title={slugUnlocked ? 'Lock URL slug' : 'Edit URL slug'}
                  aria-label={slugUnlocked ? 'Lock URL slug' : 'Edit URL slug'} aria-controls={slugId}
                  aria-pressed={slugUnlocked} onClick={() => setSlugUnlocked(value => !value)}>
                  <Pencil size={17} aria-hidden="true" />
                </ActionButton>
              </div>
            </div>
          </div>
          <ProductTaxonomy item={item} preview={preview} onEdit={markEdited} onDepartment={setDepartment} />
          <DescriptionEditor text={item?.description} content={item?.descriptionContent} onEdit={markEdited} disabled={busy} />
          <div className="field-grid">
            <SelectField label="Fulfilment method" name="fulfilmentMethod" value={fulfilment}
              onChange={event => setFulfilment(event.target.value === 'dropshipping' ? 'dropshipping' : 'own_stock')}>
              <option value="own_stock">Own stock</option>
              <option value="dropshipping">Dropshipping</option>
            </SelectField>
          </div>
          {fulfilment === 'dropshipping' && <div className="field-grid author-supplier">
            <Field label="Supplier SKU / Article number" name="supplierSku" defaultValue={item?.supplierSku} maxLength={160} required />
            <Field label="Source product URL" type="url" name="supplierUrl" defaultValue={item?.supplierUrl} maxLength={2048} required />
          </div>}
        </section>
        <div className="author-side">
          <section className="panel author-section author-readiness">
            <header className="author-section-heading"><ListChecks size={19} aria-hidden="true" /><h2>Publication readiness</h2></header>
            {!record?.catalogue ? <p className="author-help">Save a draft to see its catalogue review requirements.</p> :
              record.publicationIssues?.length ? <ul className="author-issues">{record.publicationIssues.map(issue=><li key={issue}>{issue}</li>)}</ul> :
              <p className="author-help">Structured catalogue checks are complete.</p>}
            {record && !edited && !busy && <div className="button-row">
              <a className="tilework-button" data-variant="default"
                href={catalogueReviewHref(record.sku, returnToCatalogue())}>Open publication review</a>
              <a className="tilework-button" data-variant="subtle"
                href={stockRegisterHref(record.sku, editProductHref(record.sku, false, returnToCatalogue()))}>View stock register</a>
            </div>}
            {record && edited && <p className="author-help">Save changes before opening publication review.</p>}
            <nav className="author-shortcuts" aria-label="Product editor sections">
              {[
                ['author-details','Product details'],['author-identity','Identifiers'],['author-pack','Packaging'],
                ['author-specifications','Specifications'],['author-compatibility','Compatibility'],['author-evidence','Evidence'],['author-pricing','Pricing'],['author-access','Access'],
                ...(item ? [['author-market-prices','Market prices']] : []),
              ].map(([id,label])=><button key={id} type="button" onClick={()=>document.getElementById(id)?.scrollIntoView({block:'start'})}>{label}</button>)}
            </nav>
          </section>
          <EditorImages
            images={galleryImages}
            primary={primary}
            fixture={fixture}
            destination={record?.name}
            busy={busy}
            focusImages={focusImages}
            onAdd={addImages}
            onRemove={removeImage}
            onPrimary={(key) => {
              setPrimary(key);
              markEdited();
            }}
            onUndo={(key) => {
              setImages((entries) =>
                entries.map((image) => (image.key === key ? { ...image, removed: false } : image)),
              );
              markEdited();
            }}
          />
          <p className="author-review-note">Saved changes go to draft for catalogue review.</p>
        </div>
        <div className="author-fields">
          <CatalogueProductFields key={record?.sku ?? 'new'} item={record} onEdit={markEdited}
            department={department} family={family || slug} variant={variant} preview={preview} />
          <section className="panel author-section" id="author-pricing">
            <header className="author-section-heading">
              <BadgePoundSterling size={19} aria-hidden="true" />
              <h2>Pack and pricing</h2>
            </header>
            <Field
              label="Sellable pack"
              name="pack"
              defaultValue={item?.pack}
              placeholder="e.g. Box of 100"
              maxLength={170}
              required
            />
            <div className="field-grid">
              <Field
                label="Gross price (£)"
                name="price"
                type="number"
                min="0"
                max="1000000"
                step="0.01"
                defaultValue={item && item.pricePence / 100}
                required
              />
              <Field
                label="VAT rate (%)"
                name="tax"
                type="number"
                min="0"
                max="100"
                step="0.01"
                defaultValue={item && item.taxBps / 100}
                required
              />
              <Field label="Product family" name="family" maxLength={100} value={family} onChange={event => setFamily(event.target.value)} />
              <Field label="Variant" name="variant" maxLength={160} value={variant} onChange={event => setVariant(event.target.value)} />
            </div>
          </section>
          <section className="panel author-section" id="author-access">
            <header className="author-section-heading">
              <ListChecks size={19} aria-hidden="true" />
              <h2>Classification and access</h2>
            </header>
            <div className="field-grid">
              <Field
                label="Manufacturer reference"
                name="manufacturerRef"
                maxLength={160}
                defaultValue={item?.manufacturerRef}
              />
              <SelectField label="Product regime" name="regime" defaultValue={item?.regime ?? 'unclassified'}>
                {Object.entries(regimes).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </SelectField>
            </div>
            <label className="check-field">
              <Checkbox name="professional" defaultChecked={item?.professional} /> Requires
              professional approval
            </label>
            <Field
              label="Required professional entitlement code"
              name="requiredEntitlement"
              maxLength={100}
              defaultValue={item?.requiredEntitlement}
            />
          </section>
        </div>
      </fieldset>
    </form>
  );
}
