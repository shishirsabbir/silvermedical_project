"""Run after a storefront production build with python -m apps.storefront.tests.product_gallery."""
import base64
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright

from apps.admin.tests.workspace_smoke import NODE, ROOT, port, server


def exercise(playwright, api, store, staff):
    account = playwright.request.new_context(base_url=api, extra_http_headers={"Origin": api})

    def post(path, data):
        response = account.post("/api/v1" + path, data=data)
        assert response.ok, (path, response.status, response.text())
        return response.json()

    post("/staff/login", {"email": staff["email"], "password": staff["password"]})
    approval = {"status": "approved", "territories": ["NI"], "providers": ["local"],
                "evidenceRef": "Test record", "reason": "Review of fictional fixture"}
    def text(value, *marks):
        return {"type": "text", "text": value, "marks": list(marks)}

    def paragraph(*nodes):
        return {"type": "paragraph", "content": list(nodes)}

    def entries(kind):
        return {"type": kind, "content": [{"type": "listItem", "content": [paragraph(text(kind))]}]}

    description = {"type": "doc", "content": [
        {"type": "heading", "attrs": {"level": 2}, "content": [text("Description details")]},
        paragraph(text("Bold description", {"type": "bold"}), text(" and "),
                  text("italic description", {"type": "italic"}), text(" "),
                  text("Further reading", {"type": "link", "attrs": {"href": "https://example.test/details"}})),
        entries("orderedList"), entries("bulletList"),
    ]}
    for sku in ["QA-GALLERY", "QA-EMPTY"]:
        post("/admin/products", {"sku": sku, "name": sku, "department": "consumables", "pack": "One",
                                 "pricePence": 425, "regime": "ordinary", "manufacturerRef": "QA",
                                 **({"descriptionContent": description} if sku == "QA-GALLERY" else {})})
    photos = []
    for filename in ["gloves.webp", "stethoscope.webp"]:
        data = (ROOT / "apps/storefront/public/images/catalogue" / filename).read_bytes()
        photos.append(post("/admin/media", {"sku": "QA-GALLERY", "kind": "image", "filename": filename,
                                            "data": base64.b64encode(data).decode("ascii")}))
    post("/admin/media/" + photos[1]["id"] + "/primary", {})
    browser = playwright.chromium.launch()
    page = browser.new_page(viewport={"width": 1280, "height": 900})
    first = "/api/v1/media/" + photos[1]["id"] + "?territory=NI"
    second = "/api/v1/media/" + photos[0]["id"] + "?territory=NI"
    assert page.request.get(store + first).status == 404
    for sku in ["QA-GALLERY", "QA-EMPTY"]:
        post("/admin/products/" + sku + "/review", approval)
    assert page.request.get(store + first.split("?")[0]).status == 404
    thumbnail = page.request.get(store + second + "&size=thumb")
    assert thumbnail.ok and thumbnail.headers["content-type"] == "image/webp"
    cached = {"If-None-Match": thumbnail.headers["etag"]}
    assert page.request.get(store + second + "&size=thumb", headers=cached).status == 304
    page.context.add_cookies([{"url": store, "name": "sm_delivery_area", "value": "NI"}])

    page.goto(store + "/shop?q=QA-GALLERY")
    tile = page.locator(".sm-product__picture img")
    expect(tile).to_have_attribute("src", first)
    assert first + "&size=245 245w" in tile.get_attribute("srcset")
    expect(tile).to_have_js_property("complete", True)
    assert tile.evaluate("img => img.naturalWidth") > 0
    page.goto(store + "/products/qa-gallery")
    rich = page.locator(".cat-description")
    expect(rich.get_by_role("heading", level=2)).to_have_text("Description details")
    expect(rich.locator("strong")).to_have_text("Bold description")
    expect(rich.locator("em")).to_have_text("italic description")
    expect(rich.locator("ol > li")).to_have_text("orderedList")
    expect(rich.locator("ul > li")).to_have_text("bulletList")
    expect(rich.get_by_role("link", name="Further reading")).to_have_attribute("href", "https://example.test/details")
    gallery = page.get_by_role("figure", name="Product photos")
    hero = gallery.locator(".cat-photo-stage img")
    expect(hero).to_have_attribute("src", first)
    assert first + "&size=245 245w" in hero.get_attribute("srcset")
    selector = gallery.get_by_role("button", name="Show photo 2 of 2")
    selector.click()
    expect(selector).to_have_attribute("aria-pressed", "true")
    expect(hero).to_have_attribute("src", second)
    expect(hero).to_have_js_property("complete", True)
    assert hero.evaluate("img => img.naturalWidth") > 0
    page.set_viewport_size({"width": 390, "height": 844})
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    gallery.get_by_role("button", name="Enlarge").click()
    expect(page.get_by_role("dialog").locator("img")).to_have_attribute("src", second)
    page.keyboard.press("Escape")
    expect(page.get_by_role("dialog")).to_have_count(0)
    page.goto(store + "/products/qa-empty")
    expect(page.get_by_text("Image unavailable", exact=True)).to_be_visible()
    expect(page.get_by_role("button", name="Enlarge")).to_have_count(0)
    post("/admin/products/QA-GALLERY/review", {"status": "held", "reason": "Fixture withdrawn"})
    assert page.request.get(store + second).status == 404
    assert page.request.get(store + second + "&size=thumb", headers=cached).status == 404
    browser.close()
    account.dispose()


if __name__ == "__main__":
    api_port, shop_port = port(), port()
    api, store = f"http://127.0.0.1:{api_port}", f"http://127.0.0.1:{shop_port}"
    with TemporaryDirectory(prefix="silver-gallery-") as temp:
        staff_file = Path(temp) / "staff.json"
        env = {**os.environ, "NODE_ENV": "development", "DATABASE_URL": "", "SILVER_SEED": "0", "SILVER_AUTO_STAFF": "1",
               "SILVER_SQLITE_PATH": str(Path(temp) / "store.sqlite"), "SILVER_STAFF_FILE": str(staff_file),
               "SM_MEDIA_DRIVER": "local", "SM_MEDIA_DIR": str(Path(temp) / "media"),
               "PORT": str(api_port), "HOST": "127.0.0.1", "SILVER_ORIGINS": api + "," + store,
               "SILVER_COMMERCE_API_URL": api, "SILVER_STOREFRONT_ORIGIN": store, "NEXT_TELEMETRY_DISABLED": "1"}
        next_start = [NODE, str(ROOT / "node_modules/next/dist/bin/next"), "start",
                      "--hostname", "127.0.0.1", "--port", str(shop_port)]
        with server([NODE, "apps/api/src/server.mjs"], ROOT, env, api + "/api/v1/health"), \
             server(next_start, ROOT / "apps/storefront", {**env, "NODE_ENV": "production"}, store + "/robots.txt"), \
             sync_playwright() as playwright:
            exercise(playwright, api, store, json.loads(staff_file.read_text()))
    print("Connected product gallery passed")
