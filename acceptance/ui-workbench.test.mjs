import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(TEST_DIR, "..");
const APP_DIR = path.join(REPO_ROOT, "app");
const DIST_DIR = path.join(APP_DIR, "dist");
const TEMPLATE_APP_DIR = path.join(REPO_ROOT, ".claude", "skills", "argus", "templates", "app");
const PREFERRED_CHROME = "/home/kang/.t3/tools/chrome-headless-shell/linux-arm64/157.0.8103.78/chrome-headless-shell";
const NAV_TIMEOUT_MS = 15000;
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
];
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jsonl": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

function findChromeBinary() {
  if (fs.existsSync(PREFERRED_CHROME)) return PREFERRED_CHROME;
  const baseDir = path.join(os.homedir(), ".t3", "tools", "chrome-headless-shell");
  if (fs.existsSync(baseDir)) {
    const stack = [baseDir];
    while (stack.length > 0) {
      const dir = stack.pop();
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) stack.push(full);
        else if (entry.isFile() && entry.name === "chrome-headless-shell") return full;
      }
    }
  }
  throw new Error("chrome-headless-shell binary not found");
}

function collectFiles(rootDir, currentDir = rootDir) {
  const out = [];
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) out.push(...collectFiles(rootDir, full));
    else if (entry.isFile()) out.push(path.relative(rootDir, full).split(path.sep).join("/"));
  }
  return out.sort();
}

function sha256File(filePath) {
  return createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function startStaticServer(rootDir) {
  const server = http.createServer(async (req, res) => {
    try {
      const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
      const cleanRel = path.posix.normalize(urlPath).replace(/^\/+/, "");
      let filePath = path.join(rootDir, cleanRel);
      if (!filePath.startsWith(rootDir)) {
        res.writeHead(403).end("Forbidden");
        return;
      }
      const stat = await fsp.stat(filePath).catch(() => null);
      if (!stat || stat.isDirectory()) {
        const ext = path.posix.extname(cleanRel);
        if (ext && ext !== ".html") {
          res.writeHead(404).end("Not found");
          return;
        }
        filePath = path.join(rootDir, "index.html");
      }
      const data = await fsp.readFile(filePath);
      res.writeHead(200, { "Content-Type": MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream" });
      res.end(data);
    } catch (err) {
      res.writeHead(500).end(String(err));
    }
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve({ server, baseUrl: `http://127.0.0.1:${server.address().port}` }));
  });
}

async function launchChrome(chromePath) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "argus-cdp-"));
  const env = { ...process.env };
  delete env.DBUS_SESSION_BUS_ADDRESS;
  delete env.DBUS_SYSTEM_BUS_ADDRESS;
  const proc = spawn(
    chromePath,
    [
      "--headless",
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--no-proxy-server",
      "--no-first-run",
      "--no-default-browser-check",
      "--remote-debugging-port=0",
      `--user-data-dir=${userDataDir}`,
      "about:blank",
    ],
    { env, stdio: ["ignore", "pipe", "pipe"] },
  );

  const wsEndpoint = await new Promise((resolve, reject) => {
    let stderr = "";
    const timer = setTimeout(() => reject(new Error(`Chrome startup timeout: ${stderr}`)), NAV_TIMEOUT_MS);
    const onData = (chunk) => {
      stderr += chunk.toString();
      const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    };
    proc.stderr.on("data", onData);
    proc.stdout.on("data", onData);
    proc.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early (${code}): ${stderr}`));
    });
  });

  const ws = new WebSocket(wsEndpoint);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("WebSocket connect timeout")), NAV_TIMEOUT_MS);
    ws.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
    ws.addEventListener("error", (err) => { clearTimeout(timer); reject(err); }, { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  const listeners = new Set();
  ws.addEventListener("message", (event) => {
    const msg = JSON.parse(String(event.data));
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject, timer } = pending.get(msg.id);
      pending.delete(msg.id);
      clearTimeout(timer);
      if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else resolve(msg.result);
    } else {
      for (const fn of listeners) fn(msg);
    }
  });

  function send(method, params = {}, sessionId = undefined) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, NAV_TIMEOUT_MS);
      pending.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
    });
  }

  async function withPage(fn) {
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const errors = [];
    const onMsg = (msg) => {
      if (msg.sessionId !== sessionId) return;
      if (msg.method === "Runtime.exceptionThrown") {
        const d = msg.params?.exceptionDetails;
        errors.push(d?.exception?.description || d?.text || "Runtime exception");
      } else if (msg.method === "Runtime.consoleAPICalled" && msg.params?.type === "error") {
        errors.push((msg.params.args || []).map((a) => a.value ?? a.description ?? "").join(" "));
      }
    };
    listeners.add(onMsg);
    try {
      await send("Page.enable", {}, sessionId);
      await send("Runtime.enable", {}, sessionId);
      const evalJs = async (expression) => {
        const res = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId);
        if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
        return res.result?.value;
      };
      const navigate = async (url, width, height, waitSelector) => {
        errors.length = 0;
        await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false }, sessionId);
        await send("Page.navigate", { url }, sessionId);
        const deadline = Date.now() + NAV_TIMEOUT_MS;
        while (Date.now() < deadline) {
          if (errors.length > 0) {
            const rootChildren = await evalJs("document.querySelector('#root')?.childElementCount ?? 0");
            if (rootChildren === 0) throw new Error(`Page crashed at ${url}: ${errors.join(" | ")}`);
          }
          const ready = await evalJs(
            `(() => (document.readyState === "interactive" || document.readyState === "complete") && (!${JSON.stringify(waitSelector)} || Boolean(document.querySelector(${JSON.stringify(waitSelector)}))))()`,
          );
          if (ready) {
            await evalJs("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))");
            return;
          }
          await new Promise((r) => setTimeout(r, 80));
        }
        throw new Error(`Timed out waiting for ${waitSelector} at ${url}${errors.length ? ` (${errors.join(" | ")})` : ""}`);
      };
      return await fn({ navigate, evalJs, errors });
    } finally {
      listeners.delete(onMsg);
      await send("Target.closeTarget", { targetId }).catch(() => {});
    }
  }

  async function close() {
    ws.close();
    proc.kill("SIGKILL");
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 1500);
      proc.once("exit", () => { clearTimeout(timer); resolve(); });
    });
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }

  return { withPage, close };
}

function loadSyncedTopics() {
  const candidates = [
    path.join(DIST_DIR, "topics", "_index.json"),
    path.join(DIST_DIR, "data", "topics.json"),
    path.join(APP_DIR, "public", "data", "topics.json"),
  ];
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    const list = Array.isArray(data) ? data : data.topics;
    if (Array.isArray(list) && list.length > 0) return list;
  }
  throw new Error("No synced topics manifest found under app/dist");
}

describe("Argus X32 UI workbench real-browser & template parity", () => {
  let serverInfo;
  let browser;
  let decisionSlug;
  let denseGraphSlug;

  before(async () => {
    if (!fs.existsSync(path.join(DIST_DIR, "index.html"))) {
      execFileSync("npm", ["run", "build:app"], { cwd: REPO_ROOT, stdio: "pipe" });
    }
    const topics = loadSyncedTopics().filter((t) => t.status === "accepted");
    assert.ok(topics.length > 0, "Expected at least one accepted topic");
    const withBoard = topics.find((t) => fs.existsSync(path.join(DIST_DIR, "topics", t.slug, "decisions", "decision_board.json")));
    assert.ok(withBoard, "Expected at least one topic with decision_board.json");
    decisionSlug = withBoard.slug;
    denseGraphSlug = topics.find((t) => t.slug !== decisionSlug)?.slug ?? decisionSlug;
    serverInfo = await startStaticServer(DIST_DIR);
    browser = await launchChrome(findChromeBinary());
  });

  after(async () => {
    if (browser) await browser.close();
    if (serverInfo?.server) await new Promise((resolve) => serverInfo.server.close(resolve));
  });

  it("maintains 100% SHA-256 byte-for-byte parity and zero #dafa9c tokens across source and templates", () => {
    const appSrcDir = path.join(APP_DIR, "src");
    const tplSrcDir = path.join(TEMPLATE_APP_DIR, "src");
    const appFiles = collectFiles(appSrcDir);
    assert.deepEqual(collectFiles(tplSrcDir), appFiles);
    for (const rel of appFiles) {
      assert.equal(sha256File(path.join(tplSrcDir, rel)), sha256File(path.join(appSrcDir, rel)), `SHA-256 mismatch: ${rel}`);
    }
    assert.equal(sha256File(path.join(TEMPLATE_APP_DIR, "index.html")), sha256File(path.join(APP_DIR, "index.html")));
    for (const rel of appFiles.filter((f) => f.endsWith(".css") || f.endsWith(".tsx"))) {
      assert.equal(/#dafa9c/i.test(fs.readFileSync(path.join(appSrcDir, rel), "utf8")), false, `Acid-lime in ${rel}`);
    }
  });

  it("renders TopicPicker hub cleanly at 1440x900 and 1280x800 without acid-lime, white pills, or overflow", async () => {
    await browser.withPage(async ({ navigate, evalJs, errors }) => {
      for (const vp of VIEWPORTS) {
        await navigate(`${serverInfo.baseUrl}/`, vp.width, vp.height, ".topic-card");
        const m = await evalJs(`(() => {
          const limeEls = Array.from(document.querySelectorAll("*")).filter((el) => {
            const cs = getComputedStyle(el);
            return [cs.color, cs.backgroundColor, cs.borderTopColor, cs.borderLeftColor, cs.fill, cs.stroke].some((v) => v && v.includes("218, 250, 156"));
          }).length;
          const whitePills = Array.from(document.querySelectorAll(".filter-chip, .graph-dock-chip, .meta-pill, .decision-chip"))
            .filter((el) => getComputedStyle(el).backgroundColor === "rgb(255, 255, 255)").length;
          return { cards: document.querySelectorAll(".topic-card").length, limeEls, whitePills, sw: document.documentElement.scrollWidth, iw: window.innerWidth };
        })()`);
        assert.ok(m.cards >= 1);
        assert.equal(m.limeEls, 0);
        assert.equal(m.whitePills, 0);
        assert.ok(m.sw <= m.iw, `Overflow on / at ${vp.width}x${vp.height}`);
        assert.deepEqual(errors, []);
      }
    });
  });

  it("enforces single chrome, Activity drawer toggle, collision-free graph, dark dock, and hidden FM fit on /t/:slug", async () => {
    const slugs = decisionSlug === denseGraphSlug ? [decisionSlug] : [decisionSlug, denseGraphSlug];
    for (const slug of slugs) {
      await browser.withPage(async ({ navigate, evalJs, errors }) => {
        for (const vp of VIEWPORTS) {
          await navigate(`${serverInfo.baseUrl}/t/${slug}`, vp.width, vp.height, "#graph-svg .node-circle");
          await evalJs(`(async () => {
            const deadline = Date.now() + 5000;
            while (Date.now() < deadline && !document.querySelector(".works-table-grid tbody tr")) await new Promise((r) => setTimeout(r, 60));
            await new Promise((r) => setTimeout(r, 150));
          })()`);
          const s = await evalJs(`(() => {
            const headers = Array.from(document.querySelectorAll("header, .top-chrome"));
            const labels = Array.from(document.querySelectorAll("#graph-svg .node-label"))
              .filter((el) => { const cs = getComputedStyle(el); return cs.display !== "none" && cs.visibility !== "hidden" && parseFloat(cs.opacity || "1") > 0.1; })
              .map((el) => { const r = el.getBoundingClientRect(); return { text: el.textContent || "", left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: r.height }; })
              .filter((r) => r.w > 0 && r.h > 0);
            const overlaps = [];
            for (let i = 0; i < labels.length; i += 1) {
              for (let j = i + 1; j < labels.length; j += 1) {
                const a = labels[i], b = labels[j];
                const ix = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
                const iy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
                if (ix > 0.5 && iy > 0.5) overlaps.push([a.text, b.text]);
              }
            }
            const docks = [
              { el: document.querySelector(".graph-filter-dock"), sel: ".graph-dock-chip" },
              { el: document.querySelector(".filter-strip"), sel: ".filter-chip" },
            ];
            const clipped = [];
            for (const d of docks) {
              if (!d.el) { clipped.push("missing"); continue; }
              const dr = d.el.getBoundingClientRect();
              for (const c of Array.from(d.el.querySelectorAll(d.sel))) {
                const cr = c.getBoundingClientRect();
                if (cr.right > dr.right + 1 || cr.left < dr.left - 1) clipped.push(c.textContent);
              }
            }
            const whiteChips = Array.from(document.querySelectorAll(".filter-chip, .graph-dock-chip")).filter((c) => getComputedStyle(c).backgroundColor === "rgb(255, 255, 255)").length;
            const fmHeaders = Array.from(document.querySelectorAll(".works-table-grid th")).filter((th) => /fm\\s*fit/i.test(th.textContent || "")).length;
            const fmCells = document.querySelectorAll(".works-table-grid .work-cell-potential").length;
            const tr = document.querySelector(".works-table-grid")?.getBoundingClientRect();
            const wr = document.querySelector(".works-table-grid .work-cell-title")?.getBoundingClientRect();
            return {
              headerCount: headers.length,
              headerH: headers[0]?.getBoundingClientRect().height ?? 999,
              hasTimer: /\\b\\d+d\\s*·\\s*\\d+m\\s*·\\s*\\d+s\\b/.test(document.body.innerText),
              floatingTab: document.querySelectorAll(".activity-rail-strip").length,
              drawerBefore: Boolean(document.querySelector("#activity-drawer")),
              visibleLabels: labels.length,
              overlaps,
              clipped,
              whiteChips,
              fmHeaders,
              fmCells,
              workPct: tr && wr && tr.width > 0 ? (wr.width / tr.width) * 100 : 0,
              sw: document.documentElement.scrollWidth,
              iw: window.innerWidth,
            };
          })()`);
          assert.equal(s.headerCount, 1);
          assert.ok(s.headerH <= 58);
          assert.equal(s.hasTimer, false);
          assert.equal(s.floatingTab, 0);
          assert.equal(s.drawerBefore, false);
          assert.ok(s.visibleLabels >= 1);
          assert.deepEqual(s.overlaps, [], `Overlapping labels on ${slug}: ${JSON.stringify(s.overlaps)}`);
          assert.deepEqual(s.clipped, [], `Clipped chips on ${slug}: ${JSON.stringify(s.clipped)}`);
          assert.equal(s.whiteChips, 0);
          assert.equal(s.fmHeaders, 0);
          assert.equal(s.fmCells, 0);
          assert.ok(s.workPct >= 55, `Work column width ${s.workPct.toFixed(1)}% < 55%`);
          assert.ok(s.sw <= s.iw, `Overflow on /t/${slug}`);
          assert.deepEqual(errors, []);

          if (vp.width === 1440) {
            const toggled = await evalJs(`(async () => {
              document.querySelector(".activity-toggle")?.click();
              await new Promise((r) => setTimeout(r, 80));
              const openNow = Boolean(document.querySelector("#activity-drawer"));
              document.querySelector(".activity-rail-collapse")?.click();
              await new Promise((r) => setTimeout(r, 80));
              return { openNow, closedNow: !document.querySelector("#activity-drawer") };
            })()`);
            assert.deepEqual(toggled, { openNow: true, closedNow: true });
          }
        }
      });
    }
  });

  it("renders Multi-Layer JEV Funnel, Conflict Radar, Flip Triggers, and zero raw ASCII arrows on /t/:slug/decisions", async () => {
    await browser.withPage(async ({ navigate, evalJs, errors }) => {
      for (const vp of VIEWPORTS) {
        await navigate(`${serverInfo.baseUrl}/t/${decisionSlug}/decisions`, vp.width, vp.height, '[data-testid="decision-board"]');
        const b = await evalJs(`(() => {
          const headers = document.querySelectorAll("header, .top-chrome");
          const funnel = document.querySelector('[data-testid="jev-funnel"]')?.getBoundingClientRect();
          const radar = document.querySelector('[data-testid="conflict-radar"]')?.getBoundingClientRect();
          return {
            headerCount: headers.length,
            headerH: headers[0]?.getBoundingClientRect().height ?? 999,
            funnelOk: Boolean(funnel && funnel.width > 0 && funnel.height > 0),
            radarOk: Boolean(radar && radar.width > 0 && radar.height > 0),
            options: document.querySelectorAll(".db-dossier").length,
            flips: Array.from(document.querySelectorAll('[data-testid="flip-triggers"]')).filter((el) => el.getBoundingClientRect().height > 0).length,
            rawArrow: / -> /.test(document.body.innerText),
            sw: document.documentElement.scrollWidth,
            iw: window.innerWidth,
          };
        })()`);
        assert.equal(b.headerCount, 1);
        assert.ok(b.headerH <= 58);
        assert.equal(b.funnelOk, true);
        assert.equal(b.radarOk, true);
        assert.ok(b.options >= 1);
        assert.ok(b.flips >= 1);
        assert.equal(b.rawArrow, false);
        assert.ok(b.sw <= b.iw);
        assert.deepEqual(errors, []);
      }
    });
  });

  it("renders single-chrome Synthesis Report with low-contrast inline code tokens and zero collisions on /t/:slug/report", async () => {
    const slugs = decisionSlug === denseGraphSlug ? [decisionSlug] : [decisionSlug, denseGraphSlug];
    for (const slug of slugs) {
      await browser.withPage(async ({ navigate, evalJs, errors }) => {
        for (const vp of VIEWPORTS) {
          await navigate(`${serverInfo.baseUrl}/t/${slug}/report`, vp.width, vp.height, '[data-testid="report-view"] .rv-article');
          const r = await evalJs(`(() => {
            const headers = document.querySelectorAll("header, .top-chrome");
            const codes = Array.from(document.querySelectorAll(".rv-article p code, .rv-article li code"));
            const badAlpha = [], tallCodes = [];
            for (const code of codes) {
              const bg = getComputedStyle(code).backgroundColor;
              const match = bg.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/);
              const alpha = match ? (match[4] !== undefined ? parseFloat(match[4]) : 1) : 0;
              if (alpha > 0.14) badAlpha.push({ text: code.textContent, bg, alpha });
              const pcs = getComputedStyle(code.parentElement || code);
              const lh = parseFloat(pcs.lineHeight) || parseFloat(pcs.fontSize) * 1.6;
              for (const rect of Array.from(code.getClientRects())) {
                if (rect.height > lh * 1.15) tallCodes.push({ text: code.textContent, h: rect.height, lh });
              }
            }
            return { headerCount: headers.length, headerH: headers[0]?.getBoundingClientRect().height ?? 999, codeCount: codes.length, badAlpha, tallCodes, sw: document.documentElement.scrollWidth, iw: window.innerWidth };
          })()`);
          assert.equal(r.headerCount, 1);
          assert.ok(r.headerH <= 58);
          assert.ok(r.codeCount >= 1);
          assert.deepEqual(r.badAlpha, []);
          assert.deepEqual(r.tallCodes, []);
          assert.ok(r.sw <= r.iw);
          assert.deepEqual(errors, []);
        }
      });
    }
  });
});
