(() => {
  const repository = new URL("../../../../", document.currentScript.src);
  const cataloguePhotos = "assets/catalogue/photo-demo/";
  const storefrontImages = "apps/storefront/public/images/catalogue/";

  // Illustrative catalogue records. Prices, quantities and review states are sample values.
  const records = [
    ["SM-DG-101", "Dual-head stethoscope", "Diagnostics", "Acoustic stethoscopes", "Forest green", "Single instrument", 38.5, 18, "Approved", storefrontImages + "stethoscope"],
    ["SM-CS-201-M", "Nitrile examination gloves", "Clinical consumables", "Nitrile examination gloves", "Medium", "Box of 100", 5.95, 30, "Approved", storefrontImages + "gloves"],
    ["SM-DG-102", "Pocket diagnostic otoscope", "Diagnostics", "Pocket diagnostic otoscope", "Standard", "Single instrument", 59, 0, "Approved", storefrontImages + "otoscope"],
    ["SM-DN-501", "Stainless steel instrument set", "Dental", "Stainless steel instrument set", "Three-piece set", "Set of 3 instruments", 24.5, 7, "Approved", storefrontImages + "instruments"],
    ["SM-EQ-401", "Upper-arm blood pressure monitor", "Equipment", "Blood pressure monitors", "Upper-arm cuff", "Monitor and cuff", 42, 8, "Approved", storefrontImages + "monitor"],
    ["SM-WC-301", "Gauze dressings and bandage", "Wound care", "Gauze dressings and bandages", "Dressing kit", "Single dressing pack", 4.8, 25, "Approved", storefrontImages + "gauze"],
    ["SM-CS-201-S", "Nitrile examination gloves", "Clinical consumables", "Nitrile examination gloves", "Small", "Box of 100", 5.95, 12, "Approved", storefrontImages + "gloves"],
    ["SM-CS-201-L", "Nitrile examination gloves", "Clinical consumables", "Nitrile examination gloves", "Large", "Box of 100", 5.95, 3, "Draft", storefrontImages + "gloves"],
    ["SM-PHOTO-001", "Blue acoustic stethoscope", "Diagnostics", "Acoustic stethoscopes", "Blue tubing", "Single instrument", 24.5, 16, "Approved", cataloguePhotos + "blue-acoustic-stethoscope"],
    ["SM-PHOTO-002", "Wrist digital blood pressure monitor", "Equipment", "Blood pressure monitors", "Wrist cuff", "Single monitor", 36.9, 9, "Approved", cataloguePhotos + "wrist-digital-blood-pressure-monitor"],
    ["SM-PHOTO-003", "Violet disposable nitrile gloves", "Clinical consumables", "Nitrile examination gloves", "Violet · Medium", "Box of 100", 6.45, 32, "On hold", cataloguePhotos + "violet-disposable-nitrile-gloves"],
    ["SM-PHOTO-004", "Rolled gauze bandage", "Wound care", "Gauze dressings and bandages", "White roll", "Single roll", 1.15, 45, "Approved", cataloguePhotos + "rolled-gauze-bandage"],
    ["SM-PHOTO-005", "Metal mouth mirror", "Dental", "Metal mouth mirror", "Standard", "Single instrument", 3.85, 24, "Approved", cataloguePhotos + "metal-mouth-mirror"],
    ["SM-PHOTO-006", "Glass test tubes", "Laboratory", "Glass test tubes", "Clear glass", "Pack of 10", 8.95, 0, "On hold", cataloguePhotos + "glass-test-tubes"],
    ["SM-PHOTO-007", "Transparent pet recovery collar", "Veterinary", "Pet recovery collars", "Clear cone", "Single collar", 7.95, 14, "Approved", cataloguePhotos + "transparent-pet-recovery-collar"],
    ["SM-PHOTO-008", "Wall-mounted sanitiser dispenser", "Infection control", "Sanitiser dispensers", "Wall mount", "Single dispenser", 28.95, 11, "Draft", cataloguePhotos + "wall-mounted-sanitiser-dispenser"],
    ["SM-PHOTO-009", "Manual wheelchair", "Equipment", "Manual wheelchair", "Black seating", "Single wheelchair", 189, 4, "Approved", cataloguePhotos + "manual-wheelchair"],
    ["SM-PHOTO-010", "Dental floss dispenser", "Dental", "Dental floss dispenser", "Pocket dispenser", "Single dispenser", 2.25, 30, "Approved", cataloguePhotos + "dental-floss-dispenser"],
  ];

  const products = records.map(([sku, name, category, family, variant, pack, price, stock, status, image]) => ({
    sku,
    name,
    category,
    family,
    variant,
    pack,
    price,
    stock,
    status,
    image: new URL(image + ".webp", repository).href,
  }));

  window.SilverCatalogue = { products };
})();
