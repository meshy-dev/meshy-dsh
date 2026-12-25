// The bundle's patch points dsh's filesystem skill provider at the package's skills/ and
// loads the package's own row (lib/index.js and the browser half, lib/client.js). These
// checks cover what dsh reads without running it: the manifest, display metadata, the
// client module wrappers, public-repo hygiene, changelog alignment and the packed file list.
// No CLI or network needed.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, stat } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const pkg = JSON.parse(await readFile(new URL("package.json", root), "utf8"));
const SKILLS = ["meshy-3d-generation", "meshy-3d-printing"];

test("dsh package: the patch scans this package's own skills directory", async () => {
  const patch = await readFile(new URL(pkg.dsh.bundle.patch, root), "utf8");
  assert.match(patch, /name: '@deepseek-ai\/dsh-skill-filesystem'/);
  assert.match(patch, /includeDefaultRoots: false/);
  // The skills path is resolved through this package's own package.json; without
  // that export the bundle installs fine and silently mounts zero skills.
  assert.ok(patch.includes(`resolve('${pkg.name}/package.json')`), "customSkillDirs must resolve this package");
  assert.equal(pkg.exports["./package.json"], "./package.json");
});

test("dsh package: the browser half loads as this package's client module", async () => {
  const patch = await readFile(new URL(pkg.dsh.bundle.patch, root), "utf8");
  // dsh attaches a browser half only to the Loader row named after the bare package.
  assert.match(patch, new RegExp(`name: '${pkg.name}'`));
  assert.equal(pkg.dsh.client.platform, "web");
  assert.equal(pkg.exports["."], "./lib/index.js");
  assert.equal(pkg.exports["./client"], "./lib/client.js");
  const entry = await readFile(new URL("lib/client.js", root), "utf8");
  assert.ok(entry.startsWith(`window.__ModuleLoader__.load({ id: "${pkg.name}", factory:`), "lib/client.js wrapper");
  assert.ok(entry.includes('require.async("./client.viewer.js")'), "the viewer chunk is loaded lazily");
  const viewer = await readFile(new URL("lib/client.viewer.js", root), "utf8");
  assert.ok(viewer.startsWith(`window.__ModuleLoader__.load({id:\`${pkg.name}\`,chunk:\`client.viewer.js\`,`), "lib/client.viewer.js wrapper");
  assert.ok(!/require\("\.\//.test(entry + viewer), "outputs must not require each other synchronously");
});

test("dsh package: titles, descriptions and the icon for Plugin Manager", async () => {
  for (const locale of ["en", "zh"]) {
    const { meta } = JSON.parse(await readFile(new URL(`locale/${locale}.json`, root), "utf8"));
    assert.ok(meta.title && meta.description, `locale/${locale}.json needs meta.title and meta.description`);
  }
  const icon = new URL(pkg.exports["./icon"], root);
  assert.ok((await stat(icon)).size <= 256 * 1024);
  assert.match(await readFile(icon, "utf8"), /^<svg[\s>]/);
});

test("dsh package: npm pack ships the patch, display resources, studio HDR and every skill file", () => {
  const [{ files }] = JSON.parse(execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: root, encoding: "utf8" }));
  const packed = new Set(files.map((f) => f.path));
  for (const path of [
    "package.json",
    "cordis.patch.yml",
    "locale/en.json",
    "locale/zh.json",
    "icon.svg",
    "assets/viewer-env.hdr",
    "lib/index.js",
    "lib/client.js",
    "lib/client.viewer.js",
  ]) {
    assert.ok(packed.has(path), `${path} is not packed`);
  }
  assert.ok(![...packed].some((path) => /^(tests|scripts|src|\.github)\/|^tsdown\.config/.test(path)), "sources and repository tooling must not ship");
  assert.ok(![...packed].some((path) => /^assets\/screenshots\//.test(path)), "README screenshots must not bloat the npm tarball");
  for (const skill of SKILLS) {
    // The host page sits a level deeper; the skills read it whenever they run in DeepSeek Harness.
    for (const ref of ["SKILL.md", "references/setup.md", "references/troubleshooting.md", "references/hosts/deepseek-harness.md"]) {
      assert.ok(packed.has(`skills/${skill}/${ref}`), `skills/${skill}/${ref} is not packed`);
    }
  }
});

test("dsh package: package.json version matches the top version heading of CHANGELOG.md", async () => {
  const changelog = await readFile(new URL("CHANGELOG.md", root), "utf8");
  // An [Unreleased] section may wait above it: bumping the version still needs its own heading.
  const match = changelog.match(/^## \[(?!Unreleased\])([^\]]+)\]/m);
  assert.ok(match, "CHANGELOG.md must have a top version heading like ## [0.4.0]");
  assert.equal(match[1], pkg.version, `CHANGELOG.md top heading (${match[1]}) must match package.json (${pkg.version})`);
});

test("dsh package: public docs and metadata contain no internal terms", async () => {
  // Ticket ids, development hosts and routes, and staff addresses.
  const forbidden = [
    /\b[A-Z]{2,6}-\d{2,}\b/,
    /localhost|127\.0\.0\.1|\bstaging\b/i,
    /\/web\//,
    /@meshy\.(?:ai|cn)\b/i,
  ];

  for (const rel of ["README.md", "README.zh.md", "CHANGELOG.md", "locale/en.json", "locale/zh.json", "package.json"]) {
    const content = await readFile(new URL(rel, root), "utf8");
    for (const re of forbidden) {
      assert.doesNotMatch(content, re, `${rel} must not contain internal term matching ${re}`);
    }
  }
});
