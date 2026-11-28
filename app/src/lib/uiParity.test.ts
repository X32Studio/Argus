import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const LIB_DIR = dirname(fileURLToPath(import.meta.url));
const APP_DIR = resolve(LIB_DIR, "../..");
const APP_SRC_DIR = join(APP_DIR, "src");
const REPO_ROOT = resolve(APP_DIR, "..");
const TEMPLATE_APP_DIR = join(REPO_ROOT, ".claude", "skills", "argus", "templates", "app");
const TEMPLATE_SRC_DIR = join(TEMPLATE_APP_DIR, "src");

function collectRelativeFiles(rootDir: string, currentDir = rootDir): string[] {
  const entries = readdirSync(currentDir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = join(currentDir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectRelativeFiles(rootDir, fullPath));
    } else if (entry.isFile()) {
      files.push(relative(rootDir, fullPath).split(sep).join("/"));
    }
  }
  return files.sort();
}

function sha256File(filePath: string): string {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

function buildHashMap(rootDir: string, relFiles: string[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const rel of relFiles) {
    map[rel] = sha256File(join(rootDir, rel));
  }
  return map;
}

describe("UI canonical-to-skill template parity and design invariants", () => {
  it("keeps app/src and .claude/skills/argus/templates/app/src 100% byte-for-byte identical", () => {
    expect(existsSync(TEMPLATE_SRC_DIR)).toBe(true);
    const appFiles = collectRelativeFiles(APP_SRC_DIR);
    const templateFiles = collectRelativeFiles(TEMPLATE_SRC_DIR);
    expect(appFiles.length).toBeGreaterThan(0);
    expect(templateFiles).toEqual(appFiles);
    expect(buildHashMap(TEMPLATE_SRC_DIR, templateFiles)).toEqual(buildHashMap(APP_SRC_DIR, appFiles));
  });

  it("keeps app/index.html and .claude/skills/argus/templates/app/index.html byte-for-byte identical", () => {
    const appIndex = join(APP_DIR, "index.html");
    const templateIndex = join(TEMPLATE_APP_DIR, "index.html");
    expect(existsSync(templateIndex)).toBe(true);
    expect(sha256File(templateIndex)).toBe(sha256File(appIndex));
  });

  it("contains zero #dafa9c acid-lime tokens across CSS and TSX files", () => {
    const styleAndUiFiles = collectRelativeFiles(APP_SRC_DIR).filter(
      (rel) => rel.endsWith(".css") || rel.endsWith(".tsx"),
    );
    expect(styleAndUiFiles.length).toBeGreaterThan(0);
    const offenders: string[] = [];
    for (const rel of styleAndUiFiles) {
      const content = readFileSync(join(APP_SRC_DIR, rel), "utf8");
      if (/#dafa9c\b/i.test(content)) {
        offenders.push(rel);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("enforces the single-header invariant in ReportView and DecisionBoard", () => {
    const heroSource = readFileSync(join(APP_SRC_DIR, "components", "Hero.tsx"), "utf8");
    const reportSource = readFileSync(join(APP_SRC_DIR, "components", "ReportView.tsx"), "utf8");
    const boardSource = readFileSync(join(APP_SRC_DIR, "components", "DecisionBoard.tsx"), "utf8");
    expect(heroSource).toMatch(/<header[\s>]/i);
    expect(reportSource).not.toMatch(/<header[\s>]/i);
    expect(boardSource).not.toMatch(/<header[\s>]/i);
  });

  it("forbids white-background rules on filter chips and docks", () => {
    const files = collectRelativeFiles(APP_SRC_DIR).filter(
      (rel) => rel.endsWith(".css") || rel.endsWith(".tsx"),
    );
    const cssBlockRe = /([^{}]+)\{([^{}]*)\}/g;
    const filterSelectorRe = /filter-chip|filter-pill|filter-strip|graph-filter-dock/i;
    const whiteBgRe = /background(?:-color)?\s*:\s*[^;]*(?:#fff(?:fff)?\b|\bwhite\b|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\)|rgba\(\s*255\s*,\s*255\s*,\s*255\s*,\s*(?:1(?:\.0+)?|0?\.[89]\d*)\s*\))/i;
    let matchedFilterRules = 0;
    const violations: string[] = [];

    for (const rel of files) {
      const content = readFileSync(join(APP_SRC_DIR, rel), "utf8");
      for (const match of content.matchAll(cssBlockRe)) {
        const selector = match[1].trim();
        const body = match[2];
        if (!filterSelectorRe.test(selector)) continue;
        matchedFilterRules += 1;
        if (whiteBgRe.test(body)) {
          violations.push(`${rel}: ${selector}`);
        }
      }
    }

    expect(matchedFilterRules).toBeGreaterThan(0);
    expect(violations).toEqual([]);
  });
});
