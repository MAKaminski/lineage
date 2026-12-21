// Records the Lineage explainer from the live site via CDP screencast.
// Output: frames/*.jpg, frames.json [{file, t}], scenes.json [{id, t}] (epoch seconds).
// Run from the work dir: node <repo>/scripts/video/record.mjs  (imports resolve from the repo).
// If the repo's Playwright doesn't match the installed browser, set PW_CHROMIUM to a Chromium binary.
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const BASE = process.env.BASE || 'https://lineage-graph.vercel.app';
const script = JSON.parse(fs.readFileSync('script.json', 'utf8'));
const dur = Object.fromEntries(script.map((s) => [s.id, parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', `vo_${s.id}.wav`]).toString())]));
const PAD = parseFloat(process.env.PAD || '0.55');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CURSOR = `
(() => {
  const add = () => {
    if (document.getElementById('__cur')) return;
    const c = document.createElement('div'); c.id='__cur';
    c.style.cssText='position:fixed;left:0;top:0;width:22px;height:22px;z-index:2147483647;pointer-events:none;transform:translate(-200px,-200px);transition:transform 40ms linear';
    c.innerHTML='<svg width="22" height="22" viewBox="0 0 22 22"><path d="M3 2 L3 18 L7.5 13.8 L10.5 20.5 L13 19.4 L10.1 12.8 L16 12.6 Z" fill="#fff" stroke="#111" stroke-width="1.3" stroke-linejoin="round"/></svg>';
    document.documentElement.appendChild(c);
    const ring = document.createElement('div'); ring.id='__ring';
    ring.style.cssText='position:fixed;left:-20px;top:-20px;width:40px;height:40px;border-radius:50%;border:2px solid rgba(120,200,255,.9);z-index:2147483646;pointer-events:none;opacity:0;transform:scale(.4)';
    document.documentElement.appendChild(ring);
    addEventListener('mousemove', (e) => { c.style.transform = 'translate(' + (e.clientX-3) + 'px,' + (e.clientY-2) + 'px)'; }, true);
    addEventListener('mousedown', (e) => { ring.style.transition='none'; ring.style.left=(e.clientX-20)+'px'; ring.style.top=(e.clientY-20)+'px'; ring.style.opacity='1'; ring.style.transform='scale(.4)'; requestAnimationFrame(()=>{ ring.style.transition='all 420ms ease-out'; ring.style.opacity='0'; ring.style.transform='scale(1.3)'; }); }, true);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', add); else add();
})();`;

function card(title, sub, foot) {
  return `(() => { const o=document.createElement('div'); o.id='__card';
    o.style.cssText='position:fixed;inset:0;z-index:2147483640;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;background:var(--bg,#0b0d10);color:var(--tx,#e8eaed);transition:opacity 600ms ease;opacity:0;text-align:center;padding:0 80px';
    o.innerHTML='<div style="font:600 22px ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--ac,#7cc4ff)"><b>◆</b> lineage</div>'
      + '<div style="font:700 64px/1.05 var(--font-geist-sans),system-ui,sans-serif;letter-spacing:-.03em;max-width:1000px">${title}</div>'
      + '<div style="font:400 24px/1.4 var(--font-geist-sans),system-ui,sans-serif;color:var(--tx2,#a9b0b8);max-width:900px">${sub}</div>'
      + '${foot ? `<div style="margin-top:14px;font:500 22px ui-monospace,Menlo,monospace;color:var(--ac,#7cc4ff)">${foot}</div>` : ''}';
    document.body.appendChild(o); requestAnimationFrame(()=>requestAnimationFrame(()=>{o.style.opacity='1';})); })()`;
}

async function moveTo(page, loc, steps = 18) {
  const b = await loc.boundingBox();
  if (!b) throw new Error('no box for locator');
  await page.mouse.move(b.x + Math.min(b.width / 2, 60), b.y + b.height / 2, { steps });
}
async function clickLoc(page, loc) { await moveTo(page, loc); await sleep(180); await page.mouse.down(); await page.mouse.up(); }

(async () => {
  fs.rmSync('frames', { recursive: true, force: true }); fs.mkdirSync('frames');
  const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5, colorScheme: 'dark' });
  await ctx.addInitScript(CURSOR);
  await ctx.addInitScript(() => { try { localStorage.setItem('theme', 'dark'); } catch {} });
  const page = await ctx.newPage();
  await page.goto(BASE + '/', { waitUntil: 'load' }); await sleep(1500);
  await page.mouse.move(900, 600);

  const cdp = await ctx.newCDPSession(page);
  const frames = [];
  let n = 0;
  cdp.on('Page.screencastFrame', async (f) => {
    const file = `frames/${String(n++).padStart(5, '0')}.jpg`;
    fs.writeFileSync(file, Buffer.from(f.data, 'base64'));
    frames.push({ file, t: f.metadata.timestamp });
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  // Show the intro card before frames start.
  await page.evaluate(card('Every paper you love is built on dozens you&#39;ve never read.', '', ''));
  await sleep(700);
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });

  const scenes = [];
  const scene = async (id, fn, hold = 0) => {  // hold: minimum seconds on screen, for animations longer than the line
    const t0 = Date.now() / 1000; scenes.push({ id, t: t0 });
    await fn();
    const left = t0 + Math.max(dur[id] + PAD, hold) - Date.now() / 1000;
    if (left > 0) await sleep(left * 1000); else console.error(`scene ${id} overran by ${(-left).toFixed(2)}s`);
  };

  await scene('intro', async () => {
    await sleep(2300);
    await page.evaluate(() => { const t = document.querySelector('#__card div:nth-child(2)'); t.style.transition = 'opacity 250ms'; t.style.opacity = '0'; setTimeout(() => { t.innerHTML = 'What if you could <span style="color:var(--ac,#7cc4ff)">see them</span>?'; t.style.opacity = '1'; }, 260); });
    await sleep((dur.intro - 2.3 + 0.2) * 1000);
    await page.evaluate(() => { const o = document.getElementById('__card'); o.style.opacity = '0'; setTimeout(() => o.remove(), 650); });
  });

  const input = page.getByRole('textbox', { name: /^arXiv URL/ });
  await scene('paste', async () => {
    await clickLoc(page, input);
    await page.keyboard.press('Control+A');
    await page.keyboard.type('arxiv.org/abs/1706.03762', { delay: 55 });
    await sleep(500);
    await page.keyboard.press('Enter');
  });

  await scene('graph', async () => {
    await page.waitForURL(/\/abs\/1706\.03762/);
    const replay = page.getByRole('button', { name: /Replay history/ });
    await replay.waitFor();
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.mouse.move(640, 470, { steps: 20 });
    await sleep(300);
    await page.keyboard.press('r');
  }, 7.6);  // the year-by-year replay runs ~6.5 s; let the branches finish merging into the paper

  await scene('blame', async () => { await clickLoc(page, page.getByRole('tab', { name: /blame/i })); await sleep(1600); await page.mouse.move(700, 470, { steps: 30 }); });
  await scene('stakes', async () => { await clickLoc(page, page.getByRole('tab', { name: /stakes/i })); await sleep(1600); await page.mouse.move(640, 420, { steps: 30 }); });

  await scene('author', async () => {
    const box = page.getByRole('textbox', { name: /^arXiv URL/ });
    await clickLoc(page, box);
    await page.keyboard.press('Control+A');
    await page.keyboard.type('Ashish Vaswani', { delay: 60 });
    await sleep(300);
    await page.keyboard.press('Enter');
    const first = page.locator('a[href="/author/A5103024730"]');
    await first.waitFor();
    await sleep(350);
    await clickLoc(page, first);
    await page.getByRole('heading', { name: 'Ashish Vaswani' }).waitFor();
    await sleep(900);
    await page.mouse.wheel(0, 380);
  });

  await scene('walk', async () => {
    const row = page.locator('a[href="/abs/1802.05751"]').first();
    await row.scrollIntoViewIfNeeded();
    await sleep(400);
    await clickLoc(page, row);
    await page.waitForURL(/\/abs\/1802\.05751/);
    await page.getByRole('button', { name: /Replay history/ }).waitFor();
    await sleep(700);
    await page.mouse.move(760, 430, { steps: 30 });
  });

  // v2 (ADR 0014): the Brief on a finance paper with a stored brief (0 model calls while filming), then the live strip and /briefs.
  await scene('brief', async () => {
    const box = page.getByRole('textbox', { name: /^arXiv URL/ });
    await clickLoc(page, box);
    await page.keyboard.press('Control+A');
    await page.keyboard.type('arxiv.org/abs/2612.30145', { delay: 45 });
    await sleep(250);
    await page.keyboard.press('Enter');
    await page.waitForURL(/\/abs\/2612\.30145/);
    await page.locator('[data-paper-view][data-ready]').waitFor();
    await sleep(500);
    await clickLoc(page, page.getByRole('tab', { name: 'brief' }));
    await page.locator('[data-brief-state="ready"]').waitFor();
    await sleep(1800);
    await page.mouse.move(700, 470, { steps: 25 });
    await page.locator('[data-brief-state="ready"]').evaluate((el) => window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 90, behavior: 'smooth' }));
    await sleep(2600);
    await page.mouse.wheel(0, 300);
  }, 9);

  await scene('live', async () => {
    await page.goto(BASE + '/', { waitUntil: 'load' }); await sleep(1500);
    const strip = page.locator('[data-live-briefs]');
    await strip.scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, 120);
    await sleep(1400);
    await clickLoc(page, strip.getByRole('link', { name: /all\s*briefs/ }));
    await page.waitForURL(/\/briefs$/);
    await sleep(600);
    await page.mouse.move(520, 420, { steps: 25 });
  });

  await scene('outro', async () => {
    await page.evaluate(card('Find your favorite papers, what they found, and everything that went into making them.', 'Free · open source', 'lineage-graph.vercel.app'));
  });

  await cdp.send('Page.stopScreencast');
  await sleep(300);
  fs.writeFileSync('frames.json', JSON.stringify(frames));
  fs.writeFileSync('scenes.json', JSON.stringify(scenes));
  console.log(`frames=${frames.length} span=${(frames.at(-1).t - frames[0].t).toFixed(2)}s scenes=${scenes.map((s) => s.id + '@' + (s.t - frames[0].t).toFixed(2)).join(' ')}`);
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
