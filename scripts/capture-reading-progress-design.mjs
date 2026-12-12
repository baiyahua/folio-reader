import { chromium } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const browser = await chromium.launch({channel:'chrome', headless:true});
const page = await browser.newPage({viewport:{width:860,height:600}, deviceScaleFactor:1});
await page.goto(pathToFileURL(path.resolve('artifacts/reading-progress-design.html')).href);
await page.screenshot({path:'artifacts/ui/folio-reading-progress-design.png',fullPage:true});
await browser.close();
