"""Only use the local, unconfigured guest export. Fresh ephemeral profile per run."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import threading, http.server
from functools import partial

out = Path('docs/run-1249/screens')
out.mkdir(exist_ok=True)
class Static(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass
    def do_GET(self):
        if self.path in ('/wallets','/history','/analytics'):
            self.path='/'
        super().do_GET()

def journey(browser):
    for scheme in ('light','dark'):
        context=browser.new_context(color_scheme=scheme,viewport={'width':412,'height':915},timezone_id='Asia/Dhaka')
        page=context.new_page()
        errors=[]
        page.on('pageerror',lambda ex:errors.append(str(ex)))
        page.goto(url)
        def tap(label):
            page.get_by_text(label,exact=True).first.click(timeout=8000)
        def key(label):
            page.get_by_test_id('key-'+label).click()
        def shot(name):
            page.screenshot(path=str(out/(scheme+'-'+name+'.png')))
        tap('Get Started')
        page.get_by_placeholder('e.g. 12000').fill('3250')
        page.get_by_placeholder('Days').fill('10')
        tap('Continue')
        tap('Continue Offline')
        balance=page.get_by_test_id('balance-0')
        expect(balance).to_have_text('Tk 3,250')
        for n in '250': key(n)
        key('Spend')
        expect(balance).to_have_text('Tk 3,000')
        page.keyboard.type('350+300+300+40')
        expect(page.get_by_test_id('result')).to_have_text('Tk 990')
        # Enter is the keyboard shortcut for Spend: 3,000 - 990 must be stored.
        page.keyboard.press('Enter')
        expect(balance).to_have_text('Tk 2,010')
        # Undo must act on the receipt of this entry, not the earlier 250 one.
        receipt=page.get_by_test_id('receipt')
        expect(receipt).to_contain_text('990')
        tap('Undo')
        expect(balance).to_have_text('Tk 3,000')
        expect(receipt).to_have_count(0,timeout=15000)
        for width,height in [(360,640),(375,667),(844,390),(390,844),(412,915),(768,1024),(1024,768),(1440,900)]:
            page.set_viewport_size({'width':width,'height':height})
            expect(page.get_by_test_id('key-Spend')).to_be_in_viewport(ratio=0.99)
            shot(str(width))
        page.set_viewport_size({'width':412,'height':915})
        # The Menu button opens the menu sheet.
        page.get_by_test_id('nav-Menu').click()
        shot('more')
        page.get_by_label('Close',exact=True).first.click()
        # The More chip opens the details sheet, which holds the note field.
        for n in '10': key(n)
        expression=page.get_by_test_id('expression')
        expect(expression).to_have_text('10')
        page.get_by_label('More categories',exact=True).click()
        note=page.get_by_label('Note',exact=True)
        note.fill('smoke note')
        # Enter inside the note field must not post the draft amount.
        note.press('Enter')
        shot('details')
        page.get_by_label('Close',exact=True).first.click()
        # If that Enter had posted 10, the draft would be empty here and the
        # balance below would be 2,990 instead of 2,900.
        key('0')
        expect(expression).to_have_text('100')
        key('Spend')
        expect(balance).to_have_text('Tk 2,900')
        tap('Undo')
        expect(balance).to_have_text('Tk 3,000')
        page.wait_for_function('navigator.serviceWorker.controller !== null', timeout=15000)
        context.set_offline(True)
        page.reload()
        expect(balance).to_have_text('Tk 3,000')
        if errors: raise AssertionError(errors)
        context.close()

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=True,args=['--disable-crash-reporter'])
    try:
        with http.server.HTTPServer(('127.0.0.1',0),partial(Static,directory='dist/web')) as server:
            url='http://127.0.0.1:'+str(server.server_port)
            th=threading.Thread(target=server.serve_forever,daemon=True)
            th.start()
            try: journey(browser)
            finally: server.shutdown();th.join()
    finally: browser.close()
