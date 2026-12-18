const { products } = window.SilverCatalogue;

document.querySelector("#sku-count").textContent = products.length;
document.querySelector("#department-count").textContent = new Set(products.map(({ category }) => category)).size;
document.querySelector("#dataset").hidden = false;

const firstRows = products.slice(0, 4);
const gloveRows = products.filter(({ family }) => family === "Nitrile examination gloves").slice(0, 3);
const price = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });

for (const preview of document.querySelectorAll("[data-preview]")) {
  const rows = preview.dataset.preview === "families" ? gloveRows : firstRows;
  for (const product of rows) {
    const row = document.createElement("div");
    row.className = "mini-row";

    const image = new Image();
    image.src = product.image;
    image.alt = "";
    const productName = document.createElement("span");
    productName.textContent = preview.dataset.preview === "families" ? product.variant : product.name;
    const cost = document.createElement("b");
    cost.textContent = price.format(product.price);
    const status = document.createElement("i");
    status.className = product.stock === 0 ? "mini-out" : "";
    row.append(image, productName, cost, status);
    preview.append(row);
  }
}

const selectedImage = new Image();
selectedImage.src = firstRows[0].image;
selectedImage.alt = "";
document.querySelector(".mini-photo").append(selectedImage);
