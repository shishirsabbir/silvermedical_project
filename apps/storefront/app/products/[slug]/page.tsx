import type { Metadata } from 'next';
import { Fragment, type ReactNode } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Download, Package, Truck } from 'lucide-react';
import { Price } from '@silver-medical/ui/commerce';
import { Accordion, Breadcrumbs } from '@silver-medical/ui/navigation';
import { webUrl, type DescriptionNode } from '@silver-medical/contracts/catalogue-authoring';
import { catalogue, getProduct } from '../../../features/catalogue/catalogue';
import { connected, getPublishedProduct, products, productVariants } from '../../../features/connected/server';
import { CatalogueCard, ProductPhoto, PurchasePanel } from '../../../features/catalogue/product-actions';
import { BreadcrumbData, ProductData } from '../../../features/catalogue/structured-data';
import '../../../features/catalogue/catalogue.css';

type Parameters = { params: Promise<{ slug: string }> };
export const dynamic = 'force-dynamic';

function renderDescription(node: DescriptionNode): ReactNode {
  if (node.type === 'text') {
    return node.marks?.reduce<ReactNode>((content, mark) => {
      if (mark.type === 'bold') return <strong>{content}</strong>;
      if (mark.type === 'italic') return <em>{content}</em>;
      const href = mark.type === 'link' ? webUrl(mark.attrs?.href) : null;
      return href ? <a href={href}>{content}</a> : content;
    }, node.text) ?? node.text;
  }
  const children = node.content?.map((child, index) => <Fragment key={index}>{renderDescription(child)}</Fragment>);
  switch (node.type) {
    case 'doc': return children;
    case 'paragraph': return <p>{children}</p>;
    case 'heading': return node.attrs?.level === 3 ? <h3>{children}</h3> : <h2>{children}</h2>;
    case 'orderedList': return <ol start={node.attrs?.start}>{children}</ol>;
    case 'bulletList': return <ul>{children}</ul>;
    case 'listItem': return <li>{children}</li>;
    case 'hardBreak': return <br />;
    default: return null;
  }
}

function specificationText(value: unknown) {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (!value || typeof value !== 'object') return '';
  if ('decimal' in value) return [value.decimal,'unit' in value ? value.unit : ''].filter(Boolean).join(' ');
  if ('min' in value && 'max' in value && 'unit' in value) return String(value.min)+'–'+String(value.max)+' '+String(value.unit);
  return '';
}

async function productFor(params: Parameters['params']) {
  const { slug } = await params;
  return (connected() ? await getPublishedProduct(slug) : getProduct(slug)) ?? notFound();
}

export async function generateMetadata({ params }: Parameters): Promise<Metadata> {
  const product = await productFor(params);
  const title = product.name + ' · ' + product.variant;
  const url = '/products/' + product.slug;
  const images = product.image ? [{ url: product.image, alt: product.name }] : [];
  return {
    title, description: product.description, alternates: { canonical: url },
    openGraph: { title, description: product.description, url, images },
    twitter: { card: 'summary', title, description: product.description, images },
  };
}

export default async function Page({ params }: Parameters) {
  const product = await productFor(params);
  const pack = product.productData?.pack;
  const unitPrice = pack && pack.quantity > 1
    ? new Intl.NumberFormat('en-GB',{ style:'currency',currency:product.currency ?? 'GBP',maximumFractionDigits:4 }).format(product.price / pack.quantity)
    : undefined;
  const trail = [
    { label: 'Home', href: '/' }, { label: 'Catalogue', href: '/shop' },
    { label: product.category, href: '/departments/' + product.department },
    { label: product.name, href: '/products/' + product.slug },
  ];
  const local = !connected();
  const [selection,variants] = local ? [catalogue,catalogue.filter(item => product.family && item.family===product.family)] : await Promise.all([
    products(new URLSearchParams({department:product.department,limit:'6'})).then(page=>page.items),
    product.family ? productVariants(product.family) : Promise.resolve([]),
  ]);
  const similar = selection.filter(item => item.id !== product.id && item.department === product.department && (!product.family || item.family !== product.family));
  const recommendations = similar.length ? similar : selection.filter(item => item.id !== product.id && item.family !== product.family && item.stock > 0 && !item.professional);

  return <main id="main" className="cat-page cat-wrap">
    <Breadcrumbs items={trail} /><BreadcrumbData items={trail} /><ProductData product={product} />
    <div className="cat-product">
      <ProductPhoto key={product.sku} product={product} />
      <section className="cat-product-summary" aria-labelledby="product-name">
        <Link href={'/departments/' + product.department} className="cat-kicker">{product.category}</Link>
        <h1 id="product-name">{product.name}</h1>
        <p className="cat-code">SKU {product.sku}</p>
        {product.descriptionContent ? <div className="cat-description">{renderDescription(product.descriptionContent)}</div>
          : <p className="cat-lede">{product.productData?.summary || product.description}</p>}
        <div className="cat-product-price"><Price amount={product.price} currency={product.currency} caption={product.publication === 'sample' ? 'Per pack, including sample VAT' : 'Per pack, tax inclusive'} /></div>
        {variants.length > 1 && <div className="cat-variants">
          <p>Size <strong>{product.variant}</strong></p>
          <nav aria-label="Available sizes">{variants.map(item => <Link key={item.id} href={'/products/' + item.slug}
            aria-current={item.id === product.id ? 'page' : undefined}>{item.variant}</Link>)}</nav>
        </div>}
        <p className="cat-pack"><Package aria-hidden="true" size={17} />{product.pack}</p>
        {unitPrice && pack && <p className="cat-code">{unitPrice} per {pack.unit.replaceAll('-',' ')}</p>}
        <PurchasePanel key={product.id} product={product} />
        <div className="cat-ship"><Truck size={18} aria-hidden="true" /><span>Delivery options and totals at checkout.</span></div>
      </section>
    </div>
    <section className="cat-product-details" aria-labelledby="product-details">
      <div><p className="cat-kicker">Product information</p><h2 id="product-details">The details.</h2></div>
      <Accordion defaultValue="specification" items={[
        { value: 'specification', title: 'Specification and pack', content:
          <dl className="cat-spec">{[['Catalogue SKU', product.sku], ['Department', product.category], ['Pack', product.pack],
            ['Variant', product.variant], ['Manufacturer reference', product.manufacturerRef],
            ['Brand', product.productData?.brand], ['GTIN', product.productData?.gtin],
            ...(product.productData?.specifications ?? []).map(row=>[row.label,specificationText(row.value)])]
            .filter(([,value])=>Boolean(value)).map(([name,value],index)=>
              <div key={index + ':' + name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl> },
        ...(product.productData?.compatibility.length ? [{
          value:'compatibility',title:'Compatibility',content:<ul>{product.productData.compatibility.map((row,index)=>
            <li key={index + ':' + row.model}>{row.relation==='requires_adapter'?'Requires adapter: ':''}{row.model}{row.conditions?' · '+row.conditions:''}</li>)}</ul>,
        }] : []),
        { value: 'delivery', title: 'Price and delivery', content:
          <p>{local ? 'Displayed prices include illustrative VAT. Standard GB delivery is £3.95, or free on baskets of £50 or more. Express is £6.95. Checkout shows the final demo total.' : 'Checkout checks stock and calculates the delivery cost and final total for your address.'}</p> },
        { value: 'documents', title: 'Product documents', content: <div>
          {product.documents?.length ? <ul>{product.documents.map(doc=><li key={doc.id}>
            <a className="cat-download" href={doc.url} download={doc.filename}><Download size={16} aria-hidden="true"/>{doc.filename} (PDF)</a></li>)}</ul> : null}
          <p>Download the purchasing record for this SKU, pack and variant.</p>
          <a className="cat-download" href={'/products/' + product.slug + '/record'} download><Download size={16} aria-hidden="true" />Download purchasing record (TXT)</a>
        </div> },
      ]} />
    </section>
    <section className="cat-recommend" aria-labelledby="cat-more">
      <div className="cat-related-heading"><h2 id="cat-more">{similar.length ? 'More in ' + product.category.toLowerCase() : 'Explore the collection'}</h2><Link href="/shop">View catalogue</Link></div>
      <div className="cat-grid">{recommendations.slice(0, 3).map(item => <CatalogueCard product={item} key={item.id} />)}</div>
    </section>
  </main>;
}
