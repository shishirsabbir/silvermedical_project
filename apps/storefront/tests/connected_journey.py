"""Exercise the development store against a seeded Fastify/SQLite service.

Run against a disposable local store. This creates a fictional account, a paid
development order, an account order and a professional application using sample stock.
"""
import re
import sqlite3
from pathlib import Path
import sys
from uuid import uuid4
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect


def run(base, database):
    assert urlsplit(base).hostname in {"localhost", "127.0.0.1"}
    email = f"shop-{uuid4().hex}@example.test"
    password = "QA-example-password1"
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        context = browser.new_context(viewport={"width": 390, "height": 844})
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.set_default_timeout(12000)
        def visit(path):
            page.goto(base + path)
        def button(name):
            return page.get_by_role("button", name=name, exact=True)
        def fill(name, value):
            page.get_by_role("main").get_by_label(name, exact=True).fill(value)
        def outbox_code(subject):
            with sqlite3.connect(Path(database).resolve().as_uri()+'?mode=ro', uri=True) as db:
                row = db.execute('SELECT message FROM service_messages WHERE email=? AND subject LIKE ? ORDER BY created_at DESC LIMIT 1',(email,subject+'%')).fetchone()
            assert row, 'Expected message in the local test outbox'
            return row[0].split()[-1]

        visit("/shop?q=SM-CS-201-M")
        expect(page.get_by_role("heading", name="Search results")).to_be_visible()
        visit("/products/gloves")
        button("Save for later").click()
        button("Add to basket").click()
        visit("/saved")
        expect(page.get_by_role("main").get_by_text("SM-CS-201-M", exact=False)).to_be_visible()
        visit("/cart")
        page.get_by_role("link", name="Continue to checkout").click()
        fill("Full name", "Test Buyer")
        fill("Order email", email)
        fill("Delivery address", "17 Test Street")
        fill("Postcode", "SW1A 1AA")
        with page.expect_response(lambda response: response.url.endswith('/checkout/quote')) as preview:
            button("Calculate total").click()
        quote = preview.value.json()['quote']
        assert quote['token'] and quote['expiresAt']
        expect(page.locator('.live-summary div').filter(has=page.get_by_text('Delivery',exact=True)).locator('dd')).to_have_text(f"£{quote['shippingPence']/100:,.2f}")
        with page.expect_request(lambda request: request.url.endswith('/api/v1/orders') and request.method=='POST') as submitted:
            button("Create order and continue to payment").click()
        assert submitted.value.post_data_json['quoteToken'] == quote['token']
        page.wait_for_url(re.compile(r"/orders/[^/]+$"))
        order_id = urlsplit(page.url).path.rsplit("/", 1)[1]
        ref = page.get_by_role("heading", name=re.compile("^SM-")).inner_text()
        page.get_by_label("Test payment outcome").select_option("declined")
        page.get_by_role("button", name=re.compile("Submit development payment")).click()
        expect(page.get_by_role("main").get_by_role("alert")).to_contain_text("declined")
        page.get_by_label("Test payment outcome").select_option("approved")
        page.get_by_role("button", name=re.compile("Submit development payment")).click()
        expect(page.get_by_role("main").get_by_text("Paid",exact=True)).to_be_visible()
        expect(button('Download receipt')).to_be_visible()
        with page.expect_download() as receipt:
            button('Download receipt').click()
        assert receipt.value.suggested_filename.startswith('INV-')
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
        context.close()

        context = browser.new_context(viewport={"width": 1280, "height": 900})
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        visit("/orders/" + order_id)
        expect(page.get_by_role("main").get_by_role("alert")).to_contain_text("unavailable")
        visit("/track")
        fill("Order reference", ref)
        fill("Order email", email)
        fill("Delivery postcode", "SW1A 1AA")
        button("Find order").click()
        expect(page.get_by_role("main").get_by_text("Paid",exact=True)).to_be_visible()

        visit("/account?view=register")
        fill("Full name","Test Buyer")
        fill("Email",email)
        fill("Password",password)
        button("Create an account").click()
        expect(page.get_by_label('Verification code',exact=True)).to_be_visible()
        button('Send a new verification code').click()
        expect(page.get_by_role('main').get_by_role('status')).to_contain_text('new verification code')
        fill('Verification code',outbox_code('Verify'))
        button("Verify email").click()
        expect(page.get_by_role("main").get_by_text("Email verified",exact=True)).to_be_visible()
        button("Address book").click()
        fill("Street address","17 Test Street")
        fill("Postcode","SW1A 1AA")
        button("Save address").click()
        expect(button("Remove")).to_be_visible()
        button("Professional access").click()
        fill("Organisation","QA practice")
        fill("Professional registration or practice reference","SYNTHETIC-QA")
        button("Submit application").click()
        expect(page.get_by_text("Application status",exact=False)).to_contain_text("pending")
        button("Order history").click()
        expect(page.get_by_text("You have no orders on this account.")).to_be_visible()
        button("Sign out").click()
        button("Request a reset code").click()
        fill("Email",email)
        button("Request a reset code").click()
        expect(page.get_by_label('Password reset code',exact=True)).to_be_visible()
        fill('Password reset code',outbox_code('Reset'))
        fill("New password", password + "2")
        button("Reset password").click()
        fill("Email",email)
        fill("Password",password + "2")
        button("Sign in").click()
        expect(button("Sign out")).to_be_visible()
        visit('/products/gloves-small')
        button('Add to basket').click()
        visit('/checkout')
        expect(page.get_by_label('Delivery address',exact=True)).to_have_value('17 Test Street')
        button('Calculate total').click()
        button('Create order and continue to payment').click()
        expect(page.get_by_label('Test payment outcome')).to_be_visible()
        member_reference=page.get_by_role('heading',name=re.compile('^SM-')).inner_text()
        page.get_by_label('Test payment outcome').select_option('cancelled')
        page.get_by_role('button',name=re.compile('Submit development payment')).click()
        expect(page.get_by_role('main').get_by_text('Cancelled',exact=True)).to_be_visible()
        visit('/account?view=orders')
        expect(page.get_by_role('main').get_by_role('link',name=member_reference)).to_be_visible()
        assert not errors, errors
        browser.close()
    print("Connected journey passed: catalogue, bag, checkout, payment decline/retry, protected tracking, registration, verification, addresses, professional review and recovery.")


if __name__ == "__main__":
    run((sys.argv[1] if len(sys.argv)>1 else "http://localhost:3000").rstrip("/"), sys.argv[2] if len(sys.argv)>2 else '.local/commerce/store.sqlite')
