'use strict';

const products = (window.SilverCatalogue?.products ?? []).map((product) => ({ ...product }));
const pounds = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' });
const quantity = new Intl.NumberFormat('en-GB');
const search = document.querySelector('#search');
const departmentFilter = document.querySelector('#department-filter');
const statusFilter = document.querySelector('#status-filter');
const departmentList = document.querySelector('#department-list');
const familyList = document.querySelector('#family-list');
const familyToggle = document.querySelector('#toggle-families');
const resetFilters = document.querySelector('#reset-filters');
const countLabel = document.querySelector('#result-count');
const columnHeadings = document.querySelector('#column-headings');
const emptyState = document.querySelector('#empty-state');
const addProduct = document.querySelector('#add-product');
const feedback = document.querySelector('#feedback');
const dialog = document.querySelector('#product-dialog');
const form = document.querySelector('#product-form');
const dialogTitle = document.querySelector('#dialog-title');
const familyOptions = document.querySelector('#family-options');
const fields = form.elements;
const requiredTextFields = ['name', 'sku', 'family', 'pack'];

const categories = [...new Set(products.map((product) => product.category))].sort();
const categoryOptions = categories.map((category) => `<option>${escapeText(category)}</option>`).join('');
departmentFilter.innerHTML = `<option value="">All departments</option>${categoryOptions}`;
fields.category.innerHTML = categoryOptions;

const openFamilies = new Set();
let editingSku = null;
let formTrigger = null;
let feedbackTimeout;

function escapeText(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value ?? '').replace(/[&<>"']/g, (character) => entities[character]);
}

function groupByFamily(records) {
  const families = new Map();
  for (const product of records) {
    const key = JSON.stringify([product.category, product.family]);
    if (!families.has(key)) {
      families.set(key, { key, name: product.family, category: product.category, variants: [] });
    }
    families.get(key).variants.push(product);
  }
  return [...families.values()].sort((left, right) => right.variants.length - left.variants.length || left.name.localeCompare(right.name, 'en-GB'));
}

function renderDepartments() {
  const counts = new Map(categories.map((category) => [category, 0]));
  for (const product of products) {
    counts.set(product.category, (counts.get(product.category) ?? 0) + 1);
  }
  departmentList.innerHTML = [['', products.length], ...counts].map(([category, count]) => `
    <li><button class="department-button" type="button" data-category="${escapeText(category)}" aria-pressed="${departmentFilter.value === category}">
      <span>${escapeText(category || 'All departments')}</span><span class="department-count" aria-label="${count} SKUs">${count}</span>
    </button></li>`).join('');
}

function filterProducts() {
  const tokens = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return products.filter((product) => {
    const searchTerms = [product.name, product.sku, product.family, product.variant, product.pack, product.category].join(' ').toLowerCase();
    return (!departmentFilter.value || product.category === departmentFilter.value)
      && (!statusFilter.value || product.status === statusFilter.value)
      && tokens.every((token) => searchTerms.includes(token));
  });
}

function variantMarkup(product) {
  const statusClass = { Draft: 'publication-draft', 'On hold': 'publication-on-hold' }[product.status] ?? '';
  const label = product.variant || product.name;
  const stockText = product.stock ? `${quantity.format(product.stock)} available` : 'Out of stock';

  return `<tr role="row">
    <td role="cell">
      <span class="variant-name">${escapeText(label)}</span>
      <span class="variant-meta"><span class="variant-sku">${escapeText(product.sku)}</span> · ${escapeText(product.pack)}</span>
    </td>
    <td role="cell" data-label="Price">${pounds.format(product.price)}</td>
    <td role="cell" data-label="Stock" class="${product.stock ? '' : 'variant-zero'}">${stockText}</td>
    <td role="cell" data-label="Status"><span class="publication ${statusClass}">${escapeText(product.status)}</span></td>
    <td role="cell"><button type="button" class="text-action" data-edit="${escapeText(product.sku)}" aria-label="Edit ${escapeText(product.sku)}">Edit</button></td>
  </tr>`;
}

function familyMarkup(family, open) {
  const skuCount = family.variants.length;
  const outOfStock = family.variants.filter((product) => product.stock === 0).length;
  const familyDescription = `${skuCount} ${skuCount === 1 ? 'SKU' : 'SKUs'}`;
  const image = family.variants.find((product) => product.image)?.image;
  const photo = image
    ? `<img src="${escapeText(image)}" alt="" width="49" height="49" loading="lazy">`
    : escapeText(family.name.split(' ').slice(0, 2).map((word) => word[0]).join('').toUpperCase());

  return `<details class="family" data-key="${escapeText(family.key)}" ${open ? 'open' : ''}>
    <summary class="family-grid">
      <span class="family-summary">
        <span class="family-photo" aria-hidden="true">${photo}</span>
        <span><span class="family-name">${escapeText(family.name)}</span><span class="family-category">${escapeText(family.category)}<span class="mobile-count"> · ${familyDescription}${outOfStock ? ` · ${outOfStock} out of stock` : ''}</span></span></span>
      </span>
      <span class="variant-count" aria-label="${familyDescription}">${skuCount}</span>
      <span class="family-stock ${outOfStock ? 'stock-warning' : ''}"><span class="stock-dot" aria-hidden="true"></span>${outOfStock ? `${outOfStock} out of stock` : 'All in stock'}</span>
      <span class="family-indicator" aria-hidden="true"><i class="chevron"></i></span>
    </summary>
    <div class="variant-list">
      <table class="variants" role="table" aria-label="${escapeText(family.name)} variants">
        <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Variant / SKU</th><th scope="col" role="columnheader">Price</th><th scope="col" role="columnheader">Stock</th><th scope="col" role="columnheader">Status</th><th scope="col" role="columnheader">Action</th></tr></thead>
        <tbody role="rowgroup">${family.variants.map(variantMarkup).join('')}</tbody>
      </table>
    </div>
  </details>`;
}

function hasFilters() {
  return Boolean(search.value.trim() || statusFilter.value || departmentFilter.value);
}

function syncExpandButton() {
  familyToggle.textContent = familyList.children.length && !familyList.querySelector('.family:not([open])') ? 'Collapse all' : 'Expand all';
}

function renderCatalogue({ openFiltered = false } = {}) {
  const matches = filterProducts();
  const families = groupByFamily(matches);
  familyList.innerHTML = families.map((family) => familyMarkup(family, openFiltered || openFamilies.has(family.key))).join('');
  countLabel.textContent = `${families.length} ${families.length === 1 ? 'family' : 'families'} · ${matches.length} ${matches.length === 1 ? 'SKU' : 'SKUs'}`;
  emptyState.hidden = families.length > 0;
  columnHeadings.hidden = families.length === 0;
  familyToggle.hidden = families.length === 0;
  syncExpandButton();
}

function handleFilters() {
  renderCatalogue({ openFiltered: hasFilters() });
}

function syncDepartments() {
  for (const control of departmentList.querySelectorAll('[data-category]')) {
    control.setAttribute('aria-pressed', String(control.dataset.category === departmentFilter.value));
  }
}

function openProductForm(product, trigger) {
  editingSku = product?.sku ?? null;
  formTrigger = trigger;
  form.reset();
  for (const field of requiredTextFields) fields[field].setCustomValidity('');
  dialogTitle.textContent = product ? 'Edit variant' : 'Add product';
  familyOptions.innerHTML = [...new Set(products.map((record) => record.family))].sort()
    .map((name) => `<option value="${escapeText(name)}"></option>`).join('');
  fields.category.value = product?.category ?? (departmentFilter.value || categories[0] || '');
  if (product) {
    for (const field of ['name', 'sku', 'family', 'variant', 'pack', 'price', 'stock', 'status']) {
      fields[field].value = product[field] ?? '';
    }
  }
  dialog.showModal();
}

search.addEventListener('input', handleFilters);
statusFilter.addEventListener('change', handleFilters);
departmentFilter.addEventListener('change', () => {
  syncDepartments();
  handleFilters();
});
departmentList.addEventListener('click', (event) => {
  const button = event.target.closest('[data-category]');
  if (button) {
    departmentFilter.value = button.dataset.category;
    syncDepartments();
    handleFilters();
  }
});

familyList.addEventListener('toggle', (event) => {
  if (!hasFilters()) {
    const family = event.target;
    if (family.open) openFamilies.add(family.dataset.key);
    else openFamilies.delete(family.dataset.key);
  }
  syncExpandButton();
}, true);

familyToggle.addEventListener('click', () => {
  const shouldOpen = Boolean(familyList.querySelector('.family:not([open])'));
  for (const family of familyList.children) family.open = shouldOpen;
  syncExpandButton();
});

resetFilters.addEventListener('click', () => {
  search.value = '';
  statusFilter.value = '';
  departmentFilter.value = '';
  syncDepartments();
  handleFilters();
  search.focus();
});

familyList.addEventListener('click', (event) => {
  const button = event.target.closest('[data-edit]');
  if (button) openProductForm(products.find((product) => product.sku === button.dataset.edit), button);
});

addProduct.addEventListener('click', () => openProductForm(null, addProduct));
for (const close of form.querySelectorAll('[data-close-dialog]')) close.addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => (formTrigger?.isConnected ? formTrigger : addProduct).focus());
for (const field of requiredTextFields) {
  fields[field].addEventListener('input', () => fields[field].setCustomValidity(''));
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const values = new FormData(form);
  const product = Object.fromEntries([...values].map(([field, value]) => [field, value.trim()]));
  const missingField = requiredTextFields.find((field) => !product[field]);
  if (missingField) {
    fields[missingField].setCustomValidity('Enter a value.');
    fields[missingField].reportValidity();
    return;
  }
  if (products.some((record) => record.sku !== editingSku && record.sku.toLowerCase() === product.sku.toLowerCase())) {
    fields.sku.setCustomValidity('This SKU is already in the catalogue.');
    fields.sku.reportValidity();
    return;
  }

  const existing = products.find((record) => record.sku === editingSku);
  product.price = Number(product.price);
  product.stock = Number(product.stock);
  product.image = existing?.image ?? '';
  if (existing) Object.assign(existing, product);
  else products.unshift(product);

  openFamilies.add(JSON.stringify([product.category, product.family]));
  renderDepartments();
  handleFilters();
  formTrigger = [...familyList.querySelectorAll('[data-edit]')].find((button) => button.dataset.edit === product.sku) ?? addProduct;
  dialog.close();
  clearTimeout(feedbackTimeout);
  feedback.textContent = `${product.sku} saved in this preview.`;
  feedbackTimeout = setTimeout(() => { feedback.textContent = ''; }, 4500);
});

const [firstFamily] = groupByFamily(products);
if (firstFamily) openFamilies.add(firstFamily.key);
renderDepartments();
renderCatalogue();
