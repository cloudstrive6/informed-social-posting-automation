// Opens the drawing page in InforMed's own Playwright and Chromium: local only, random port, fixed list of files.
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
export const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const REPO = path.resolve(KIT, "../../..");
const FILES = { "/": "page/index.html", "/Montserrat.ttf": "assets/Montserrat.ttf" };
/** Every drawing script, in the order it loads. render.mjs also uses this list, so a change to any of them starts the work again. */
export const PAGES = ["core", "paint", "anatomy", "objects", "objects-more", "stage", "worlds-body", "worlds-tissue", "worlds-places", "worlds-ideas", "worlds-study", "words", "changes", "acts", "film"];
for (const f of PAGES) FILES[`/${f}.js`] = `page/${f}.js`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".ttf": "font/ttf", ".png": "image/png" };

/** onFrame(query, body) receives the raw frames that the page posts back. */
export async function openKit({ onFrame } = {}) {
  const { chromium } = await import("playwright");
  const key = Math.random().toString(36).slice(2);                 // only this page can post frames
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    if (req.method === "POST" && url.pathname === `/frame-${key}` && onFrame) {
      const parts = [];
      req.on("data", d => parts.push(d)); req.on("error", () => {});
      req.on("end", async () => {
        try { await onFrame(url.searchParams, Buffer.concat(parts)); res.writeHead(204); } catch (e) { console.error("frame not saved:", e.message); res.writeHead(500); }
        res.end();
      });
      return;
    }
    const file = url.pathname === "/logo.png" ? path.join(REPO, "brand/logo-horizontal-white.png") : FILES[url.pathname] && path.join(KIT, FILES[url.pathname]);
    if (!file) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] }); res.end(fs.readFileSync(file));
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`, errors = [];
  // the page can't reach the internet: every name but this computer's fails. (Playwright's own blocking would copy every 8 MB frame)
  const browser = await chromium.launch({ args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "--disable-gpu", "--force-color-profile=srgb", "--disable-lcd-text"] });
  return {
    browser, errors, frameUrl: `${base}/frame-${key}`,
    async page() {
      const p = await browser.newPage({ viewport: { width: 800, height: 600 } });
      p.on("pageerror", e => errors.push(e.message));
      await p.goto(base + "/");
      if (errors.length) throw new Error("page error: " + errors[0]);
      return p;
    },
    async close() { await browser.close().catch(() => {}); server.closeAllConnections?.(); server.close(); },
  };
}
