(() => {
  'use strict';
  const byId = (id) => document.getElementById(id);
  const money = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' });
  const dateFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, char =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const photoBase = '../../../assets/catalogue/photo-demo/';
  const products = [
    ['SMH000011', 'Acoustic stethoscope', 'Human', 'Each · Blue', 24.5, 28, 'Approved', 'blue-acoustic-stethoscope'],
    ['SMH000019', 'Violet nitrile examination gloves', 'Human', 'Box of 100 · Medium', 6.45, 3, 'Approved', 'violet-disposable-nitrile-gloves'],
    ['SMD000025', 'Metal mouth mirror', 'Dental', 'Each · No. 4', 3.85, 18, 'Approved', 'metal-mouth-mirror'],
    ['SMV000036', 'Transparent pet recovery collar', 'Veterinary', 'Each · 20 cm', 7.95, 0, 'On hold', 'transparent-pet-recovery-collar'],
    ['SMH000041', 'Rolled gauze bandage', 'Human', 'Each · 7.5 cm', 1.15, 0, 'Draft', 'rolled-gauze-bandage'],
    ['SMH000057', 'Wrist digital blood pressure monitor', 'Human', 'Each · Wrist cuff', 36.9, 0, 'Draft', 'wrist-digital-blood-pressure-monitor'],
    ['SMH000064', 'Manual wheelchair', 'Human', 'Each · 45 cm', 189, 3, 'Approved', 'manual-wheelchair'],
    ['SMD000080', 'Dental floss dispenser', 'Dental', 'Pack of 6 · 25 m', 12.25, 15, 'Draft', 'dental-floss-dispenser'],
  ].map(([sku, name, department, pack, price, stock, status, photo]) => ({ sku, name, department, pack, price, stock, status, photo }));

  const operationalQueues = [
    { id: 'orders', label: 'Orders waiting to ship', items: [['SM-31429', 'Standard delivery'], ['SM-31436', 'Express delivery']] },
    { id: 'stock', label: 'Stock exceptions', items: [['Lot NTR-2210', 'Violet nitrile examination gloves · Quarantined']] },
    { id: 'professionals', label: 'Professional reviews', items: [['Harbour Dental Practice', 'Application awaiting review']] },
    { id: 'refunds', label: 'Pending refunds', items: [['SM-31402', '£16.25 pending'], ['SM-31371', '£43.50 pending']] },
    { id: 'payments', label: 'Payments to check', items: [['SM-31408', 'Awaiting payment confirmation']] },
    { id: 'mail', label: 'Failed service emails', items: [] },
  ];

  const rates = [
    { id: 'gb-standard', destination: 'Great Britain', service: 'Standard', fee: 3.95, threshold: 50, vat: 20, enabled: true, configured: true },
    { id: 'gb-express', destination: 'Great Britain', service: 'Express', fee: 7.95, threshold: null, vat: 20, enabled: true, configured: true },
    { id: 'ni-standard', destination: 'Northern Ireland', service: 'Standard', fee: 0, threshold: null, vat: 20, enabled: false, configured: false },
    { id: 'ni-express', destination: 'Northern Ireland', service: 'Express', fee: 0, threshold: null, vat: 20, enabled: false, configured: false },
  ];
  const history = [];
  const catalogue = { query: '', department: '', status: '', page: 0, size: 4, sort: '', direction: 1 };
  const dialog = byId('dialog');
  const dialogBody = byId('dialog-body');
  let applyDialog = null;

  function badge(status) {
    return `<span class="state" data-state="${escapeHtml(status)}">${escapeHtml(status)}</span>`;
  }

  function showDialog(title, content, submitLabel, apply) {
    byId('dialog-title').textContent = title;
    dialogBody.innerHTML = content;
    byId('dialog-actions').hidden = !submitLabel;
    byId('dialog-submit').textContent = submitLabel || '';
    applyDialog = apply;
    if (!dialog.open) dialog.showModal();
    dialogBody.querySelector('input,select,textarea,button')?.focus();
  }

  function input(label, name, value, type = 'text', attributes = '') {
    return `<label>${label}<input type="${type}" name="${name}" value="${escapeHtml(value)}" ${attributes}></label>`;
  }

  function recordButton(label, detail, attributes) {
    return `<li><button type="button" ${attributes}><span><b>${escapeHtml(label)}</b><small>${escapeHtml(detail)}</small></span><span class="arrow" aria-hidden="true">→</span></button></li>`;
  }

  function renderQueues() {
    const drafts = products.filter(product => product.status === 'Draft');
    const itemMarkup = drafts.map(product => recordButton(product.name, product.sku + ' · ' + product.pack, `data-edit="${escapeHtml(product.sku)}"`)).join('');
    const draftQueue = `<section class="panel queue"><header><h3><span>${drafts.length}</span>Catalogue drafts</h3><a class="button" href="#catalogue?status=Draft">View queue</a></header>
      ${itemMarkup ? `<ul class="record-list">${itemMarkup}</ul>` : '<p>Nothing needs attention.</p>'}</section>`;
    byId('queue-list').innerHTML = draftQueue + operationalQueues.map(queue =>
      `<section class="panel queue"><header><h3><span>${queue.items.length}</span>${queue.label}</h3>
        <button class="button" data-queue="${queue.id}">View queue</button></header>
        ${queue.items.length ? `<ul class="record-list">${queue.items.map(([label, detail], index) => recordButton(label, detail, `data-queue="${queue.id}" data-record="${index}"`)).join('')}</ul>` : '<p>Nothing needs attention.</p>'}</section>`
    ).join('');
  }

  function renderCatalogue() {
    const { query, department, status, size, sort, direction } = catalogue;
    const term = query.trim().toLowerCase();
    const matching = products.filter(product =>
      (!department || product.department === department) && (!status || product.status === status) &&
      (!term || (product.name + ' ' + product.sku).toLowerCase().includes(term)));
    if (sort) matching.sort((a, b) => direction * (sort === 'name' ? a.name.localeCompare(b.name) : a[sort] - b[sort]));
    const pages = Math.max(1, Math.ceil(matching.length / size));
    catalogue.page = Math.min(catalogue.page, pages - 1);
    const start = size * catalogue.page;
    const rows = matching.slice(start, start + size);
    byId('query').value = query;
    byId('department').value = department;
    byId('status').value = status;
    byId('page-size').value = size;
    byId('clear-filters').disabled = !(query || department || status);
    byId('product-rows').innerHTML = rows.length ? rows.map(product => `
      <tr>
        <td><span class="identity">${product.photo ? `<img src="${photoBase}${product.photo}.webp" width="41" height="41" alt="">` : '<span class="no-image" aria-hidden="true">—</span>'}
          <span><strong>${escapeHtml(product.name)}</strong><small><code>${escapeHtml(product.sku)}</code> · ${escapeHtml(product.pack)}</small></span></span></td>
        <td class="money">${money.format(product.price)}</td>
        <td><strong>${product.stock}</strong><small>${product.stock === 0 ? 'Out of stock' : product.stock <= 5 ? 'Low stock' : 'In stock'}</small></td>
        <td>${badge(product.status)}</td>
        <td><div class="actions"><button class="button" data-edit="${escapeHtml(product.sku)}">Edit</button><button class="button" aria-label="More actions for ${escapeHtml(product.sku)}" data-more="${escapeHtml(product.sku)}">⋯</button></div></td>
      </tr>`).join('') : '<tr><td colspan="5"><p class="muted">No products match these filters.</p></td></tr>';
    byId('catalogue-count').textContent = matching.length
      ? `Showing ${start + 1}–${start + rows.length} of ${matching.length} products`
      : '0 products';
    byId('catalogue-page').textContent = `Page ${catalogue.page + 1} of ${pages}`;
    byId('previous').disabled = catalogue.page <= 0;
    byId('next').disabled = catalogue.page + 1 >= pages;
    for (const button of document.querySelectorAll('[data-sort]')) {
      button.parentElement.removeAttribute('aria-sort');
      if (button.dataset.sort === sort) button.parentElement.setAttribute('aria-sort', direction === 1 ? 'ascending' : 'descending');
    }
  }

  function editProduct(product) {
    const title = product ? 'Edit product' : 'Add product';
    showDialog(title, `
      ${input('Product name', 'name', product?.name, 'text', 'required maxlength="150"')}
      ${input('Pack', 'pack', product?.pack, 'text', 'required maxlength="90"')}
      ${input('Price (£)', 'price', product?.price, 'number', 'required min="0" step=".01"')}`,
    product ? 'Save changes' : 'Save draft', values => {
      const fields = { name: values.get('name').trim(), pack: values.get('pack').trim(), price: Number(values.get('price')) };
      if (product) Object.assign(product, fields);
      else {
        const sku = 'SMH' + String(100 + products.length).padStart(6, '0');
        products.unshift({ ...fields, sku, department: 'Human', stock: 0, status: 'Draft' });
        Object.assign(catalogue, { page: 0, query: sku, status: '', department: '' });
      }
      renderCatalogue();
      renderQueues();
    });
  }

  function rateState(rate) {
    return rate.configured ? rate.enabled ? 'Enabled' : 'Disabled' : 'Unconfigured';
  }

  function renderDelivery() {
    byId('delivery-groups').innerHTML = ['Great Britain', 'Northern Ireland'].map(destination => `
      <section class="panel delivery-panel">
        <h2>${destination}</h2>
        <div class="table-wrap">
          <table aria-label="${destination} delivery rates"><thead><tr><th scope="col">Service</th><th scope="col">Availability</th><th scope="col">Gross fee</th><th scope="col">Free from</th><th scope="col">VAT</th><th scope="col">Action</th></tr></thead>
          <tbody>${rates.filter(rate => rate.destination === destination).map(rate => `<tr>
            <td><span class="rate-name">${rate.service}</span></td><td>${badge(rateState(rate))}</td>
            <td class="money">${rate.configured ? money.format(rate.fee) : '—'}</td>
            <td class="money">${rate.configured && rate.threshold !== null ? money.format(rate.threshold) : '—'}</td>
            <td>${rate.configured ? rate.vat + '%' : '—'}</td>
            <td><button class="button ${rate.configured ? '' : 'primary'}" aria-label="${rate.configured ? 'Review rate' : 'Set up rate'} for ${rate.destination}, ${rate.service}" data-rate="${rate.id}">${rate.configured ? 'Review rate' : 'Set up rate'}</button></td>
          </tr>`).join('')}</tbody></table>
        </div>
      </section>`).join('');
    byId('history-records').innerHTML = history.length
      ? `<ul class="record-list">${history.map((entry, index) => recordButton(entry.after.destination + ' · ' + entry.after.service,
          entry.author + ' · ' + dateFormat.format(entry.date), `data-review="${index}"`)).join('')}</ul>`
      : '<p class="muted">No delivery reviews recorded yet.</p>';
  }

  function editRate(rate) {
    const title = (rate.configured ? 'Review ' : 'Set up ') + rate.destination + ' ' + rate.service.toLowerCase() + ' delivery';
    showDialog(title, `
      <label class="checkbox"><input type="checkbox" name="enabled" ${rate.enabled ? 'checked' : ''}>Available at checkout</label>
      ${input('Gross delivery fee (£)', 'fee', rate.fee, 'number', 'required min="0" step=".01"')}
      ${input('Free delivery threshold (£)', 'threshold', rate.threshold, 'number', 'min="0" step=".01"')}
      ${input('Delivery VAT rate (%)', 'vat', rate.vat, 'number', 'required min="0" max="100" step=".01"')}
      <label>Review reason<textarea name="reason" rows="3" required maxlength="400"></textarea></label>`,
    'Save reviewed policy', values => {
      const before = { ...rate };
      Object.assign(rate, {
        configured: true,
        enabled: values.has('enabled'),
        fee: Number(values.get('fee')),
        threshold: values.get('threshold') === '' ? null : Number(values.get('threshold')),
        vat: Number(values.get('vat')),
      });
      history.unshift({ date: Date.now(), author: 'WorkSpace administrator', before, after: { ...rate }, reason: values.get('reason') });
      renderDelivery();
    });
  }

  function rateDescription(rate) {
    if (!rate.configured) return 'Unconfigured';
    return rateState(rate) + ' · ' + money.format(rate.fee) + ' · ' + rate.vat + '% VAT' +
      (rate.threshold === null ? '' : ' · Free from ' + money.format(rate.threshold));
  }

  function navigate() {
    const [route, search] = location.hash.slice(1).split('?');
    if (route === 'workspace-main') return;
    const view = ['overview', 'catalogue', 'delivery'].includes(route) ? route : 'overview';
    const labels = { overview: 'Overview', catalogue: 'Product catalogue', delivery: 'Settings / Delivery' };
    byId('breadcrumbs').textContent = 'WorkSpace / ' + labels[view];
    for (const [key, label] of Object.entries(labels)) {
      byId(key + '-view').hidden = key !== view;
      const link = document.querySelector(`[data-tab="${key}"]`);
      if (key === view) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
      if (key === view) document.title = label + ' · WorkSpace design preview';
    }
    if (view === 'catalogue') {
      const params = new URLSearchParams(search);
      if (params.has('status')) Object.assign(catalogue, { status: params.get('status'), department: '', query: '', page: 0 });
      renderCatalogue();
    }
  }

  function openSearch() {
    showDialog('Search WorkSpace', `<label>Search records<input type="search" id="global-search" placeholder="Product, SKU, order reference or lot"></label><div id="search-results"></div>`);
    dialogBody.querySelector('input').addEventListener('input', event => {
      const term = event.target.value.trim().toLowerCase();
      if (term.length < 2) {
        byId('search-results').textContent = '';
        return;
      }
      const productMatches = products.filter(product => (product.name + ' ' + product.sku).toLowerCase().includes(term))
        .map(product => recordButton(product.name, product.sku, `data-edit="${escapeHtml(product.sku)}"`));
      const opsMatches = operationalQueues.flatMap(queue => queue.items.flatMap(([label, detail], index) =>
        (label + ' ' + detail).toLowerCase().includes(term) ? [recordButton(label, detail, `data-queue="${queue.id}" data-record="${index}"`)] : []));
      const matches = [...productMatches, ...opsMatches];
      byId('search-results').innerHTML = matches.length
        ? '<ul class="record-list">' + matches.join('') + '</ul>'
        : '<p role="status">No matching records.</p>';
    });
  }

  function openQueue(id, index) {
    const queue = operationalQueues.find(entry => entry.id === id);
    if (index !== undefined) {
      const [label, detail] = queue.items[index];
      showDialog(label, `<p class="dialog-note">${escapeHtml(detail)}</p>`);
      return;
    }
    const markup = queue.items.map(([label, detail], position) => recordButton(label, detail, `data-queue="${id}" data-record="${position}"`));
    showDialog(queue.label, markup.length ? '<ul class="record-list">' + markup.join('') + '</ul>' : '<p class="dialog-note">Nothing needs attention.</p>');
  }

  function productAction(action, product) {
    if (action === 'images') {
      showDialog('Product images', product.photo
        ? `<img class="dialog-photo" src="${photoBase}${product.photo}.webp" alt="${escapeHtml(product.name)}">`
        : '<p class="dialog-note">No image has been added.</p>');
      return;
    }
    if (action === 'stock') {
      showDialog('Stock register', `<p class="dialog-note">${escapeHtml(product.sku)} · ${product.stock} units in stock</p>`);
      return;
    }
    const states = ['Approved', 'Draft', 'On hold'];
    showDialog('Review publication status', `
      <p class="dialog-note">${escapeHtml(product.name)} · ${escapeHtml(product.sku)}</p>
      <label>Publication status<select name="status">${states.map(state =>
        `<option${state === product.status ? ' selected' : ''}>${state}</option>`).join('')}</select></label>
      <label>Review reason<textarea name="reason" rows="3" required></textarea></label>`, 'Record decision', values => {
        product.status = values.get('status');
        renderCatalogue();
        renderQueues();
      });
  }

  const update = (key, value) => {
    catalogue[key] = value;
    catalogue.page = 0;
    renderCatalogue();
  };
  byId('query').addEventListener('input', event => update('query', event.target.value));
  byId('department').addEventListener('change', event => update('department', event.target.value));
  byId('status').addEventListener('change', event => update('status', event.target.value));
  byId('page-size').addEventListener('change', event => update('size', Number(event.target.value)));
  byId('clear-filters').addEventListener('click', () => {
    Object.assign(catalogue, { query: '', status: '', department: '', page: 0 });
    renderCatalogue();
    byId('query').focus();
  });
  byId('previous').addEventListener('click', () => { catalogue.page -= 1; renderCatalogue(); });
  byId('next').addEventListener('click', () => { catalogue.page += 1; renderCatalogue(); });
  byId('new-product').addEventListener('click', () => editProduct());
  byId('import-products').addEventListener('click', () =>
    showDialog('Import catalogue CSV', '<label>Catalogue CSV<input type="file" name="csv" accept=".csv,text/csv" required></label>',
      'Preview file', values => {
        const filename = values.get('csv').name;
        byId('catalogue-count').textContent = 'Selected ' + filename;
      }));
  byId('open-search').addEventListener('click', openSearch);
  byId('refresh-queues').addEventListener('click', () => {
    renderQueues();
    byId('queue-feedback').textContent = 'Queues refreshed.';
  });
  byId('jump-history').addEventListener('click', () => byId('delivery-history').focus());
  byId('close-dialog').addEventListener('click', () => dialog.close());
  byId('cancel-dialog').addEventListener('click', () => dialog.close());
  byId('dialog-form').addEventListener('submit', event => {
    event.preventDefault();
    applyDialog?.(new FormData(event.target));
    dialog.close();
  });
  document.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const { sort, edit, more, rate, review, queue, record, action, sku } = button.dataset;
    if (sort) {
      catalogue.direction = catalogue.sort === sort ? -catalogue.direction : 1;
      update('sort', sort);
    }
    if (edit) editProduct(products.find(product => product.sku === edit));
    if (more) {
      const product = products.find(product => product.sku === more);
      const actions = [['images', 'Product images'], ['review', 'Review publication status'], ['stock', 'View stock register']];
      showDialog('Product actions', `<p class="dialog-note">${escapeHtml(product.name)} · ${escapeHtml(product.sku)}</p>
        <ul class="record-list">${actions.map(([key, label]) => recordButton(label, '', `data-action="${key}" data-sku="${escapeHtml(product.sku)}"`)).join('')}</ul>`);
    }
    if (action) productAction(action, products.find(product => product.sku === sku));
    if (rate) editRate(rates.find(entry => entry.id === rate));
    if (review !== undefined) {
      const entry = history[review];
      showDialog('Delivery review', `<div class="review-diff">
        <b>Previous policy</b><p>${rateDescription(entry.before)}</p><b>Reviewed policy</b><p>${rateDescription(entry.after)}</p>
        <b>Reason</b><p>${escapeHtml(entry.reason)}</p></div>`);
    }
    if (queue) openQueue(queue, record);
  });

  renderQueues();
  renderCatalogue();
  renderDelivery();
  navigate();
  window.addEventListener('hashchange', navigate);
})();
