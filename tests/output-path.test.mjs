// The `-o` check of a paid create (lib/output-path.js) beside the bundled CLI's own: the same paths
// pass and the same are refused, with the same words. The CLI runs with a dummy key against a closed
// loopback port, so nothing is sent and no credits are spent: a path it accepts ends in a network error.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { hostCommand, nativeBinary } from "../lib/index.js";
import { checkOutputPath, OUTPUT_NEEDS_WAIT } from "../lib/output-path.js";

const dir = realpathSync(mkdtempSync(join(tmpdir(), "meshy-dsh-output-")));
const ws = join(dir, "workspace");
for (const name of ["done", "models", "files"]) mkdirSync(join(ws, name), { recursive: true });
mkdirSync(join(dir, "elsewhere"));
writeFileSync(join(ws, "done", "meta.json"), "{}");
writeFileSync(join(ws, "models", "model.glb"), "glTF");
writeFileSync(join(ws, "files", "fox.glb"), "glTF");
writeFileSync(join(ws, "files", "cat_meta.json"), "{}");
let links = true;
try {
  symlinkSync(join(dir, "elsewhere"), join(ws, "link"), "dir");
} catch {
  links = false; // Windows without the right to make one.
}
test.after(() => rmSync(dir, { recursive: true, force: true }));

const refusal = (output, opts) => checkOutputPath(ws, output, opts).then(() => null, (err) => err.message);

/** The bundled CLI's error for a create, which it never gets to send. */
function cliError(args) {
  const home = join(dir, "home");
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: home, USERPROFILE: home, MESHY_CONFIG_DIR: join(dir, "config"), MESHY_KEYRING: "file", MESHY_API_KEY: "msy_dummy", MESHY_BASE_URL_V2: "http://127.0.0.1:9/openapi/v2", MESHY_CLI_NO_UPDATE_NOTIFIER: "1", NO_PROXY: "127.0.0.1" };
  const command = hostCommand([...args, "--workspace", ws, "--format", "json", "--no-update-check"]);
  const { stdout } = spawnSync(command.cmd, command.args, { cwd: ws, env: { ...env, ...command.env }, encoding: "utf8" });
  return JSON.parse(stdout).error;
}

const FREE = ["out", "out/", "out/fox.glb", ".", "files", "files/dog.glb", join(ws, "out")];
const TAKEN = ["done", "files/fox.glb", "files/cat.glb", "../out", join(dir, "elsewhere", "fox.glb"), "files/.glb", ...(links ? ["link", "link/fox"] : [])];

test("output path: a new task's files go only where nothing is, inside the workspace", async () => {
  for (const output of FREE) assert.equal(await refusal(output), null, output);
  assert.match(await refusal("done"), /^-o done: .*meta\.json already exists, and a new task's files replace nothing; choose another path \(nothing was submitted\)$/);
  assert.match(await refusal("files/fox.glb"), /fox\.glb already exists/);
  assert.match(await refusal("files/cat.glb"), /cat_meta\.json already exists/);
  assert.match(await refusal("../out"), /is outside /);
  assert.match(await refusal("files/fox.glb/deep"), /^cannot read /);
  if (links) {
    assert.match(await refusal("link"), /is a symbolic link; refusing to write through it$/);
    assert.match(await refusal("link/fox"), /is outside /);
  }
  // `make` says which files it brings: a model there already, or a type it never makes, is refused too.
  assert.equal(await refusal("models"), null);
  assert.match(await refusal("models", { make: true }), /model\.glb already exists/);
  assert.match(await refusal("out/fox.obj", { make: true }), /names none of the files the task can bring/);
  assert.equal(await refusal("out/fox.PNG", { make: true }), null);
});

test("output path: the bundled CLI refuses the same paths, in the same words, before it sends anything", async (t) => {
  if (!nativeBinary()) return t.skip("no meshy binary package for this platform is installed");
  const create = ["text-to-3d", "create", "--prompt", "a red fox"];
  assert.equal(cliError([...create, "-o", "out"]).message, OUTPUT_NEEDS_WAIT);
  for (const output of TAKEN) assert.equal(await refusal(output), cliError([...create, "--wait", "-o", output]).message, output);
  for (const output of FREE) assert.equal(cliError([...create, "--wait", "-o", output]).code, "network", output);
  // `make` words an outside path or a link a little differently; which paths it takes is the same.
  for (const output of [...TAKEN, "models", "out/fox.obj", "out/fox.jpg"]) {
    assert.ok(await refusal(output, { make: true }), output);
    assert.notEqual(cliError(["make", "a red fox", "-o", output]).code, "network", output);
  }
  for (const output of ["out", "out/fox.glb", "out/fox.png"]) {
    assert.equal(await refusal(output, { make: true }), null, output);
    assert.equal(cliError(["make", "a red fox", "-o", output]).code, "network", output);
  }
});
