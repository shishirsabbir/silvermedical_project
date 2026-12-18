"""Exercise the staff application against a private SQLite database and local payment adapter."""
import contextlib
import json
import os
from pathlib import Path
import socket
import subprocess
import tempfile
import time
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[3]
NODE = subprocess.check_output(['node','-p','process.execPath'],text=True).strip()
START_API = """
import {buildApp} from './apps/api/src/app.mjs';
import {setupLocalStaff} from './apps/api/src/bootstrap.mjs';
const app = await buildApp({staffFile:process.env.TEST_STAFF_FILE});
await setupLocalStaff(app.db,app.settings);
await app.db.run("INSERT INTO service_messages (id,email,subject,message,state,created_at) VALUES (?,?,?,?,'failed',?)",
  ['test-recovery','failure@example.test','QA mail recovery','Test body',new Date().toISOString()]);
await app.listen({host:'127.0.0.1',port:app.settings.port});
"""


def port():
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        return sock.getsockname()[1]


@contextlib.contextmanager
def server(args, cwd, env, url):
    process = subprocess.Popen(args, cwd=cwd, env=env, stdout=subprocess.DEVNULL)
    try:
        for _ in range(200):
            if process.poll() is not None:
                raise RuntimeError(f'Server exited with status {process.returncode}')
            try:
                with urlopen(url, timeout=1):
                    break
            except OSError:
                time.sleep(.1)
        else:
            raise RuntimeError(f'Server did not start at {url}')
        yield
    finally:
        process.terminate()
        process.wait(timeout=15)


def check_catalogue_actions(page):
    catalogue = page.get_by_role('main')
    importer = catalogue.get_by_role('button', name='Import CSV')
    add = catalogue.get_by_role('link', name='Add product')
    table = catalogue.get_by_role('table', name='Products', exact=True)
    page.get_by_role('button', name='Next page', exact=True).click()
    expect(page.get_by_role('navigation', name='Catalogue pages')).to_contain_text('Page 2 of')
    page.get_by_role('button', name='Previous page', exact=True).click()
    stock = table.get_by_role('columnheader', name='Stock', exact=True)
    stock.get_by_role('button').click()
    expect(stock).to_have_attribute('aria-sort', 'ascending')
    expect(table.locator('tbody .catalogue-row').first).to_contain_text('Out of stock')
    search = catalogue.get_by_role('searchbox', name='Search catalogue')
    catalogue.get_by_label('Department', exact=True).select_option('human')
    catalogue.get_by_label('Category', exact=True).select_option(label='Diagnostics')
    catalogue.get_by_label('Publication status', exact=True).select_option('approved')
    search.fill('SM-DG-102')
    expect(table.locator('tbody .catalogue-row')).to_have_count(1)
    expect(table.locator('tbody .catalogue-row')).to_contain_text('SM-DG-102')
    catalogue.get_by_label('Publication status', exact=True).select_option('draft')
    expect(table).to_contain_text('No matching products.')
    catalogue.get_by_role('button', name='Clear filters').click()
    expect(search).to_be_focused()
    original = page.viewport_size
    for viewport in (original, {'width': 390, 'height': 844}, {'width': 320, 'height': 640}):
        page.set_viewport_size(viewport)
        expect(importer).to_be_visible()
        expect(add).to_be_visible()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        if viewport['width'] < 400:
            expect(catalogue.get_by_label('Sort by', exact=True)).to_be_visible()
        geometry = """el => {
            const {height, top} = el.getBoundingClientRect();
            const css = getComputedStyle(el);
            return [height, top, css.font, css.padding, css.borderRadius];
        }"""
        assert importer.evaluate(geometry) == add.evaluate(geometry)
        importer.click()
        expect(page.get_by_role('dialog', name='Import catalogue drafts')).to_be_visible()
        page.keyboard.press('Escape')
        add.click()
        expect(catalogue.get_by_role('heading', name='Add product', exact=True)).to_be_visible()
        page.go_back()
    page.set_viewport_size(original)


def open_upload_editor(page, review, filename):
    review.get_by_role('button', name='Edit image', exact=True).click()
    studio = page.get_by_role('main', name='Edit image', exact=True)
    expect(studio.get_by_role('img', name='Preview of ' + filename, exact=True)).to_be_visible()
    expect(review).to_have_count(0)
    expect(page.locator('dialog[open]')).to_have_count(0)
    expect(page.locator('.staff-shell')).to_have_attribute('inert', '')
    assert studio.evaluate('''element => {
        const bounds = element.getBoundingClientRect();
        return bounds.top === 0 && bounds.left === 0 && bounds.right === innerWidth && bounds.bottom === innerHeight;
    }''')
    return studio


def check_sign_in(page, staff):
    form = page.locator('.auth-body form')
    heading = page.get_by_role('heading', name='Staff sign in')
    email = form.get_by_label('Work email', exact=True)
    password = form.get_by_label('Password', exact=True)
    submit = form.get_by_role('button', name='Sign in', exact=True)
    expect(heading).to_be_visible()
    expect(page.locator('.auth-still-life')).to_be_visible()
    assert form.evaluate('el => el.querySelector("button[type=submit]").offsetWidth === el.querySelector("input").offsetWidth')
    original = page.viewport_size
    page.set_viewport_size({'width': 320, 'height': 640})
    expect(heading).to_be_visible()
    expect(page.locator('.auth-still-life')).to_be_hidden()
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    page.set_viewport_size(original)
    email.fill(staff['email'])
    password.fill('Invalid QA password')
    password.focus()
    page.keyboard.press('Tab')
    toggle = form.get_by_role('button', name='Show password', exact=True)
    expect(toggle).to_be_focused()
    page.keyboard.press('Space')
    expect(password).to_have_attribute('type', 'text')
    expect(password).to_have_value('Invalid QA password')
    page.keyboard.press('Space')
    expect(password).to_have_attribute('type', 'password')
    submit.click()
    expect(form.get_by_role('alert')).to_be_visible()


def check_dismiss_button(page, opener, dialog):
    opener.focus()
    page.keyboard.press('Enter')
    close = dialog.get_by_role('button', name='Close dialog', exact=True)
    expect(close).to_be_focused()
    style = """el => {
        const css = getComputedStyle(el);
        return [css.backgroundColor, css.color, css.outlineStyle];
    }"""
    assert close.evaluate(style) == ['rgb(166, 34, 46)', 'rgb(255, 255, 255)', 'solid']
    close.hover()
    assert close.evaluate(style)[:2] == ['rgb(128, 24, 32)', 'rgb(255, 255, 255)']
    page.keyboard.press('Space')
    expect(dialog).not_to_be_visible()
    expect(opener).to_be_focused()


def check_taxonomy(page, base):
    main = page.get_by_role('main')

    def create(level, name, icon):
        main.get_by_role('button', name='New ' + level.lower(), exact=True).click()
        dialog = page.get_by_role('dialog', name='New ' + level.lower())
        dialog.get_by_label(level + ' name', exact=True).fill(name)
        dialog.locator(f'label[title="{icon}"]').click()
        expect(dialog.get_by_role('radio', name=icon, exact=True)).to_be_checked()
        dialog.get_by_role('button', name='Create ' + level.lower(), exact=True).click()
        expect(dialog).to_be_hidden()

    page.goto(base + '/#taxonomy')
    expect(main.get_by_role('heading', name='Catalogue structure')).to_be_visible()
    departments = main.locator('#taxonomy-column-0').locator('..').locator('..')
    expect(departments.locator('.taxonomy-option')).to_have_text(['Human', 'Dental', 'Veterinary'])
    create('Category', 'QA injection and infusion', 'Syringe')
    create('Subcategory', 'QA syringes and pens', 'Subcategory')
    create('Type', 'QA disposable syringes', 'Syringe')
    selection = main.get_by_role('list', name='Selected classification')
    expect(selection).to_contain_text('QA disposable syringes')
    main.get_by_role('button', name='Edit type', exact=True).click()
    edit = page.get_by_role('dialog', name='Edit type')
    edit.get_by_label('Type name', exact=True).fill('QA fine-dose syringes')
    edit.get_by_role('button', name='Save changes', exact=True).click()
    expect(selection).to_contain_text('QA fine-dose syringes')
    original = page.viewport_size
    page.set_viewport_size({'width': 320, 'height': 640})
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    page.set_viewport_size(original)
    main.get_by_role('link', name='View products', exact=True).click()
    expect(main.get_by_role('combobox',name='Type',exact=True).locator('option:checked')).to_have_text('QA fine-dose syringes')
    main.get_by_role('link', name='Add product', exact=True).click()
    main.get_by_label('Product name', exact=True).fill('QA taxonomy pack')
    expect(main.get_by_label('SKU', exact=True)).to_have_attribute('readonly', '')
    department = main.get_by_label('Department', exact=True)
    expect(department.locator('option')).to_have_text(['Choose a department', 'Human', 'Dental', 'Veterinary'])
    department.select_option(label='Human')
    main.get_by_label('Category', exact=True).select_option(label='QA injection and infusion')
    main.get_by_label('Subcategory', exact=True).select_option(label='QA syringes and pens')
    create('Type', 'QA precision syringes', 'Syringe')
    expect(main.get_by_label('Product name', exact=True)).to_have_value('QA taxonomy pack')
    expect(main.get_by_label('Type',exact=True).locator('option:checked')).to_have_text('QA precision syringes')
    main.get_by_label('Sellable pack', exact=True).fill('Box of 100')
    main.get_by_label('Gross price (£)', exact=True).fill('5.50')
    main.get_by_label('VAT rate (%)', exact=True).fill('20')
    main.get_by_role('button', name='Save draft', exact=True).click()
    expect(main.get_by_role('heading', name='QA taxonomy pack', exact=True)).to_be_visible()
    page.reload()
    expect(main.get_by_label('Type',exact=True).locator('option:checked')).to_have_text('QA precision syringes')
    page.goto(base + '/#catalogue')
    main.get_by_label('Department', exact=True).select_option(label='Human')
    main.get_by_label('Category', exact=True).select_option(label='QA injection and infusion')
    expect(main.locator('.catalogue-row')).to_have_count(1)
    expect(main.locator('.catalogue-row')).to_contain_text('QA precision syringes')


def check_structured_authoring(page, base):
    page.goto(base + '/#catalogue/new')
    expect(page.get_by_role('heading',name='Add product',exact=True)).to_be_visible()
    configuration=page.get_by_label('Pack configuration',exact=True)
    package_level=page.get_by_label('Package level',exact=True)
    control_style="""el => {
        const css = getComputedStyle(el);
        return [el.getBoundingClientRect().height, css.borderRadius, css.borderColor, css.font];
    }"""
    assert configuration.evaluate(control_style)==package_level.evaluate(control_style)
    configuration.select_option('assortment')
    expect(page.get_by_label('Kit assembly',exact=True)).to_be_visible()
    expect(page.get_by_label('Units in this pack',exact=True)).to_have_count(0)
    configuration.select_option('single_item')
    expect(page.get_by_label('Counting unit',exact=True)).to_be_visible()
    expect(page.get_by_label('Kit assembly',exact=True)).to_have_count(0)
    configuration.select_option('homogeneous_pack')
    for label,value in [
        ('Product name','QA non-clinical paper pack'),
        ('Sellable pack','Box of 10 sheets'),('Gross price (£)','12'),('VAT rate (%)','20'),
        ('Manufacturer reference','QA-PAPER-BOX'),('Brand','QA brand'),('Manufacturer','QA manufacturer'),
        ('GTIN / barcode','00000000000017'),('Source link or evidence URI','urn:qa:label'),
        ('Units in this pack','10'),('Counting unit','sheet'),('Supplier name','QA supplier'),
        ('Supplier product code','PAPER-10'),('Private evidence URI','urn:qa:evidence'),
        ('Photo rights evidence URI','urn:qa:rights'),
    ]:
        page.get_by_label(label, exact=True).fill(value)
    page.get_by_label('Department',exact=True).select_option('human')
    page.get_by_label('Product regime').select_option('ordinary')
    verified=page.get_by_role('checkbox',name='Identifiers checked against the source',exact=True)
    expect(verified).to_have_class('tilework-checkbox')
    expect(verified).not_to_be_checked()
    verified.press('Space')
    expect(verified).to_be_checked()
    expect(verified).to_have_css('outline-style','solid')
    page.get_by_text('Identifiers checked against the source',exact=True).click()
    expect(verified).not_to_be_checked()
    page.get_by_text('Identifiers checked against the source',exact=True).click()
    page.get_by_text('Great Britain',exact=True).click()
    page.get_by_role('button',name='Add specification',exact=True).click()
    specification=page.get_by_role('group',name='Specification 1')
    expect(specification).to_have_css('border-radius','0px')
    specification.get_by_label('Name',exact=True).fill('Material')
    page.get_by_role('group',name='Material',exact=True).get_by_label('Value',exact=True).fill('Paper')
    page.get_by_role('button',name='Add compatible model',exact=True).click()
    compatibility=page.get_by_role('group',name='Compatibility entry 1',exact=True)
    expect(compatibility).to_have_css('border-radius','0px')
    compatibility.get_by_role('button',name='Remove entry',exact=True).click()
    page.get_by_label('Choose images',exact=True).set_input_files(ROOT/'apps/storefront/public/images/catalogue/monitor.webp')
    review=page.get_by_role('dialog',name='Review image',exact=True)
    expect(review.get_by_role('img',name='Preview of monitor.webp')).to_be_visible()
    review.get_by_role('button',name='Add to gallery',exact=True).click()
    page.get_by_role('button',name='Save draft',exact=True).click()
    expect(page.get_by_role('heading',name='QA non-clinical paper pack',exact=True)).to_be_visible()
    sku=page.get_by_label('SKU',exact=True).input_value()
    payload=page.request.get(base+'/api/v1/admin/products/'+sku).json()
    first_image=f"{payload['slug']}-{sku}-01.webp"
    copied_image=f"{payload['slug']}-{sku}-02.webp"
    assert payload['catalogue']['skus'][0]['identifiers'][1]['value']=='00000000000017'
    assert payload['catalogue']['skus'][0]['pack']['quantity']==10
    assert payload['catalogue']['skus'][0]['attributes'][0]['value']=='Paper'
    assert payload['catalogue']['supplyLanes'][0]['markets']==['GB']
    assert payload['status']=='draft'
    assert payload['catalogue']['skus'][0]['sku']==sku
    expect(page.get_by_label('Contained SKU',exact=True)).to_have_value('')
    page.set_viewport_size({'width':390,'height':844})
    expect(page.get_by_role('heading',name='Publication readiness')).to_be_visible()
    assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
    page.set_viewport_size({'width':1366,'height':900})
    page.goto(base + '/#catalogue/new')
    for label,value in [
        ('Product name','QA paper case'), ('Sellable pack','Case of 3 boxes'),
        ('Brand','QA brand'), ('Manufacturer','QA manufacturer'), ('Units in this pack','3'),
        ('Gross price (£)','36'), ('VAT rate (%)','20'), ('Product family',payload['family']),
    ]:
        page.get_by_label(label,exact=True).fill(value)
    page.get_by_label('Department',exact=True).select_option('human')
    page.get_by_label('Package level',exact=True).select_option('case')
    expect(page.get_by_label('Contained SKU',exact=True)).to_have_value(sku)
    page.set_viewport_size({'width':390,'height':844})
    assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
    page.set_viewport_size({'width':1366,'height':900})
    page.get_by_role('button',name='Save draft',exact=True).click()
    expect(page.get_by_role('heading',name='QA paper case',exact=True)).to_be_visible()
    case_sku=page.get_by_label('SKU',exact=True).input_value()
    case=page.request.get(base+'/api/v1/admin/products/'+case_sku).json()
    assert case['catalogue']['skus'][0]['pack']['child']=={'sku':sku,'quantity':3}
    page.goto(base + '/#media')
    page.get_by_role('searchbox',name='Search media').fill(sku)
    image_link=page.get_by_role('link',name=f'Edit {first_image} for {sku}',exact=True)
    expect(image_link).to_be_visible()
    page.get_by_role('button',name='List view').click()
    expect(page.get_by_role('button',name='List view')).to_have_attribute('aria-pressed','true')
    image_link.click()
    canvas=page.get_by_role('img',name=f'Preview of {first_image}')
    expect(canvas).to_be_visible()
    assert page.locator('#staff-main').evaluate("el => getComputedStyle(el).paddingLeft")== '0px'
    page.get_by_role('button',name='Rotate',exact=True).click()
    page.get_by_role('group',name='Editor panels').get_by_role('button',name='Crop',exact=True).click()
    page.get_by_label('Aspect ratio',exact=True).select_option(label='1:1 Square')
    page.get_by_role('button',name='Apply crop',exact=True).click()
    page.get_by_role('button',name='Undo',exact=True).click()
    page.get_by_role('button',name='Redo',exact=True).click()
    expect(page.get_by_text('Local edit saved in this browser.',exact=True)).to_be_visible()
    page.reload()
    expect(page.get_by_text('Local edits restored.',exact=True)).to_be_visible()
    page.get_by_role('button',name='Save copy',exact=True).click()
    expect(page.get_by_role('link',name='Open copy',exact=True)).to_be_visible()
    gallery=page.request.get(base+'/api/v1/admin/media?sku='+sku).json()['items']
    assert {asset['filename'] for asset in gallery}=={first_image,copied_image}
    assert next(asset for asset in gallery if asset['filename']==first_image)['primary']
    copied=next(asset for asset in gallery if asset['filename']=='monitor-edited.webp')
    assert copied['width']==copied['height']
    page.get_by_role('link',name='Open copy',exact=True).click()
    expect(page.get_by_role('img',name=f'Preview of {copied_image}')).to_be_visible()
    page.set_viewport_size({'width':390,'height':844})
    assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
    page.set_viewport_size({'width':1366,'height':900})


def check_product_editor_layout(page, title, action):
    main = page.get_by_role('main')
    header = main.locator('.author-toolbar')
    heading = header.get_by_role('heading', name=title, level=1, exact=True)
    back = header.get_by_role('link', name='Back to catalogue', exact=True)
    save = header.get_by_role('button', name=action, exact=True)
    slug = main.get_by_role('textbox', name='URL slug', exact=True)
    pencil = main.get_by_role('button', name='Edit URL slug', exact=True)
    expect(heading).to_be_visible()
    expect(main.get_by_role('heading', level=1)).to_have_count(1)
    expect(pencil).to_have_css('border-radius', '0px')

    original = page.viewport_size
    for viewport in (original, {'width': 320, 'height': 640}):
        page.set_viewport_size(viewport)
        heading_box, back_box, save_box = (part.bounding_box() for part in (heading, back, save))
        assert back_box['y'] + back_box['height'] <= heading_box['y']
        assert save_box['x'] > heading_box['x']
        assert back_box['height'] <= save_box['height']
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')

        field, button, icon = (part.bounding_box() for part in (slug, pencil, pencil.locator('svg')))
        assert abs(field['y'] - button['y']) < 1
        assert abs(field['x'] + field['width'] - button['x']) < 1
        assert abs(field['height'] - button['height']) < 1
        assert abs(button['width'] - button['height']) < 1
        for position, size in (('x', 'width'), ('y', 'height')):
            assert abs(icon[position] + icon[size] / 2 - button[position] - button[size] / 2) < 1
    page.set_viewport_size(original)


def exercise(page, base, staff, env):
    url = base + '/api/v1'
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    def button(name):
        return page.get_by_role('button', name=name, exact=True)
    def fill(label, value):
        page.get_by_label(label, exact=True).fill(value)
    def go(section):
        page.goto(base + '/#' + section)
    def post(path, payload, headers=None):
        response = page.request.post(url + path, data=payload, headers=headers)
        assert response.ok, (path, response.status, response.text())
        return response.json()

    go('overview')
    check_sign_in(page, staff)
    fill('Work email', staff['email'])
    fill('Password', staff['password'])
    expect(page.locator('form input')).to_have_count(2)
    button('Sign in').click()
    expect(page.get_by_role('heading', name='Operations overview')).to_be_visible()
    button('Search WorkSpace').click()
    page.get_by_role('dialog',name='Search WorkSpace').get_by_role('searchbox',name='Search records').fill('SM-DG-101')
    product=page.get_by_role('dialog',name='Search WorkSpace').locator('.workspace-records a').first
    name=product.locator('strong').inner_text()
    sku=product.locator('small').inner_text()
    product.click()
    check_product_editor_layout(page, name, 'Save changes')
    expect(page.get_by_label('SKU',exact=True)).to_have_value(sku)
    page.get_by_role('navigation',name='Staff navigation').get_by_role('link',name='Add product',exact=True).click()
    check_product_editor_layout(page, 'Add product', 'Save draft')
    expect(page.get_by_label('SKU',exact=True)).to_have_attribute('readonly','')
    fill('Product name','Vitamin B₁₂®')
    slug=page.get_by_label('URL slug',exact=True)
    expect(slug).to_have_attribute('readonly','')
    expect(slug).to_have_value('vitamin-b12')
    button('Edit URL slug').press('Enter')
    expect(slug).to_be_focused()
    fill('URL slug','test-sku')
    button('Lock URL slug').click()
    for label, value in [('Product name','QA paper pack'),
                         ('Sellable pack','10 sheets'),('Gross price (£)','12'),
                         ('VAT rate (%)','20'),('Manufacturer reference','QA-MFR')]:
        fill(label, value)
    page.get_by_label('Department',exact=True).select_option('human')
    page.get_by_label('Product regime').select_option('ordinary')
    fulfilment=page.get_by_label('Fulfilment method',exact=True)
    fulfilment.select_option('dropshipping')
    expect(page.get_by_label('Supplier SKU / Article number')).to_have_attribute('required','')
    expect(page.get_by_label('Source product URL')).to_have_attribute('required','')
    fulfilment.select_option('own_stock')
    expect(page.get_by_label('Source product URL')).to_have_count(0)
    editor=page.get_by_role('textbox',name='Description',exact=True)
    editor.fill('Test description')
    editor.press('Control+a')
    button('Bold').click()
    expect(editor.locator('strong')).to_have_text('Test description')
    photos=ROOT/'apps/storefront/public/images/catalogue'
    upload=page.get_by_label('Choose images',exact=True)
    upload.set_input_files([photos/'stethoscope.webp',photos/'monitor.webp'])
    first_review=page.get_by_role('dialog',name='Review image 1 of 2',exact=True)
    studio=open_upload_editor(page,first_review,'stethoscope.webp')
    expect(studio.locator('.image-view-status')).to_contain_text('1000 × 1000 px')
    studio.get_by_role('button',name='Presets',exact=True).click()
    studio.get_by_role('button',name='Portrait 1000 × 1250 px').click()
    studio.get_by_role('button',name='Layers',exact=True).click()
    studio.get_by_role('button',name='Add text layer').click()
    studio.get_by_role('button',name='History',exact=True).click()
    studio.get_by_role('button',name='Opened image').click()
    studio.get_by_role('group',name='Editor panels').get_by_role('button',name='Crop',exact=True).click()
    studio.get_by_label('Aspect ratio',exact=True).select_option(label='1:1 Square')
    expect(studio.get_by_label('Aspect ratio',exact=True)).to_have_value('1')
    studio.get_by_label('Aspect ratio',exact=True).select_option(label='4:5 Portrait')
    studio.get_by_role('button',name='Apply crop',exact=True).click()
    studio.get_by_role('button',name='Done',exact=True).click()
    expect(first_review.get_by_text('1000 × 1000 px · WebP',exact=True)).to_be_visible()
    studio=open_upload_editor(page,first_review,'stethoscope.webp')
    expect(studio.locator('.image-view-status')).to_contain_text('800 × 1000 px')
    studio.get_by_role('button',name='Done',exact=True).click()
    expect(first_review.get_by_role('button',name='Edit image',exact=True)).to_be_focused()
    first_review.get_by_role('button',name='Add to gallery',exact=True).click()
    page.get_by_role('dialog',name='Review image 2 of 2',exact=True).get_by_role('button',name='Add to gallery',exact=True).click()
    expect(page.get_by_label('Product name',exact=True)).to_have_value('QA paper pack')
    expect(editor.locator('strong')).to_have_text('Test description')
    gallery=page.get_by_role('list',name='Product gallery')
    expect(gallery.get_by_role('listitem')).to_have_count(2)
    button('Set test-sku-02.webp as primary').click()
    button('Save draft').click()
    expect(page.get_by_role('heading',name='QA paper pack',exact=True)).to_be_visible()
    sku=page.get_by_label('SKU',exact=True).input_value()
    assert sku=='SMH000001'
    image_names=[f'test-sku-{sku}-{i:02}.webp' for i in range(1,4)]
    page.reload()
    expect(page.get_by_role('textbox',name='Description',exact=True).locator('strong')).to_have_text('Test description')
    expect(gallery.get_by_role('listitem').filter(has_text=image_names[1])).to_contain_text('Main image')
    saved=page.request.get(url+'/admin/media?sku='+sku).json()['items']
    assert len(saved)==2
    for asset in saved:
        assert (asset['width'],asset['height'])==(1000,1000)
        assert page.request.get(base+asset['thumbUrl']).ok
        assert (Path(env['SM_MEDIA_DIR'])/'images'/(asset['id']+'.webp')).is_file()
        assert page.request.get(url+'/media/'+asset['id']).status==404
    page.get_by_role('navigation',name='Staff navigation').get_by_role('link',name='Media library').click()
    page.get_by_role('navigation',name='Media views').get_by_role('link',name='Product folders',exact=True).click()
    page.get_by_role('searchbox',name='Search product folders').fill(sku)
    folder=page.locator(f'a.media-folder-card[href="#media/folders/{sku}"]')
    expect(folder).to_contain_text('2 files')
    folder.press('Enter')
    expect(page.get_by_role('navigation',name='Media location')).to_contain_text('QA paper pack')
    expect(page.get_by_role('link',name=f'Edit {image_names[1]} for {sku}',exact=True)).to_be_visible()
    button('List view').press('Space')
    expect(button('List view')).to_have_attribute('aria-pressed','true')
    page.get_by_label('Sort',exact=True).select_option('oldest')
    button('Upload to this folder').press('Enter')
    upload_dialog=page.get_by_role('dialog',name='Upload to this folder')
    upload_dialog.get_by_label('Choose images',exact=True).set_input_files(photos/'gloves.webp')
    folder_review=page.get_by_role('dialog',name='Review image',exact=True)
    expect(folder_review.get_by_role('img',name='Preview of gloves.webp')).to_be_visible()
    page.set_viewport_size({'width':390,'height':844})
    studio=open_upload_editor(page,folder_review,'gloves.webp')
    assert studio.evaluate('element => element.scrollWidth <= element.clientWidth')
    page.keyboard.press('Escape')
    expect(folder_review.get_by_role('button',name='Edit image',exact=True)).to_be_focused()
    studio=open_upload_editor(page,folder_review,'gloves.webp')
    studio.get_by_role('button',name='Done',exact=True).click()
    with page.expect_response(lambda r: r.url.endswith('/admin/media') and r.request.method=='POST') as folder_upload:
        folder_review.get_by_role('button',name='Upload image',exact=True).click()
    assert folder_upload.value.ok
    assert folder_upload.value.json()['sku']==sku
    expect(page.get_by_role('link',name=f'Edit {image_names[2]} for {sku}',exact=True)).to_be_visible()
    page.set_viewport_size({'width':390,'height':844})
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    page.get_by_role('link',name=f'Edit {image_names[2]} for {sku}',exact=True).press('Enter')
    page.get_by_role('link',name='Back to folder',exact=True).press('Enter')
    expect(page.get_by_role('navigation',name='Media location')).to_contain_text('QA paper pack')
    page.set_viewport_size({'width':1366,'height':900})
    page.get_by_role('link',name=sku,exact=True).first.click()
    expect(page.get_by_role('heading',name='Product images',exact=True)).to_be_focused()
    button('Remove '+image_names[0]).click()
    button('Remove '+image_names[2]).click()
    fill('Variant','A4')
    with page.expect_response(lambda r: '/withdraw' in r.url and r.request.method == 'POST') as withdrawal:
        button('Save changes').click()
    assert withdrawal.value.ok
    expect(page.get_by_text('Product saved.', exact=True)).to_be_visible()
    page.get_by_role('link',name='Back to catalogue',exact=True).click()
    check_catalogue_actions(page)
    check_taxonomy(page,base)
    check_structured_authoring(page,base)
    go('catalogue')
    page.get_by_role('searchbox', name='Search catalogue').fill(sku)
    row = page.get_by_role('row').filter(has_text=sku)
    expect(row).to_contain_text('Draft')
    more = row.get_by_role('button', name=f'More actions for {sku}')
    more.focus()
    page.keyboard.press('ArrowDown')
    expect(page.get_by_role('menuitem', name='Product images')).to_be_focused()
    page.keyboard.press('Escape')
    expect(more).to_be_focused()
    more.click()
    page.get_by_role('menuitem', name='Product files').click()
    page.locator('input[name="file"]').set_input_files({'name':'evidence.pdf','mimeType':'application/pdf','buffer':b'%PDF-1.4\nQA\n%%EOF'})
    button('Upload attachment').click()
    expect(page.get_by_role('link',name='evidence.pdf')).to_be_visible()
    page.get_by_label('Attachment type',exact=True).select_option('document')
    page.locator('input[name="file"]').set_input_files({'name':'leaflet.pdf','mimeType':'application/pdf','buffer':b'%PDF-1.4\nLocal leaflet\n%%EOF'})
    button('Upload attachment').click()
    expect(page.get_by_role('link',name='leaflet.pdf')).to_be_visible()
    button('Withdraw leaflet').click()
    fill('Withdrawal reason','Fixture superseded')
    button('Confirm withdrawal').click()
    expect(page.get_by_role('dialog')).to_contain_text('Withdrawn')
    page.keyboard.press('Escape')
    expect(more).to_be_focused()
    more.click()
    page.get_by_role('menuitem', name='Review status').click()
    page.get_by_label('Decision',exact=True).select_option('approved')
    reference=page.locator('#attached-evidence option').first
    reference.wait_for(state='attached')
    fill('Evidence reference',reference.get_attribute('value'))
    fill('Decision reason','Fixture review')
    page.get_by_label('GB',exact=True).check()
    page.get_by_label('Local test payment').check()
    button('Record decision').click()
    expect(row).to_contain_text('Approved')
    row.get_by_role('link',name=f'Edit {sku}',exact=True).press('Enter')
    header=page.locator('.author-toolbar')
    expect(header.get_by_role('heading',name='QA paper pack')).to_be_visible()
    expect(header.get_by_text('Approved',exact=True)).to_be_visible()
    expect(header.get_by_text('Saving edits returns this product to draft.')).to_have_count(0)
    page.set_viewport_size({'width':320,'height':640})
    fill('Variant','A5')
    expect(header.get_by_text('Saving edits returns this product to draft.')).to_be_visible()
    expect(header.get_by_role('button',name='Save changes',exact=True)).to_be_visible()
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    page.set_viewport_size({'width':1366,'height':900})
    go('catalogue')
    page.get_by_role('searchbox',name='Search catalogue').fill(sku)
    published=page.request.get(url+'/catalog/products/test-sku').json()
    assert len(published['images'])==1
    assert published['images'][0]['id']==next(asset['id'] for asset in saved if asset['filename']==image_names[1])
    assert page.request.get(base+published['images'][0]['url']).ok
    more.click()
    page.get_by_role('menuitem', name='Receive stock').click()
    fill('Units received','8')
    fill('Lot reference','TEST-LOT')
    fill('Location','QA shelf')
    button('Record receipt').click()
    expect(row.locator('.catalogue-stock strong')).to_have_text('8')
    expect(row.locator('.catalogue-stock')).to_contain_text('In stock')
    button('Import CSV').click()
    fill('CSV content',f'sku,name,department,pack,pricePence\nTEST-NEW,Paper roll,consumables,1 roll,400\n{sku},Existing,consumables,1 pack,200')
    button('Preview CSV').click()
    expect(page.get_by_role('dialog')).to_contain_text('duplicate')
    button('Import valid drafts').click()
    expect(page.get_by_role('dialog')).to_contain_text('1 draft created')
    button('Close import').click()
    go('stock')
    lot = page.get_by_role('region',name='SKU / lot').get_by_role('row').filter(has_text='TEST-LOT')
    lot.get_by_role('button',name='Quarantine').click()
    fill('Movement reason','Test inspection')
    button('Record movement').click()
    expect(lot).to_contain_text('quarantined')
    lot.get_by_role('button',name='Release').click()
    fill('Movement reason','Inspection completed')
    button('Record movement').click()
    expect(lot).to_contain_text('available')

    go('settings/delivery')
    review_rate = page.get_by_role('button', name='Review Great Britain Standard rate',exact=True)
    check_dismiss_button(page, review_rate, page.get_by_role('dialog', name='Review standard delivery'))
    review_rate.click()
    fill('Gross delivery fee (£)','4.25')
    fill('Free delivery from goods subtotal (£), optional','')
    fill('Delivery VAT rate (%)','5')
    fill('Review reason','Reviewed local fixture rate')
    button('Save reviewed policy').click()
    expect(page.get_by_text('Reviewed local fixture rate')).to_be_visible()
    buy={'territory':'GB','postcode':'SW1A 1AA','delivery':'standard','provider':'local','lines':[{'sku':sku,'quantity':2}]}
    quote = post('/checkout/quote',buy)['quote']
    assert quote['shippingPence']==425 and quote['taxPence']==420
    placed = post('/orders',{**buy,'email':'fixture@example.test','name':'Fixture customer','address':'Test address',
                              'idempotencyKey':'staff-browser-qa-0001','expectedTotalPence':quote['totalPence'],'quoteToken':quote['token']})
    order='/orders/'+placed['order']['id']
    guest={'x-order-token':placed['accessToken']}
    post(order+'/payment',{'outcome':'approved'},guest)
    go('orders')
    fill('Search orders','absent-test-record')
    expect(page.get_by_text('No matching orders.')).to_be_visible()
    fill('Search orders',placed['order']['reference'])
    expect(page.get_by_text('1 matching order',exact=True)).to_be_visible()
    page.get_by_role('link',name='Open order',exact=True).click()
    expect(button('Print pick and pack sheet')).to_be_visible()
    page.emulate_media(media='print')
    expect(page.get_by_role('heading',name='Pick and pack sheet')).to_be_visible()
    expect(page.locator('.packing-sheet')).to_contain_text('TEST-LOT')
    page.emulate_media(media='screen')
    fill(f'Units to ship · {sku}','1')
    fill('Carrier','Test carrier')
    fill('Tracking reference','parcel-1')
    button('Confirm dispatch').click()
    expect(page.get_by_role('dialog')).to_contain_text('parcel-1')
    fill('Carrier','Test carrier')
    fill('Tracking reference','parcel-2')
    button('Confirm dispatch').click()
    expect(page.get_by_role('dialog')).to_contain_text('dispatched')
    post(order+'/return',{'reason':'Fixture return'},guest)
    page.reload()
    fill('Returned units','1')
    button('Receive into quarantine').click()
    expect(page.get_by_role('dialog')).to_contain_text('Returned stock received')
    fill('Refund amount (£)','12')
    fill('Refund reason','One pack returned')
    button('Issue refund').click()
    expect(page.get_by_role('dialog')).to_contain_text('partially refunded')
    go('finance')
    expect(page.get_by_role('heading',name='Payment ledger')).to_be_visible()
    exported = page.request.get(url+'/admin/finance/export')
    assert exported.ok and 'refund' in exported.text()
    csv=exported.text()+'\r\n"extra","capture","100","local","missing-transaction","today"'
    page.get_by_label('Settlement CSV').set_input_files({'name':'settlement.csv','mimeType':'text/csv','buffer':csv.encode()})
    button('Compare with ledger').click()
    expect(page.get_by_text('2 matched · 1 exception')).to_be_visible()
    expect(page.get_by_role('link',name='Download exceptions CSV')).to_be_visible()
    page.get_by_label('Check for ledger entries').check()
    page.get_by_label('Statement provider',exact=True).select_option('local')
    day=time.strftime('%Y-%m-%d',time.gmtime())
    fill('From date (UTC)',day)
    fill('To date (UTC)',day)
    page.get_by_label('Settlement CSV').set_input_files({'name':'empty-statement.csv','mimeType':'text/csv','buffer':b'externalRef,amountPence,kind\r\n'})
    button('Compare with ledger').click()
    expect(page.get_by_text('0 matched · 2 exceptions')).to_be_visible()

    registered=post('/account/register',{'name':'Reviewer test','email':'applicant@example.test','password':'Local-applicant-test-42'})
    post('/account/verify',{'token':registered['devToken']})
    post('/account/professional',{'organisation':'Fixture practice','registration':'Fixture registration'})
    go('professionals')
    button('Open record').click()
    page.get_by_label('Decision',exact=True).select_option('approved')
    fill('Granted entitlement codes (comma-separated)','fixture-instruments')
    button('Record decision').click()
    expect(page.get_by_role('row').filter(has_text='Fixture practice')).to_contain_text('approved')
    customer=page.request.get(url+'/account/session').json()['user']
    assert customer['entitlements']==['fixture-instruments']

    go('system/mail')
    expect(page.get_by_role('heading',name='Service email queue')).to_be_visible()
    expect(page.get_by_text('QA mail recovery',exact=True)).to_be_visible()
    button('Retry delivery').click()
    expect(page.get_by_text('QA mail recovery',exact=True)).to_have_count(0)
    go('team')
    button('Invite staff').click()
    fill('Staff name','QA warehouse')
    fill('Work email','warehouse@example.test')
    page.get_by_label('Role',exact=True).select_option('warehouse')
    button('Create invitation').click()
    token=page.get_by_role('dialog').locator('code').inner_text()
    subprocess.run([NODE,str(ROOT/'apps/worker/src/worker.mjs'),'--once'],cwd=ROOT,env=env,check=True,stdout=subprocess.DEVNULL)
    messages=[json.loads(f.read_text()) for f in Path(env['SILVER_MAILBOX_DIR']).glob('*.json')]
    assert any(m['to']=='warehouse@example.test' and token in m['text'] for m in messages)
    assert any(m['id']=='test-recovery' for m in messages)
    page.keyboard.press('Escape')
    button('Sign out').click()
    button('Accept a staff invitation').click()
    expect(page.get_by_role('heading', name='Accept invitation')).to_be_focused()
    fill('Invitation token',token)
    fill('New password','Local-fixture-password-42')
    expect(page.locator('form input')).to_have_count(2)
    button('Activate staff account').click()
    expect(page.get_by_role('heading',name='Operations overview')).to_be_visible()
    page.set_viewport_size({'width':390,'height':844})
    button('Sign out').click()
    fill('Work email','warehouse@example.test')
    fill('Password','Local-fixture-password-42')
    button('Sign in').click()
    expect(page.get_by_role('heading',name='Operations overview')).to_be_visible()
    button('Open staff navigation').click()
    mobile=page.get_by_role('dialog')
    expect(mobile.get_by_role('link',name='Finance')).to_have_count(0)
    expect(mobile.get_by_role('link',name='Add product')).to_have_count(0)
    expect(mobile.get_by_role('link',name='Media library')).to_have_count(0)
    mobile.get_by_role('link',name='Stock register').click()
    expect(page.get_by_role('heading',name='Stock lots')).to_be_visible()
    go('catalogue')
    page.get_by_role('searchbox', name='Search catalogue').fill(sku)
    expect(page.get_by_role('link', name=f'Edit {sku}')).to_have_count(0)
    page.get_by_role('button', name=f'More actions for {sku}').click()
    expect(page.get_by_role('menuitem')).to_have_text(['Receive stock'])
    page.keyboard.press('Escape')
    assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
    assert not errors, errors


def main():
    with tempfile.TemporaryDirectory(prefix='silver-staff-qa-') as temp:
        api_port, admin_port = port(), port()
        base=f'http://127.0.0.1:{admin_port}'
        api=f'http://127.0.0.1:{api_port}'
        staff=Path(temp)/'staff.json'
        env={**os.environ, 'NODE_ENV':'development', 'PORT':str(api_port), 'API_URL':api,
             'DATABASE_URL':'', 'SILVER_LOCAL_PAYMENTS':'1', 'SILVER_SEED':'1',
             'SILVER_SQLITE_PATH':str(Path(temp)/'test.sqlite'), 'TEST_STAFF_FILE':str(staff),
             'SM_MEDIA_DIR':str(Path(temp)/'media'), 'SM_MEDIA_DRIVER':'local', 'SM_R2_BUCKET':'', 'SILVER_ORIGINS':base,
             'SILVER_MAILBOX_DIR':str(Path(temp)/'mail')}
        with server([NODE,'--input-type=module','-e',START_API],ROOT,env,api+'/api/v1/health'), \
             server([NODE,str(ROOT/'node_modules/vite/bin/vite.js'),'--port',str(admin_port),'--strictPort'],ROOT/'apps/admin',env,base), \
             sync_playwright() as driver:
            browser=driver.chromium.launch()
            try:
                page=browser.new_page(viewport={'width':1366,'height':900})
                page.set_default_timeout(6000)
                exercise(page,base,json.loads(staff.read_text()),env)
            finally:
                browser.close()
    print('Staff desktop and mobile checkout-operations smoke passed.')


if __name__=='__main__':
    main()
