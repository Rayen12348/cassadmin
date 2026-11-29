# Screenshot every CassAdmin view against the mock server. usage: python3 shoot.py OUTDIR [PORT]
import sys, os, asyncio
from playwright.async_api import async_playwright

out = sys.argv[1]; port = sys.argv[2] if len(sys.argv) > 2 else '8099'
os.makedirs(out, exist_ok=True)
B = f'http://localhost:{port}/'
VIEWS = [
    ('01-dashboard', '#/', None),
    ('02-keyspace', '#/ks/boutique', None),
    ('03-table-browse', '#/ks/boutique/t/produits/browse', 'token'),
    ('04-table-structure', '#/ks/boutique/t/produits/structure', None),
    ('05-table-insert', '#/ks/boutique/t/produits/insert', None),
    ('06-distribution', '#/ks/boutique/t/produits/distribution', None),
    ('07-new-keyspace', '#/new-keyspace', None),
    ('08-new-table', '#/ks/boutique/new-table', None),
    ('09-lab', '#/lab', 'lab'),
    ('10-console', '#/console', 'console'),
    ('11-history', '#/history', None),
    ('12-modal', '#/ks/boutique/t/produits/browse', 'modal'),
]

async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path='/usr/bin/chromium')
        pg = await br.new_page(viewport={'width': 1440, 'height': 900}, device_scale_factor=1)
        errs = []
        pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
        pg.on('pageerror', lambda e: errs.append(str(e)))
        for name, h, act in VIEWS:
            await pg.goto(B + h); await pg.wait_for_timeout(1300)
            if act == 'token':
                await pg.click('#tk'); await pg.wait_for_timeout(600)
            if act == 'lab':
                await pg.click('#runall'); await pg.wait_for_timeout(1200)
            if act == 'console':
                await pg.click('#run') if await pg.query_selector('#run') else None; await pg.wait_for_timeout(700)
            if act == 'modal':
                await pg.click('[data-edit]'); await pg.wait_for_timeout(600)
            await pg.screenshot(path=f'{out}/{name}.png')
        # full-page dashboard
        await pg.goto(B + '#/'); await pg.reload(); await pg.wait_for_timeout(1500)
        await pg.evaluate("document.querySelector('.shell').style.height='auto';document.querySelector('.main').style.height='auto';document.querySelector('.view').style.overflow='visible';document.querySelector('.main').style.overflow='visible';document.body.style.overflow='visible'")
        await pg.screenshot(path=f'{out}/00-dashboard-full.png', full_page=True)
        # narrow
        await pg.set_viewport_size({'width': 420, 'height': 900}); await pg.goto(B + '#/'); await pg.wait_for_timeout(1200)
        await pg.screenshot(path=f'{out}/13-mobile.png')
        print('console errors:', errs[:10])
        await br.close()

asyncio.run(main())
