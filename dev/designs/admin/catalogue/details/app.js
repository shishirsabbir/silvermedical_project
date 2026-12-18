(() => {
  "use strict";

  const products = (window.SilverCatalogue?.products ?? []).map(product => ({ ...product }));
  const currency = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });
  const integer = new Intl.NumberFormat("en-GB");
  const pageSize = 8;
  const price = value => currency.format(value);
  const count = value => integer.format(value);
  const query = document.getElementById("query");
  const status = document.getElementById("status");
  const tableBody = document.getElementById("products");
  const details = document.getElementById("details");
  const detailContent = document.getElementById("details-content");
  const closeDetails = document.getElementById("close-details");
  const previous = document.getElementById("prev");
  const next = document.getElementById("next");
  const dialog = document.getElementById("action-dialog");
  const actionTitle = document.getElementById("action-title");
  const actionContent = document.getElementById("action-content");
  const toast = document.getElementById("toast");
  const narrowScreen = matchMedia("(max-width: 860px)");
  let visibleProducts = [];
  let selectedSku = products[0]?.sku ?? null;
  let page = 1;
  let lastAction;
  let toastTimer;

  function escapeHtml(value) {
    const characters = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
    return String(value ?? "").replace(/[&<>"']/g, character => characters[character]);
  }

  function icon(name) {
    return `<svg aria-hidden="true"><use href="#${name}"></use></svg>`;
  }

  function actionButton(action, label, symbol, primary = false) {
    return `<button class="button${primary ? " primary" : ""}" type="button" data-action="${action}">
      ${icon(symbol)}${label}
    </button>`;
  }

  function badge(value) {
    const theme = { Approved: "approved", Draft: "draft", "On hold": "on-hold" }[value] ?? "draft";
    return `<span class="badge badge-${theme}">${escapeHtml(value)}</span>`;
  }

  function stockLabel(stock) {
    if (stock === 0) return { text: "Out of stock", tone: "stock-out" };
    if (stock <= 5) return { text: "Low stock", tone: "stock-low" };
    return { text: "Available", tone: "" };
  }

  function imageInside(product, lazy) {
    if (!product.image) return icon("image");
    const alt = lazy ? "" : product.name;
    return `<img src="${escapeHtml(product.image)}" alt="${escapeHtml(alt)}"${lazy ? ' loading="lazy"' : ""}>`;
  }

  function imageFallbacks(scope) {
    for (const image of scope.querySelectorAll("img")) {
      image.addEventListener("error", () => {
        image.insertAdjacentHTML("afterend", icon("image"));
        image.remove();
      }, { once: true });
    }
  }

  function row(product) {
    const selected = product.sku === selectedSku;
    const stock = stockLabel(product.stock);
    return `<tr data-sku="${escapeHtml(product.sku)}"${selected ? ' class="is-selected"' : ""}>
      <td>
        <button type="button" class="product-link" aria-controls="details" aria-pressed="${selected}">
          <span class="thumbnail">${imageInside(product, true)}</span>
          <span class="product-text">
            <span class="product-name">${escapeHtml(product.name)}</span>
            <span class="product-meta">
              <span class="product-sku">${escapeHtml(product.sku)}</span>
              ${product.variant ? `<span><span aria-hidden="true">· </span>${escapeHtml(product.variant)}</span>` : ""}
            </span>
          </span>
        </button>
      </td>
      <td class="price-cell numeric">${price(product.price)}</td>
      <td class="stock-cell stock-column numeric">
        <span class="stock-amount">${count(product.stock)}</span>
        <span class="stock-state ${stock.tone}">${stock.text}</span>
      </td>
      <td class="status-column">${badge(product.status)}</td>
      <td class="indicator">${icon("right")}</td>
    </tr>`;
  }

  function selectedProduct() {
    return products.find(product => product.sku === selectedSku);
  }

  function field(label, value, className = "") {
    return `<div><dt>${label}</dt><dd class="${className}">${escapeHtml(value || "—")}</dd></div>`;
  }

  function showDetails() {
    const product = selectedProduct();
    closeDetails.hidden = !product;
    if (!product) {
      detailContent.innerHTML = `<div class="details-placeholder">${icon("layers")}
        <strong>No product selected</strong>
        <p class="muted">Select a product to view its details and actions.</p>
      </div>`;
      return;
    }
    const stock = stockLabel(product.stock);
    detailContent.innerHTML = `<div class="details-content">
      <div class="details-photo">${imageInside(product, false)}</div>
      <div class="detail-name">
        <h3>${escapeHtml(product.name)}</h3>${badge(product.status)}
      </div>
      <dl class="details-values">
        ${field("SKU", product.sku, "sku")}
        ${field("Category", product.category)}
        ${field("Pack", product.pack)}
        ${product.variant ? field("Variant", product.variant) : ""}
      </dl>
      <dl class="metrics">
        <div><dt>Selling price</dt><dd>${price(product.price)}</dd></div>
        <div><dt>Stock on hand</dt><dd>${count(product.stock)} <small class="${stock.tone}">${stock.text}</small></dd></div>
      </dl>
      <div class="details-actions">
        ${actionButton("edit", "Edit product", "edit", true)}
        ${actionButton("receive", "Receive stock", "box")}
        <div class="other-actions">
          ${actionButton("images", "Images", "image")}
          ${actionButton("review", "Review", "review")}
          ${actionButton("files", "Files", "files")}
        </div>
      </div>
    </div>`;
    imageFallbacks(detailContent);
  }

  function select(sku, moveToPane = false) {
    selectedSku = sku;
    for (const rowElement of tableBody.rows) {
      const active = rowElement.dataset.sku === selectedSku;
      rowElement.classList.toggle("is-selected", active);
      rowElement.querySelector(".product-link").setAttribute("aria-pressed", active);
    }
    showDetails();
    if (moveToPane && narrowScreen.matches) {
      details.focus({ preventScroll: true });
      details.scrollIntoView({ block: "start" });
    }
  }

  function render(preferSelection = true) {
    const terms = query.value.trim().toLocaleLowerCase("en-GB").split(/\s+/);
    visibleProducts = products.filter(product => {
      if (status.value && status.value !== product.status) return false;
      const searchable = `${product.name} ${product.sku}`.toLocaleLowerCase("en-GB");
      return terms.every(term => searchable.includes(term));
    });
    const total = visibleProducts.length;
    const pageTotal = Math.max(1, Math.ceil(total / pageSize));
    page = Math.min(page, pageTotal);
    const first = (page - 1) * pageSize;
    const pageProducts = visibleProducts.slice(first, first + pageSize);
    if (preferSelection && selectedSku && !pageProducts.some(product => product.sku === selectedSku)) {
      selectedSku = pageProducts[0]?.sku ?? null;
    }
    tableBody.innerHTML = pageProducts.map(row).join("");
    imageFallbacks(tableBody);
    document.getElementById("empty").hidden = Boolean(total);
    document.getElementById("results-count").textContent = `${count(total)} ${total === 1 ? "product" : "products"}`;
    document.getElementById("page-range").textContent = total
      ? `Showing ${count(first + 1)}–${count(first + pageProducts.length)} of ${count(total)}`
      : "Showing 0 products";
    document.getElementById("page-number").textContent = `${page} / ${pageTotal}`;
    previous.disabled = page === 1;
    next.disabled = page === pageTotal;
    showDetails();
  }

  function resetFilters() {
    query.value = "";
    status.value = "";
    page = 1;
    render();
  }

  function notify(message) {
    window.clearTimeout(toastTimer);
    toast.textContent = message;
    toastTimer = window.setTimeout(() => { toast.textContent = ""; }, 4500);
  }

  function renderForm(fields, submitLabel) {
    return `<form class="action-form">
      ${fields}
      <button class="button primary" type="submit">${submitLabel}</button>
    </form>`;
  }

  function updateViewedProduct(message) {
    dialog.close();
    render();
    notify(message);
  }

  function openAction(action, trigger) {
    const product = selectedProduct();
    if (!product && action !== "add" && action !== "import") return;

    lastAction = { action, trigger };
    let submit;
    let content;
    switch (action) {
      case "edit":
        actionTitle.textContent = "Edit product";
        content = renderForm(`
          <label>Product name<input name="name" value="${escapeHtml(product.name)}" maxlength="120" pattern=".*\\S.*" required></label>
          <label>Price (£)<input name="price" type="number" value="${Number(product.price).toFixed(2)}" min="0" max="999999" step="0.01" required></label>
        `, "Save product");
        submit = fields => {
          product.name = fields.get("name").trim();
          product.price = Number(fields.get("price"));
          updateViewedProduct(`${product.sku} updated in this mockup.`);
        };
        break;
      case "receive":
        actionTitle.textContent = "Receive stock";
        content = `<p class="muted">${escapeHtml(product.name)} · ${escapeHtml(product.sku)}</p>` + renderForm(
          '<label>Quantity received<input name="quantity" type="number" min="1" max="99999" step="1" required></label>',
          "Add to stock",
        );
        submit = fields => {
          const quantity = Number(fields.get("quantity"));
          product.stock += quantity;
          updateViewedProduct(`Added ${count(quantity)} to ${product.sku} in this mockup.`);
        };
        break;
      case "review":
        actionTitle.textContent = "Review publication status";
        content = `<p class="muted">${escapeHtml(product.name)} · ${escapeHtml(product.sku)}</p>` + renderForm(`
          <div class="action-field">
            <label for="review-status">Status</label>
            <select id="review-status" name="decision">
              ${["Approved", "Draft", "On hold"].map(value => `<option${value === product.status ? " selected" : ""}>${value}</option>`).join("")}
            </select>
          </div>
        `, "Save status");
        submit = fields => {
          product.status = fields.get("decision");
          updateViewedProduct(`Set ${product.sku} to ${product.status.toLowerCase()} in this mockup.`);
        };
        break;
      case "images":
        actionTitle.textContent = "Product images";
        content = product.image
          ? `<p class="muted">${escapeHtml(product.sku)} · Primary product image</p><img class="dialog-photo" src="${escapeHtml(product.image)}" alt="${escapeHtml(product.name)}">`
          : "<p>No product images are available for this draft.</p>";
        break;
      case "files":
        actionTitle.textContent = "Supporting files";
        content = `<p class="muted">${escapeHtml(product.name)} · ${escapeHtml(product.sku)}</p><p>No supporting files are attached.</p>`;
        break;
      case "add":
        actionTitle.textContent = "Add product";
        content = renderForm(`
          <label>Product name<input name="name" maxlength="120" pattern=".*\\S.*" required></label>
          <label>SKU<input name="sku" maxlength="30" pattern="[A-Za-z0-9_\\x2d]+" title="Use letters, numbers, hyphens, or underscores" required></label>
          <label>Category<input name="category" maxlength="60" pattern=".*\\S.*" required></label>
          <label>Price (£)<input name="price" type="number" min="0" max="999999" step="0.01" required></label>
        `, "Save draft");
        submit = (fields, form) => {
          const sku = fields.get("sku").toUpperCase();
          const name = fields.get("name").trim();
          const category = fields.get("category").trim();
          if (products.some(item => item.sku === sku)) {
            const input = form.elements.sku;
            input.setCustomValidity("This SKU is already in the catalogue.");
            input.reportValidity();
            return;
          }
          products.unshift({ sku, name, category, price: Number(fields.get("price")), stock: 0, status: "Draft" });
          selectedSku = sku;
          resetFilters();
          dialog.close();
          notify(`Draft ${sku} created in this mockup.`);
        };
        break;
      case "import":
        actionTitle.textContent = "Import catalogue CSV";
        content = '<p class="muted">Select a CSV file to preview the import selection.</p>' + renderForm(
          '<label>Catalogue CSV<input name="csv" type="file" accept=".csv,text/csv" required></label>',
          "Review file",
        );
        submit = fields => {
          const file = fields.get("csv");
          if (!file?.name) return;
          actionTitle.textContent = "Review catalogue CSV";
          actionContent.innerHTML = `<strong>${escapeHtml(file.name)}</strong>
            <p class="muted">${count(file.size)} bytes selected. This mockup previews file selection.</p>`;
          document.getElementById("close-dialog").focus();
        };
        break;
      default:
        return;
    }
    actionContent.innerHTML = content;
    imageFallbacks(actionContent);
    const form = actionContent.querySelector("form");
    if (form && submit) {
      form.addEventListener("input", event => {
        event.target.setCustomValidity?.("");
      });
      form.addEventListener("submit", event => {
        event.preventDefault();
        submit(new FormData(form), form);
      });
    }
    dialog.showModal();
    form?.querySelector("input, select")?.focus();
  }

  document.querySelector(".filters").addEventListener("submit", event => event.preventDefault());
  query.addEventListener("input", () => { page = 1; render(); });
  status.addEventListener("change", () => { page = 1; render(); });
  document.getElementById("reset").addEventListener("click", () => {
    resetFilters();
    query.focus();
  });
  previous.addEventListener("click", () => {
    page -= 1;
    render();
    if (previous.disabled) next.focus();
  });
  next.addEventListener("click", () => {
    page += 1;
    render();
    if (next.disabled) previous.focus();
  });
  tableBody.addEventListener("click", event => {
    const clicked = event.target.closest("tr[data-sku]");
    if (clicked) select(clicked.dataset.sku, true);
  });
  closeDetails.addEventListener("click", () => {
    const activeButton = tableBody.querySelector('[aria-pressed="true"]');
    select(null);
    activeButton?.focus();
  });
  document.addEventListener("click", event => {
    const trigger = event.target.closest("[data-action]");
    if (trigger) openAction(trigger.dataset.action, trigger);
  });
  document.getElementById("close-dialog").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    if (lastAction.trigger.isConnected) lastAction.trigger.focus();
    else (detailContent.querySelector(`[data-action="${lastAction.action}"]`) ?? query).focus();
  });

  render();
})();
