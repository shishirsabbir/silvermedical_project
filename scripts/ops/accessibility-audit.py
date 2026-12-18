"""Audit loopback storefront and staff routes using Playwright and a local axe bundle."""
import argparse
import json
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright


def local(url):
    return urlsplit(url).hostname in {"127.0.0.1", "localhost", "::1"}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--store", required=True)
    parser.add_argument("--admin", required=True)
    parser.add_argument("--axe", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--staff", help="Development-only staff JSON")
    args = parser.parse_args()
    if not all(local(url) for url in [args.store, args.admin]):
        raise ValueError("Audit targets must be loopback addresses")
    cases = [("Homepage", args.store + "/"), ("Search", args.store + "/shop?q=gloves"),
             ("Product", args.store + "/products/gloves"), ("Checkout", args.store + "/checkout"),
             ("Staff sign-in", args.admin + "/")]
    findings = []
    with sync_playwright() as tools:
        browser = tools.chromium.launch()
        logged_in = None
        for profile, size in [("phone", (390, 844)), ("desktop", (1440, 900))]:
            context = browser.new_context(viewport={"width": size[0], "height": size[1]})
            external = set()
            def intercept(route):
                if local(route.request.url) or route.request.url.startswith(("data:", "blob:")):
                    route.continue_()
                else:
                    external.add(urlsplit(route.request.url).hostname)
                    route.abort()
            context.route("**/*", intercept)
            context.add_init_script("""
                if(location.pathname==='/checkout')localStorage.setItem('silver.connected.bag.guest',
                  JSON.stringify({cart:{'SM-CS-201-M':1},saved:[]}));
            """)
            page = context.new_page()
            targets = list(cases)
            if args.staff:
                targets += [("Staff overview", args.admin + "/#overview"), ("Staff catalogue", args.admin + "/#catalogue")]
            for label, url in targets:
                if label == "Staff overview":
                    if logged_in:
                        context.add_cookies(logged_in)
                    else:
                        staff = json.loads(Path(args.staff).read_text(encoding="utf-8-sig"))
                        response = context.request.post(args.admin + "/api/v1/staff/login", data={"email": staff["email"], "password": staff["password"]})
                        if not response.ok:
                            raise RuntimeError("Development staff sign-in returned HTTP " + str(response.status))
                        logged_in = context.cookies()
                    page.goto("about:blank")
                external.clear()
                response = page.goto(url, wait_until="networkidle", timeout=40000)
                if response and response.status != 200:
                    raise RuntimeError(label + " returned HTTP " + str(response.status))
                page.locator("h1").first.wait_for(timeout=10000)
                if label == "Checkout":
                    page.get_by_label("Full name", exact=True).wait_for(timeout=10000)
                if label == "Staff overview":
                    page.get_by_role("heading", name="Operations overview").wait_for(timeout=10000)
                page.evaluate("document.fonts.ready")
                page.add_script_tag(path=args.axe)
                axe = page.evaluate("""async () => {const result=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice']}});
                    return {version:axe.version,violations:result.violations.map(v=>({id:v.id,impact:v.impact,help:v.help,
                      nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary,html:n.html.slice(0,320)}))})),incomplete:result.incomplete.map(x=>x.id)};}""")
                page.keyboard.press("Tab")
                first_focus = page.evaluate("({tag:document.activeElement.tagName,text:(document.activeElement.getAttribute('aria-label')||document.activeElement.textContent||'').trim().slice(0,80)})")
                keyboard = []
                if first_focus["text"].startswith("Skip to"):
                    page.keyboard.press("Enter")
                    if not page.evaluate("Boolean(document.activeElement.closest('main'))"):
                        page.keyboard.press("Tab")
                    assert page.evaluate("Boolean(document.activeElement.closest('main'))"), "Skip link did not move keyboard navigation into main"
                    keyboard.append("skip-to-main")
                if label == "Homepage":
                    trigger = page.get_by_role("button", name="All departments")
                    trigger.focus()
                    page.keyboard.press("Enter")
                    page.get_by_role("navigation", name="Department menu").wait_for()
                    page.keyboard.press("Escape")
                    assert trigger.get_attribute("aria-expanded") == "false" and trigger.evaluate("e=>document.activeElement===e")
                    keyboard.append("department-menu-escape-return-focus")
                if profile == "phone" and label == "Staff overview":
                    trigger = page.get_by_role("button", name="Open staff navigation")
                    trigger.focus()
                    page.keyboard.press("Enter")
                    page.get_by_role("dialog", name="Staff navigation").wait_for()
                    page.keyboard.press("Escape")
                    page.get_by_role("dialog", name="Staff navigation").wait_for(state="hidden")
                    assert trigger.evaluate("e=>document.activeElement===e")
                    keyboard.append("staff-drawer-escape-return-focus")
                row = {"page":label,"profile":profile,"heading":page.locator("h1").first.inner_text(),**axe,
                       "firstFocus":first_focus,"keyboard":keyboard,"horizontalOverflow":page.evaluate("document.documentElement.scrollWidth>innerWidth"),"externalRequests":sorted(external)}
                findings.append(row)
                output = Path(args.output)
                output.parent.mkdir(exist_ok=True, parents=True)
                output.write_text(json.dumps(findings, indent=2), encoding="utf-8")
                print(profile, label, [v["id"] for v in row["violations"]], "overflow", row["horizontalOverflow"], flush=True)
            context.close()
        browser.close()


if __name__ == "__main__":
    main()
