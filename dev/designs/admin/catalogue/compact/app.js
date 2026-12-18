(() => {
  "use strict";

  const products = window.SilverCatalogue.products.map((product) => ({ ...product }));
  const currency = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });
  const number = new Intl.NumberFormat("en-GB");
  const compareNames = new Intl.Collator("en-GB", { numeric: true }).compare;
  const pageSize = 8;

  const search = document.querySelector("#catalogue-search");
  const category = document.querySelector("#category-filter");
  const publication = document.querySelector("#status-filter");
  const mobileSort = document.querySelector("#mobile-sort");
  const clearFilters = document.querySelector("#clear-filters");
  const views = document.querySelectorAll("[data-view]");
  const sortColumns = document.querySelectorAll("[data-sort-column]");
  const rows = document.querySelector("#product-rows");
  const rowTemplate = document.querySelector("#product-row");
  const noResults = document.querySelector("#empty-results");
  const resultCount = document.querySelector("#result-count");
  const pageCount = document.querySelector("#page-count");
  const previous = document.querySelector("#previous-page");
  const next = document.querySelector("#next-page");
  const notice = document.querySelector("#change-status");

  const menu = document.querySelector("#product-actions");
  const dialog = document.querySelector("#product-dialog");
  const form = document.querySelector("#dialog-form");
  const dialogTitle = document.querySelector("#dialog-title");
  const fields = document.querySelector("#dialog-fields");
  const dialogSubmit = document.querySelector("#dialog-submit");
  const dialogCancel = document.querySelector("#dialog-cancel");

  const actionText = {
    add: ["Add product", "Create draft"],
    edit: ["Edit product", "Save changes"],
    review: ["Review publication status", "Save status"],
    receive: ["Receive stock", "Add stock"],
    images: ["Product images"],
    files: ["Product files"],
    import: ["Import catalogue CSV", "Preview file"],
  };

  let page = 0;
  let order = null;
  let menuTrigger = null;
  let menuProduct = null;
  let mode = "";
  let dialogProduct = null;
  let dialogTrigger = null;

  function option(value) {
    const item = document.createElement("option");
    item.textContent = value;
    return item;
  }

  function refreshCategories() {
    const selected = category.value;
    const names = [...new Set(products.map((product) => product.category))].filter(Boolean).sort(compareNames);
    category.replaceChildren(new Option("All categories", ""), ...names.map(option));
    category.value = names.includes(selected) ? selected : "";
  }

  function matchingProducts() {
    const terms = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const results = products.filter((product) => {
      const reference = [product.name, product.sku, product.pack, product.variant, product.category].join(" ").toLowerCase();
      return terms.every((term) => reference.includes(term)) &&
        (!category.value || category.value === product.category) &&
        (!publication.value || publication.value === product.status);
    });
    if (order) {
      const { key, direction } = order;
      results.sort((first, second) => direction * (
        key === "name" ? compareNames(first[key], second[key]) : first[key] - second[key]
      ));
    }
    return results;
  }

  function productRow(product) {
    const row = rowTemplate.content.firstElementChild.cloneNode(true);
    const photo = row.querySelector("img");
    if (product.image) {
      photo.src = product.image;
    } else {
      photo.hidden = true;
    }
    row.querySelector(".product-name").textContent = product.name;
    row.querySelector(".sku").textContent = product.sku;
    row.querySelector(".pack").textContent = [product.pack, product.variant].filter(Boolean).join(" · ");
    row.querySelector(".price").textContent = currency.format(product.price);
    row.querySelector(".stock-count").textContent = number.format(product.stock);

    const stockStatus = row.querySelector(".stock-status");
    if (product.stock === 0) {
      stockStatus.dataset.stock = "out";
      stockStatus.textContent = "Out of stock";
    } else if (product.stock <= 5) {
      stockStatus.dataset.stock = "low";
      stockStatus.textContent = "Low stock";
    } else {
      stockStatus.textContent = "In stock";
    }
    const badge = row.querySelector(".status-badge");
    badge.dataset.status = product.status;
    badge.textContent = product.status;

    const edit = row.querySelector(".edit-button");
    edit.setAttribute("aria-label", `Edit ${product.name} (${product.sku})`);
    edit.dataset.edit = product.sku;
    edit.addEventListener("click", () => openDialog("edit", product, edit));

    const more = row.querySelector(".more-button");
    more.setAttribute("aria-label", `More actions for ${product.name} (${product.sku})`);
    more.addEventListener("click", (event) => {
      event.preventDefault();
      showActions(product, more);
    });
    return row;
  }

  function hideActions() {
    if (menu.matches(":popover-open")) menu.hidePopover();
  }

  function render() {
    hideActions();
    const results = matchingProducts();
    const totalPages = Math.max(1, Math.ceil(results.length / pageSize));
    page = Math.min(page, totalPages - 1);
    const start = page * pageSize;
    const end = Math.min(start + pageSize, results.length);
    rows.replaceChildren(...results.slice(start, end).map(productRow));
    noResults.hidden = results.length > 0;
    resultCount.textContent = results.length ? `Showing ${start + 1}–${end} of ${results.length} products` : "0 products";
    pageCount.textContent = `Page ${page + 1} of ${totalPages}`;
    previous.disabled = page === 0;
    next.disabled = page >= totalPages - 1;
    clearFilters.disabled = !(search.value || category.value || publication.value);
    mobileSort.value = order ? `${order.key}:${order.direction}` : "";

    for (const view of views) {
      view.setAttribute("aria-current", String(publication.value === view.dataset.view));
    }
    for (const column of sortColumns) {
      if (order?.key === column.dataset.sortColumn) {
        column.setAttribute("aria-sort", order.direction === 1 ? "ascending" : "descending");
      } else {
        column.removeAttribute("aria-sort");
      }
    }
  }

  function filterResults() {
    page = 0;
    render();
  }

  function showActions(product, trigger) {
    if (menuTrigger === trigger && menu.matches(":popover-open")) {
      hideActions();
      return;
    }
    hideActions();
    menuTrigger?.setAttribute("aria-expanded", "false");
    menuTrigger = trigger;
    menuProduct = product;
    trigger.setAttribute("aria-expanded", "true");
    menu.showPopover({ source: trigger });
    const target = trigger.getBoundingClientRect();
    const left = Math.max(8, Math.min(target.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 8));
    const below = target.bottom + menu.offsetHeight + 12 <= innerHeight;
    menu.style.left = left + "px";
    menu.style.top = (below ? target.bottom + 5 : Math.max(8, target.top - menu.offsetHeight - 5)) + "px";
    menu.querySelector("button").focus({ preventScroll: true });
  }

  function addField(label, name, type, value = "") {
    const wrapper = document.createElement("label");
    wrapper.className = "field";
    const labelText = document.createElement("span");
    labelText.textContent = label;
    const control = document.createElement(type === "select" ? "select" : "input");
    control.name = name;
    control.required = true;
    if (type === "select") {
      control.append(...["Approved", "Draft", "On hold"].map(option));
    } else {
      control.type = type;
    }
    control.value = value;
    wrapper.append(labelText, control);
    fields.append(wrapper);
    return control;
  }

  function detail(text, className = "") {
    const element = document.createElement("p");
    element.textContent = text;
    element.className = className;
    fields.append(element);
  }

  function openDialog(action, product = null, trigger = document.activeElement) {
    mode = action;
    dialogProduct = product;
    dialogTrigger = trigger;
    const [title, submitText] = actionText[action];
    dialogTitle.textContent = title;
    dialogSubmit.textContent = submitText || "";
    dialogSubmit.hidden = !submitText;
    dialogCancel.textContent = "Cancel";
    dialogCancel.hidden = !submitText;
    fields.replaceChildren();
    if (product) detail(`${product.name} · ${product.sku}`, "record-reference");

    switch (action) {
      case "edit":
      case "add": {
        addField("Product name", "name", "text", product?.name);
        if (!product) addField("SKU", "sku", "text");
        addField("Pack", "pack", "text", product?.pack);
        const price = addField("Price (£)", "price", "number", product?.price ?? "");
        price.min = "0";
        price.step = ".01";
        break;
      }
      case "review":
        addField("Publication status", "publication", "select", product.status);
        break;
      case "receive": {
        detail(`${number.format(product.stock)} units in stock`, "record-reference");
        const quantity = addField("Units received", "quantity", "number");
        quantity.min = "1";
        quantity.max = "999999";
        quantity.step = "1";
        break;
      }
      case "images":
        if (product.image) {
          const image = document.createElement("img");
          image.src = product.image;
          image.alt = product.name;
          image.className = "dialog-image";
          fields.append(image);
        } else {
          detail("This draft has no image.");
        }
        break;
      case "files":
        detail("No files are attached to this sample record.");
        break;
      case "import": {
        detail("Choose a CSV file to preview its name and size.");
        const input = addField("Catalogue CSV", "csv", "file");
        input.accept = ".csv,text/csv";
        break;
      }
    }
    dialog.showModal();
    fields.querySelector("input, select")?.focus();
  }

  function announce(message) {
    notice.hidden = false;
    notice.textContent = message;
  }

  function saveChanges(event) {
    event.preventDefault();
    const values = new FormData(form);
    let message;
    switch (mode) {
      case "add":
      case "edit": {
        const name = values.get("name").trim();
        const pack = values.get("pack").trim();
        for (const [field, value] of [["name", name], ["pack", pack]]) {
          if (!value) {
            const control = form.elements.namedItem(field);
            control.setCustomValidity("Enter a value.");
            control.reportValidity();
            return;
          }
        }
        if (dialogProduct) {
          Object.assign(dialogProduct, { name, pack, price: Number(values.get("price")) });
          message = `Changes saved for ${name}.`;
        } else {
          const sku = values.get("sku").trim().toUpperCase();
          if (!sku || products.some((product) => product.sku === sku)) {
            const control = form.elements.namedItem("sku");
            control.setCustomValidity(sku ? "This SKU already exists." : "Enter a SKU.");
            control.reportValidity();
            return;
          }
          products.unshift({
            name, pack, sku, price: Number(values.get("price")), category: "", variant: "",
            stock: 0, status: "Draft", image: "",
          });
          search.value = sku;
          category.value = "";
          publication.value = "";
          page = 0;
          message = `Draft created for ${name}.`;
        }
        break;
      }
      case "review":
        dialogProduct.status = values.get("publication");
        message = `Publication status updated for ${dialogProduct.name}.`;
        break;
      case "receive":
        dialogProduct.stock += Number(values.get("quantity"));
        message = `Stock updated for ${dialogProduct.name}.`;
        break;
      case "import": {
        const file = values.get("csv");
        message = `${file.name} selected · ${number.format(file.size)} bytes.`;
        break;
      }
    }
    dialog.close();
    render();
    announce(message);
  }

  for (const control of [search, category, publication]) {
    control.addEventListener(control === search ? "input" : "change", filterResults);
  }
  clearFilters.addEventListener("click", () => {
    search.value = "";
    category.value = "";
    publication.value = "";
    filterResults();
    search.focus();
  });
  for (const view of views) {
    view.addEventListener("click", () => {
      search.value = "";
      category.value = "";
      publication.value = view.dataset.view;
      filterResults();
    });
  }
  for (const button of document.querySelectorAll("[data-sort]")) {
    button.addEventListener("click", () => {
      const key = button.dataset.sort;
      order = { key, direction: order?.key === key ? -order.direction : 1 };
      filterResults();
    });
  }
  mobileSort.addEventListener("change", () => {
    const [key, direction] = mobileSort.value.split(":");
    order = key ? { key, direction: Number(direction) } : null;
    filterResults();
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
  menu.addEventListener("toggle", (event) => {
    if (event.newState === "closed") {
      menuTrigger?.setAttribute("aria-expanded", "false");
      menuTrigger = null;
      menuProduct = null;
    }
  });
  menu.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      const trigger = menuTrigger;
      hideActions();
      trigger?.focus();
    }
  });
  menu.addEventListener("click", (event) => {
    const action = event.target.closest("[data-action]")?.dataset.action;
    if (!action || !menuProduct) return;
    const trigger = menuTrigger;
    const product = menuProduct;
    hideActions();
    openDialog(action, product, trigger);
  });
  window.addEventListener("resize", hideActions);

  document.querySelector("#add-product").addEventListener("click", (event) => openDialog("add", null, event.currentTarget));
  document.querySelector("#import-products").addEventListener("click", (event) => openDialog("import", null, event.currentTarget));
  document.querySelector("#dialog-close").addEventListener("click", () => dialog.close());
  dialogCancel.addEventListener("click", () => dialog.close());
  form.addEventListener("submit", saveChanges);
  form.addEventListener("input", (event) => event.target.setCustomValidity(""));
  dialog.addEventListener("close", () => {
    if (dialogTrigger?.isConnected) {
      dialogTrigger.focus();
    } else if (dialogProduct) {
      const replacement = rows.querySelector(`[data-edit="${CSS.escape(dialogProduct.sku)}"]`);
      (replacement || search).focus();
    }
  });

  refreshCategories();
  render();
})();
