// Unit tests for lib/tasks.js and lib/catalog.js: the CLI's own command listing (`meshy schema`),
// journal parsing, per-chat state directories, task cache/concurrency, the account library, bounded
// workspace GLB walk, asset URL filtering, size-capped model streaming, path traversal refusal,
// and the asset index. Task objects are v2 API tasks, as Meshy CLI 1.x prints them.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  assetUrl,
  createLibraryReader,
  createTaskStates,
  glbsOf,
  fetchModel,
  kindOfResource,
  LIBRARY_RESOURCES,
  listModels,
  outputKind,
  readAssetIndex,
  readJournal,
  recordAsset,
  resolveWorkspaceFile,
  resourceOf,
  serveWorkspaceModel,
  sessionStateDir,
  TASK_ID,
  viewOf,
  workFilmUrl,
  workModelUrl,
} from "../lib/tasks.js";
import { classify, createCatalog, parseSchema, taskArgs } from "../lib/catalog.js";
import { SCHEMA, withSchema } from "./fixtures/schema.mjs";

const dir = mkdtempSync(join(tmpdir(), "meshy-dsh-tasks-"));
test.after(() => rmSync(dir, { recursive: true, force: true }));

test("catalog: a task is read with `tasks get`, a Creative Lab stage with its own get; other names are refused", () => {
  const id = "0193aaaa-bbbb-7ccc-8ddd-eeeeffff0001";
  assert.deepEqual(taskArgs("image-to-3d", "get", id), ["tasks", "get", id]);
  assert.deepEqual(taskArgs("rig", "get", id), ["tasks", "get", id]);
  assert.deepEqual(taskArgs("creative-lab.figure.build", "get", id), ["creative-lab", "figure", "build", "get", id]);
  assert.equal(taskArgs("image-to-3d", "get", "-flag-injection"), undefined);
  assert.equal(taskArgs("image-to-3d", "get", "short"), undefined);
  assert.equal(taskArgs("image-to-3d", "delete", id), undefined);
  assert.equal(taskArgs("../x", "get", id), undefined);
  assert.equal(taskArgs("a b", "get", id), undefined);
  assert.equal(TASK_ID.test("--help"), false);
  assert.equal(TASK_ID.test("0190abcd-1234"), true);
});

test("catalog: the listing is read once and kept; a failed read is retried and fails closed meanwhile", async () => {
  let reads = 0;
  let up = false;
  const catalog = createCatalog({ cli: async (args) => { reads++; assert.deepEqual(args, ["schema"]); return up ? SCHEMA : { ok: false, error: { message: "broken" } }; } });
  // Without the listing any create asks; print analyze (billing "none") too.
  assert.equal((await catalog.classify(["print", "analyze", "create", "--model-url", "a.glb"])).paid, true);
  up = true;
  assert.equal((await catalog.classify(["print", "analyze", "create", "--model-url", "a.glb"])).paid, false);
  await catalog.classify(["remesh", "create"]);
  assert.equal(reads, 2);
  assert.equal(parseSchema({ ok: false }), null);
  assert.equal(parseSchema({ ok: true, result: { commands: [{ command: "x; rm -rf /" }] } }), null);
});

test("catalog: what needs approval follows the CLI's contract", () => {
  const items = parseSchema(SCHEMA);
  const c = (argv) => classify(argv, items);
  // make spends, except a dry run; help never does.
  assert.deepEqual(c(["make", "a red fox"]), { paid: true, long: true, resource: null, verb: null });
  assert.equal(c(["make", "a red fox", "--dry-run"]).paid, false);
  assert.equal(c(["make", "--help"]).paid, false);
  // An API create that may charge asks; it returns once accepted, unless it waits.
  assert.deepEqual(c(["image-to-3d", "create", "--image-url", "a.png"]), { paid: true, long: false, resource: "image-to-3d", verb: "create" });
  assert.deepEqual(c(["image-to-3d", "create", "--image-url", "a.png", "--wait", "-o", "out"]), { paid: true, long: true, resource: "image-to-3d", verb: "create" });
  assert.equal(c(["image-to-3d", "create", "--image-url", "a.png", "--dry-run"]).paid, false);
  assert.equal(c(["image-to-3d", "create", "--help"]).paid, false);
  // The row a create's task shows as is its v2 task type.
  assert.equal(c(["rigging", "create", "--input-task-id", "x"]).resource, "rig");
  assert.equal(c(["animations", "create", "--rig-task-id", "x"]).resource, "animate");
  assert.equal(c(["print", "multi-color", "create", "--input-task-id", "x"]).resource, "print-multi-color");
  // Billing "none" does not ask.
  assert.equal(c(["print", "analyze", "create", "--model-url", "a.glb"]).paid, false);
  // Creative Lab is not in the listing: its create asks, its wait runs long.
  assert.deepEqual(c(["creative-lab", "figure", "build", "create", "--input-task-id", "x"]), { paid: true, long: false, resource: "creative-lab.figure.build", verb: "create" });
  assert.deepEqual(c(["creative-lab", "figure", "prototype", "create", "--image-url", "a.png", "--wait"]).long, true);
  assert.deepEqual(c(["creative-lab", "figure", "build", "wait", "0190abcdef1234"]), { paid: false, long: true, resource: "creative-lab.figure.build", verb: "wait" });
  // An option before the verb hides which word is the verb (a profile named "get"): any create asks.
  assert.equal(c(["creative-lab", "--profile", "get", "figure", "build", "create", "--input-task-id", "x"]).paid, true);
  assert.equal(c(["creative-lab", "--profile", "work", "figure", "build", "wait", "0190abcdef1234"]).paid, false);
  // It decides only the approval: a wait still runs as a wait (in the background), here with `-o create`.
  assert.deepEqual(c(["creative-lab", "--profile", "work", "figure", "build", "wait", "0190abcdef1234", "-o", "create"]), { paid: true, long: true, resource: null, verb: "wait" });
  assert.equal(c(["creative-lab", "--profile", "get", "figure", "build", "create", "--input-task-id", "x", "--wait"]).long, true);
  // A profile named like a verb is not the verb: a create stays a create, run at once without --wait.
  for (const p of ["wait", "get"]) {
    assert.deepEqual(c(["creative-lab", "--profile", p, "figure", "build", "create", "--input-task-id", "x"]), { paid: true, long: false, resource: null, verb: "create" });
    assert.deepEqual(c(["creative-lab", "--profile", p, "figure", "build", "create", "--input-task-id", "x", "--wait"]), { paid: true, long: true, resource: null, verb: "create" });
  }
  // `schema` only reads the CLI's listing, even about a create.
  assert.equal(c(["schema", "image-to-3d", "create"]).paid, false);
  assert.equal(c(["schema", "print", "analyze", "create"]).paid, false);
  // Following a task runs long and is free; reading one is neither.
  assert.deepEqual(c(["tasks", "wait", "0190abcdef1234"]), { paid: false, long: true, resource: null, verb: "wait" });
  assert.deepEqual(c(["tasks", "stream", "0190abcdef1234"]), { paid: false, long: true, resource: null, verb: "stream" });
  assert.deepEqual(c(["tasks", "get", "0190abcdef1234"]), { paid: false, long: false, resource: null, verb: "get" });
  assert.equal(c(["balance", "get"]).paid, false);
  assert.equal(c(["download", "0190abcdef1234"]).paid, false);
  // A create the listing does not know asks (fail closed), and so does a POST it lists without billing.
  assert.equal(c(["future-thing", "create"]).paid, true);
  assert.equal(classify(["new-thing", "create"], [{ name: "new-thing.create", tokens: ["new-thing", "create"], method: "POST", billing: null }]).paid, true);
  // api: only GET runs without asking; an unclear method asks.
  assert.equal(c(["api", "GET", "/v2/balance"]).paid, false);
  assert.equal(c(["api", "get", "/v2/balance"]).paid, false);
  assert.equal(c(["api", "POST", "/v2/text-to-3d"]).paid, true);
  assert.equal(c(["api", "--data", "{}", "GET", "/x"]).paid, true);
});

test("catalog: every delete needs approval, typed, Creative Lab or through api, and spends nothing", () => {
  const items = parseSchema(SCHEMA);
  const c = (argv) => classify(argv, items);
  const id = "0190abcdef1234";
  assert.deepEqual(c(["tasks", "delete", id]), { paid: false, deletes: true, long: false, resource: null, verb: "delete" });
  assert.deepEqual(c(["creative-lab", "figure", "build", "delete", id]), { paid: false, deletes: true, long: false, resource: "creative-lab.figure.build", verb: "delete" });
  assert.deepEqual(c(["api", "DELETE", `/v2/tasks/${id}`]), { paid: false, deletes: true, long: false, resource: null, verb: null });
  // However it is written: an option before the verb or the method, a lowercase method, no listing.
  for (const argv of [["tasks", "--profile", "work", "delete", id], ["tasks", "--debug", "delete", id], ["creative-lab", "--profile", "get", "figure", "build", "delete", id], ["creative-lab", "--profile", "create", "figure", "build", "delete", id], ["api", "delete", `/v2/tasks/${id}`], ["api", "--profile", "work", "DELETE", `/v2/tasks/${id}`], ["tasks", "delete", id, "--dry-run=false"], ["tasks", "delete", "--", id, "--dry-run"]]) {
    assert.equal(c(argv).deletes, true, argv.join(" "));
  }
  assert.equal(classify(["tasks", "delete", id], null).deletes, true);
  assert.equal(classify(["new-thing", "delete", id], [{ name: "new-thing.delete", tokens: ["new-thing", "delete"], method: "DELETE", billing: null }]).deletes, true);
  // A dry run, help and the listing delete nothing; the word elsewhere is no delete.
  for (const argv of [["tasks", "delete", id, "--dry-run"], ["tasks", "delete", "--help"], ["schema", "tasks", "delete"], ["creative-lab", "figure", "build", "delete", id, "--dry-run"], ["download", id, "-o", "delete"], ["make", "delete"], ["api", "POST", "/v2/text-to-3d", "--data", "DELETE"], ["creative-lab", "--profile", "delete", "figure", "build", "create", "--input-task-id", id]]) {
    assert.equal(c(argv).deletes, undefined, argv.join(" "));
  }
});

test("catalog: only help or a dry run the CLI surely takes as such is free; --wait as the CLI parses it", () => {
  const items = parseSchema(SCHEMA);
  const c = (argv) => classify(argv, items);
  const create = ["image-to-3d", "create", "--image-url"];
  // Free: the bare option last, after a word, a switch, `--name=value` or `-o` with its value attached.
  assert.equal(c(["make", "a red fox", "--dry-run"]).paid, false);
  assert.equal(c(["make", "a red fox", "-oout", "--dry-run"]).paid, false);
  assert.equal(c(["make", "a red fox", "--dry-run=false", "--dry-run"]).paid, false);
  assert.equal(c([...create, "a.png", "--wait", "--dry-run"]).paid, false);
  assert.equal(c([...create, "a.png", "--wait", "--dry-run"]).long, false, "a dry run starts no job");
  assert.equal(c([...create, "a.png", "--title=x", "--dry-run"]).paid, false);
  assert.equal(c(["make", "a red fox", "-h"]).paid, false);
  assert.equal(c(["--help"]).paid, false);
  // Anything else asks: not last, a value form, after `--`, or right after an option that may take it as its value.
  assert.equal(c(["make", "a red fox", "--dry-run", "--dry-run=false"]).paid, true);
  assert.equal(c(["make", "a red fox", "--dry-run", "--wait"]).paid, true);
  assert.equal(c([...create, "a.png", "--dry-run=1"]).paid, true);
  assert.equal(c(["make", "--help", "-h=false"]).paid, true);
  assert.equal(c(["make", "--", "--dry-run"]).paid, true);
  assert.equal(c(["make", "--", "a red fox", "--dry-run"]).paid, true);
  assert.equal(c([...create, "--dry-run"]).paid, true);
  assert.equal(c([...create, "--help"]).paid, true);
  assert.equal(c(["make", "a red fox", "-o", "--dry-run"]).paid, true);
  assert.equal(c(["make", "a red fox", "-ho", "--dry-run"]).paid, true, "-h then -o, which takes the next word");
  // --wait: on or unsure runs in the background, off does not.
  assert.equal(c([...create, "a.png", "--wait=1"]).long, true);
  assert.equal(c([...create, "a.png", "--wait", "--wait=false"]).long, false);
  assert.equal(c([...create, "a.png", "--title", "--wait"]).long, true);
  // A later `--wait=false` the CLI may take as a value, or one after `--`, does not turn it off.
  assert.equal(c([...create, "a.png", "--wait", "--title", "--wait=false"]).long, true);
  assert.equal(c([...create, "a.png", "--wait", "--", "x", "--wait=false"]).long, true);
});

test("tasks: resourceOf names a row by its v2 task type, from a type or a create command", () => {
  assert.equal(resourceOf("image-to-3d.create"), "image-to-3d");
  assert.equal(resourceOf("rigging.create"), "rig");
  assert.equal(resourceOf("rigging.check.create"), "rig-check");
  assert.equal(resourceOf("animations"), "animate");
  assert.equal(resourceOf("print.repair.create"), "print-repair");
  assert.equal(resourceOf("text-to-3d-preview"), "text-to-3d");
  assert.equal(resourceOf("text-to-3d-refine"), "text-to-3d");
  assert.equal(resourceOf("creative-lab.figure.build.create"), "creative-lab.figure.build");
  // What the 0.8 CLI recorded passes as it is.
  assert.equal(resourceOf("multi-color-print"), "multi-color-print");
  assert.equal(resourceOf(null), null);
});

test("tasks: each chat's CLI state lives in its own folder under .meshy/sessions", () => {
  assert.equal(sessionStateDir("/ws", "4c4f01a8-15b6"), join("/ws", ".meshy", "sessions", "4c4f01a8-15b6"));
  assert.equal(sessionStateDir("/ws", "../../etc"), join("/ws", ".meshy", "sessions", "__.._etc"));
  assert.equal(sessionStateDir("/ws", ".."), join("/ws", ".meshy", "sessions", "_"));
  assert.equal(sessionStateDir("/ws", undefined), join("/ws", ".meshy", "sessions", "unknown"));
});

test("tasks: assetUrl allows only https on meshy.ai / meshy.cn hosts", () => {
  assert.equal(assetUrl("https://assets.meshy.ai/a.glb"), "https://assets.meshy.ai/a.glb");
  assert.equal(assetUrl("https://cdn.meshy.cn/b.png"), "https://cdn.meshy.cn/b.png");
  assert.equal(assetUrl("http://assets.meshy.ai/a.glb"), null);
  assert.equal(assetUrl("https://evil-meshy.ai/a.glb"), null);
  assert.equal(assetUrl("https://meshy.ai.evil.com/a.glb"), null);
  assert.equal(assetUrl("https://user:pass@assets.meshy.ai/a.glb"), null);
});

test("tasks: readJournal parses valid records newest first and ignores malformed files", async () => {
  const jdir = join(dir, "journal");
  mkdirSync(join(jdir, "locks"), { recursive: true });
  writeFileSync(join(jdir, "op-old.json"), JSON.stringify({
    schema_version: 1, operation_id: "op-old", resource: "text-to-3d", state: "accepted", task_id: "0190old12345", started_at: "2026-11-20T00:00:00Z",
  }));
  // As Meshy CLI 1.x writes it: the create command, the endpoint, fingerprints.
  writeFileSync(join(jdir, "op-new.json"), JSON.stringify({
    schema_version: 1, operation_id: "op-new", state: "accepted", resource: "rigging.create", endpoint: "/v2/rigging", api_origin: "https://api.meshy.ai",
    credential_fingerprint: "ab", payload_fingerprint: "cd", started_at: "2026-11-26T00:00:00Z", updated_at: "2026-11-26T00:00:01Z",
    task_id: "0190new12345", request_id: null, http_status: 202, error: null, pid: 1, cli_version: "1.0.1",
  }));
  writeFileSync(join(jdir, "broken.json"), "{not-json");
  writeFileSync(join(jdir, ".hidden.json"), JSON.stringify({
    schema_version: 1, operation_id: "hidden", resource: "text-to-3d", state: "accepted", started_at: "2026-11-26T01:00:00Z",
  }));

  const all = await readJournal(jdir);
  assert.deepEqual(all.map((r) => [r.operationId, r.resource]), [["op-new", "rig"], ["op-old", "text-to-3d"]]);
  assert.equal(all[0].apiOrigin, "https://api.meshy.ai");
  const filtered = await readJournal(jdir, { since: Date.parse("2026-11-25T00:00:00Z") });
  assert.deepEqual(filtered.map((r) => r.operationId), ["op-new"]);
});

test("tasks: a bound task whose profile and active sign-in both stop reading it does not show its old state", async () => {
  let revoked = false;
  let profileReads = 0;
  const states = createTaskStates({
    catalog: createCatalog({ cli: async () => SCHEMA }),
    cli: async (args) => {
      if (args.includes("--profile=team")) profileReads++;
      if (args.includes("--profile=team") && !revoked) return { ok: true, result: { task: { id: args[2], type: "text-to-3d", status: "SUCCEEDED", progress: 100 } } };
      return { ok: false, error: { code: "auth", message: "not accepted", http_status: 401 } };
    },
  });
  states.bind("0190bound00001", "team");
  // The first binding stands: a later call does not move the task to another profile.
  states.bind("0190bound00001", "other");
  assert.equal(states.profileOf("0190bound00001"), "team");
  assert.equal((await states.get("text-to-3d", "0190bound00001")).view?.status, "SUCCEEDED");
  // A finished bound task is read with its profile again, not answered from the first read.
  assert.equal((await states.get("text-to-3d", "0190bound00001")).view?.status, "SUCCEEDED");
  assert.equal(profileReads, 2);
  // Its profile loses access with the read still warm: the next ordinary read no longer shows it.
  revoked = true;
  const after = await states.get("text-to-3d", "0190bound00001");
  assert.equal(profileReads, 3);
  assert.equal(after.view, undefined);
  assert.match(after.failed, /not accepted/);
});

test("tasks: a task the API answers 404 for no longer shows the state it had; another failed read keeps it", async () => {
  let clock = 1000;
  let answer = "ok";
  const states = createTaskStates({
    catalog: createCatalog({ cli: async () => SCHEMA }),
    now: () => clock,
    cli: async (args) => answer === "ok"
      ? { ok: true, result: { task: { id: args[2], type: "text-to-3d", status: "SUCCEEDED", progress: 100 } } }
      : answer === "gone"
        ? { ok: false, error: { code: "not_found", message: "Task not found", http_status: 404 } }
        : { ok: false, error: { code: "network", message: "connection reset" } },
  });
  assert.equal((await states.get("text-to-3d", "0190expired01")).view?.status, "SUCCEEDED");
  // A passing failure keeps the finished state.
  answer = "flaky";
  clock += 11 * 60_000;
  const flaky = await states.get("text-to-3d", "0190expired01");
  assert.equal(flaky.view?.status, "SUCCEEDED");
  assert.match(flaky.failed, /connection reset/);
  // Past the API's retention the task answers 404: no view, so the Studio falls back to its files.
  answer = "gone";
  clock += 11 * 60_000;
  const gone = await states.get("text-to-3d", "0190expired01");
  assert.equal(gone.view, undefined);
  assert.equal(gone.notFound, true);
});

test("tasks: a read the active sign-in started before the task was bound is not shared with a read under its profile", async () => {
  let release;
  const states = createTaskStates({
    catalog: createCatalog({ cli: async () => SCHEMA }),
    cli: (args) => args.includes("--profile=team")
      ? Promise.resolve({ ok: true, result: { task: { id: args[2], type: "text-to-3d", status: "SUCCEEDED", progress: 100 } } })
      : new Promise((resolveRead) => { release = () => resolveRead({ ok: false, error: { code: "forbidden", message: "Creative Lab takes an API key", http_status: 403 } }); }),
  });
  const before = states.get("text-to-3d", "0190bound00004");
  states.bind("0190bound00004", "team");
  const after = states.get("text-to-3d", "0190bound00004");
  await new Promise((resolveTick) => setImmediate(resolveTick));
  release();
  assert.match((await before).failed, /takes an API key/);
  assert.equal((await after).view?.status, "SUCCEEDED");
});

test("tasks: a CLI that cannot start is a failed read: a bound read still falls back, and keeps the profile's failure", async () => {
  let active = "reads";
  const states = createTaskStates({
    catalog: createCatalog({ cli: async () => SCHEMA }),
    cli: async (args) => {
      if (args.includes("--profile=team")) return { ok: false, error: { code: "auth", message: "key revoked", http_status: 401 } };
      if (active === "throws") throw new Error("spawn meshy ENOENT");
      return { ok: true, result: { task: { id: args[2], type: "text-to-3d", status: "SUCCEEDED", progress: 100 } } };
    },
  });
  states.bind("0190bound00002", "team");
  assert.equal((await states.get("text-to-3d", "0190bound00002")).view?.status, "SUCCEEDED");
  active = "throws";
  const both = await states.get("text-to-3d", "0190bound00002", { fresh: true });
  assert.equal(both.view, undefined);
  assert.match(both.failed, /key revoked/);

  // The profile's own read cannot start either: the active sign-in still reads the task.
  const spawnless = createTaskStates({
    catalog: createCatalog({ cli: async () => SCHEMA }),
    cli: async (args) => {
      if (args.includes("--profile=team")) throw new Error("spawn meshy EMFILE");
      return { ok: true, result: { task: { id: args[2], type: "text-to-3d", status: "SUCCEEDED", progress: 100 } } };
    },
  });
  spawnless.bind("0190bound00003", "team");
  assert.equal((await spawnless.get("text-to-3d", "0190bound00003")).view?.status, "SUCCEEDED");
});

test("tasks: every binding lasts as long as the reader", () => {
  const states = createTaskStates({ catalog: createCatalog({ cli: async () => SCHEMA }), cli: async () => ({ ok: true, result: {} }) });
  for (let i = 0; i < 1200; i++) states.bind(`0190bind${String(i).padStart(6, "0")}`, "team");
  assert.equal(states.profileOf("0190bind000000"), "team");
  assert.equal(states.profileOf("0190bind001199"), "team");
});

test("tasks: createTaskStates caches live/terminal states and enforces concurrency limit", async () => {
  let clock = 1000;
  let inFlight = 0;
  let maxInFlight = 0;
  let calls = 0;
  const states = createTaskStates({
    catalog: createCatalog({ cli: async () => SCHEMA }),
    now: () => clock,
    liveMs: 4000,
    doneMs: 60_000,
    concurrency: 2,
    cli: async (args) => {
      calls++;
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 15));
      inFlight--;
      assert.deepEqual(args.slice(0, 2), ["tasks", "get"]);
      const id = args[2];
      return {
        ok: true,
        result: {
          task: {
            id,
            type: "text-to-3d",
            status: id.includes("done") ? "SUCCEEDED" : "IN_PROGRESS",
            progress: id.includes("done") ? 100 : 50,
            input: {},
            output: id.includes("done") ? { model_urls: { glb: "https://assets.meshy.ai/ok.glb" } } : null,
          },
        },
      };
    },
  });

  // Deduplicated concurrent requests + max 2 concurrency across 4 tasks
  const [a1, a2] = await Promise.all([
    states.get("text-to-3d", "0190running11"),
    states.get("text-to-3d", "0190running11"),
    states.get("text-to-3d", "0190running22"),
    states.get("text-to-3d", "0190done12345"),
  ]);
  assert.equal(a1.view.progress, 50);
  assert.equal(a2.view.progress, 50);
  assert.equal(maxInFlight, 2);
  assert.equal(calls, 3);

  // Within liveMs: cached
  clock += 2000;
  await states.get("text-to-3d", "0190running11");
  assert.equal(calls, 3);

  // Past liveMs: re-reads running, keeps done cached
  clock += 3000;
  await states.get("text-to-3d", "0190running11");
  await states.get("text-to-3d", "0190done12345");
  assert.equal(calls, 4);
});

test("tasks: each reader drops what it kept when the sign-in changes, and keeps nothing read across a change", async () => {
  let who = "a";
  const NOW = 1_800_000_000_000;
  const started = { get: 0, list: 0 }, held = [];
  let hold = false;
  const cli = async (args) => {
    const as = who; // the CLI reads with the sign-in in place when it starts
    started[args[1]]++;
    if (hold) await new Promise((r) => held.push(r));
    return args[1] === "get"
      ? { ok: true, result: { task: { id: args[2], type: "text-to-3d", status: "SUCCEEDED", progress: 100, input: { prompt: as }, output: null } } }
      : { ok: true, result: { data: [{ id: `0190${as}000001`, type: "text-to-3d-preview", status: "SUCCEEDED", progress: 100, input: {}, output: { model_urls: { glb: "https://assets.meshy.ai/x.glb" } }, created_at: NOW - 1000 }], has_more: false } };
  };
  const states = createTaskStates({ cli, catalog: createCatalog({ cli: async () => SCHEMA }), account: () => who });
  const reader = createLibraryReader({ cli, now: () => NOW, account: () => who });
  const read = async () => [(await states.get("text-to-3d", "0190chest12345")).view.prompt, (await reader.list()).items[0].taskId];

  // The host's sign-in turns never come back; here one does, to see that the change dropped it.
  assert.deepEqual(await read(), ["a", "0190a000001"]);
  who = "b";
  await read();
  who = "a";
  assert.deepEqual(await read(), ["a", "0190a000001"]);
  assert.deepEqual(started, { get: 3, list: 3 });

  // Reads asked for as A that end after B has read and kept its own are not kept: B still gets B's.
  hold = true;
  const asA = Promise.all([states.get("text-to-3d", "0190chest12345", { fresh: true }), reader.list({ refresh: true })]);
  for (let i = 0; held.length < 2; i++) if (i > 1000) throw new Error("a read never reached the CLI"); else await new Promise((r) => setImmediate(r));
  hold = false;
  who = "b";
  assert.deepEqual(await read(), ["b", "0190b000001"]);
  held.forEach((r) => r());
  await asA;
  assert.deepEqual(await read(), ["b", "0190b000001"]);
});

test("tasks: a refused task read changes only the entry it took, never another sign-in's", async () => {
  let who = "a", clock = 0, calls = 0, answer = null, hold = false;
  const held = [];
  const REFUSED = { ok: false, error: { code: "auth", http_status: 401, message: "The API refused the credential." } };
  const cli = async (args) => {
    const as = who, n = ++calls, given = answer; // the CLI reads with the sign-in in place when it starts
    answer = null;
    if (hold) await new Promise((r) => held.push(r));
    return given ?? { ok: true, result: { task: { id: args[2], type: "text-to-3d", status: "SUCCEEDED", progress: 100, input: { prompt: `${as}${n}` }, output: null } } };
  };
  const states = createTaskStates({ cli, catalog: createCatalog({ cli: async () => SCHEMA }), now: () => clock, doneMs: 1000, account: () => who });
  const prompt = async (opts) => (await states.get("text-to-3d", "0190chest12345", opts)).view.prompt;
  // A read that reaches the CLI, is held while `meanwhile` runs, then is refused.
  const refusedAfter = async (opts, meanwhile) => {
    answer = REFUSED;
    hold = true;
    const reading = states.get("text-to-3d", "0190chest12345", opts);
    for (let i = 0; !held.length; i++) if (i > 1000) throw new Error("the read never reached the CLI"); else await new Promise((r) => setImmediate(r));
    hold = false;
    await meanwhile();
    held.pop()();
    assert.match((await reading).failed, /refused/);
  };

  // A read as A, refused after B has read and kept its own: B keeps B's (A's is not put back).
  assert.equal(await prompt(), "a1");
  clock += 2000; // past A's entry: the next read as A goes to the CLI
  await refusedAfter({}, async () => { who = "b"; assert.equal(await prompt(), "b3"); });
  assert.equal(await prompt(), "b3");
  // A fresh read refused after a newer one kept its state leaves that state.
  await refusedAfter({ fresh: true }, async () => assert.equal(await prompt({ fresh: true }), "b5"));
  assert.equal(await prompt(), "b5");
  // Refused over an entry out of date, a read answers with its task and puts the entry back: a
  // failure next still shows the task.
  clock += 2000;
  answer = REFUSED;
  const refused = await states.get("text-to-3d", "0190chest12345");
  assert.deepEqual([refused.view?.prompt, refused.failed], ["b5", "The API refused the credential."]);
  answer = { ok: false, error: { code: "network", message: "offline" } };
  const failed = await states.get("text-to-3d", "0190chest12345");
  assert.deepEqual([failed.view?.prompt, failed.failed], ["b5", "offline"]);
  assert.equal(calls, 7);
});

test("tasks: createLibraryReader reads one page of tasks, keeps the library's rows, sorts and caches", async () => {
  let cliCalls = 0;
  let lastArgs = null;
  let signedIn = true;
  let failing = null;
  const NOW = 1_800_000_000_000;
  const DAY = 24 * 3600_000;
  const TYPES = ["retexture", "rig", "animate", "multi-image-to-3d", "image-to-3d", "text-to-3d-preview", "text-to-image", "image-to-image"];
  const output = (type) => type.endsWith("image") ? { image_urls: ["https://assets.meshy.ai/x.png"] }
    : type === "rig" ? { rigged_character_glb_url: "https://assets.meshy.ai/r.glb", rigged_character_fbx_url: null, basic_animations: null }
      : type === "animate" ? { animation_glb_url: "https://assets.meshy.ai/a.glb" }
        : { model_urls: { glb: "https://assets.meshy.ai/x.glb" }, thumbnail_url: "https://assets.meshy.ai/t.png" };
  const task = (id, type, extra) => ({ id, type, status: "SUCCEEDED", progress: 100, input: { prompt: `${type} prompt` }, output: output(type), created_at: NOW - 3600_000, finished_at: null, expires_at: null, consumed_credits: 5, task_error: null, ...extra });
  const reader = createLibraryReader({
    now: () => NOW,
    cli: async (args) => {
      cliCalls++;
      lastArgs = args;
      // The API answers a type it does not know with a 400, which the CLI reports as `validation`.
      const type = args.includes("--type") ? args[args.indexOf("--type") + 1] : null;
      if (type && !["text-to-3d", "image-to-3d", "multi-image-to-3d", "remesh", "rig", "animate", "retexture", "text-to-image", "image-to-image"].includes(type)) {
        return { ok: false, error: { code: "validation", message: "GET /v2/tasks returned 400: unknown type", http_status: 400 } };
      }
      if (!signedIn) return { ok: false, error: { code: "auth", message: "No credentials found." } };
      if (failing) return failing;
      return {
        ok: true,
        result: {
          data: [
            ...TYPES.map((type, i) => task(`0190lib${String(i).padStart(7, "0")}`, type, { created_at: NOW - (i + 1) * 3600_000 })),
            // Past the API's 3-day retention (no expires_at: counted from finished_at).
            task("0190old0000001", "image-to-3d", { created_at: NOW - 4 * DAY, finished_at: NOW - 3 * DAY - 1 }),
            // expires_at already passed, though created recently.
            task("0190gone000001", "image-to-3d", { expires_at: NOW - 1000 }),
            // Not a library row: a remesh, and a print check that made nothing to show.
            task("0190remesh0001", "remesh"),
          ],
          has_more: true,
        },
      };
    },
  });

  const first = await reader.list();
  assert.equal(first.authenticated, true);
  assert.equal(first.retentionDays, 3);
  // Models and images both, newest first; each item says which it is. Expired ones are gone.
  assert.deepEqual(first.items.map((i) => i.resource), ["retexture", "rig", "animate", "multi-image-to-3d", "image-to-3d", "text-to-3d", "text-to-image", "image-to-image"]);
  assert.deepEqual(first.items.map((i) => i.kind), ["model", "model", "model", "model", "model", "model", "image", "image"]);
  assert.equal(first.items[5].type, "text-to-3d-preview");
  assert.equal(first.items[4].prompt, "image-to-3d prompt");
  assert.equal(first.items[4].thumbnail, "https://assets.meshy.ai/t.png");
  assert.equal(first.items[0].expiresAt, NOW - 3600_000 + 3 * DAY);
  assert.equal(cliCalls, 1);
  assert.deepEqual(lastArgs, ["tasks", "list", "--page-size", "100"]);

  // Cached hit; one resource asks the API for that type alone, so other tasks cannot crowd it out.
  await reader.list();
  assert.equal(cliCalls, 1);
  const rigs = await reader.list({ resource: "rig" });
  assert.deepEqual(lastArgs, ["tasks", "list", "--page-size", "100", "--type", "rig"]);
  assert.deepEqual(rigs.items.map((i) => i.taskId), ["0190lib0000001"]);
  // The 0.8 name of the row still filters, and the rows answer with the v2 name.
  const legacy = await reader.list({ resource: "rigging", refresh: true });
  assert.deepEqual(lastArgs, ["tasks", "list", "--page-size", "100", "--type", "rig"]);
  assert.deepEqual(legacy.items.map((i) => [i.taskId, i.resource]), [["0190lib0000001", "rig"]]);

  // A list the CLI could not read is an error, not an empty account, and is not cached.
  for (const out of [
    { ok: false, error: { code: "server", message: "GET /v2/tasks returned 503" } },
    { ok: true, result: {} },
    // A sign-in without this route's permission is a failed read, not a signed-out account
    // (both CLI 1.2.0's `server` and newer CLI's `auth` classification for 403).
    { ok: false, error: { code: "server", message: "GET /v2/tasks returned 403: the credential lacks task:task:read (scope_not_granted)", http_status: 403 } },
    { ok: false, error: { code: "auth", message: "GET /v2/tasks returned 403: Missing required scope", http_status: 403, details: { code: "scope_not_granted", required_scopes: ["task:task:read"] } } },
    { ok: false, error: { code: "auth", message: "GET /v2/tasks returned 403: IP not authorized", http_status: 403, details: { code: "ip_not_authorized" } } },
    { ok: false, error: { code: "auth", message: "GET /v2/tasks returned 403: Team access denied", http_status: 403, details: { code: "team_access_denied" } } },
    { ok: false, error: { code: "validation", message: "GET /v2/tasks returned 403: forbidden input", http_status: 403 } },
  ]) {
    failing = out;
    await assert.rejects(() => reader.list({ limit: 5 }), (err) => err.statusCode === 502);
  }
  failing = null;
  const calls = cliCalls;
  assert.equal((await reader.list({ limit: 5 })).items.length, 5);
  assert.equal(cliCalls, calls + 1, "the failure was not cached");

  // Refresh bypasses cache; auth error reports authenticated: false
  signedIn = false;
  const unauth = await reader.list({ limit: 10, refresh: true });
  assert.deepEqual(unauth, { authenticated: false, items: [], retentionDays: 3 });

  // Any type the API lists filters, as before 1.x, `remesh` included; 0.8 names still work.
  signedIn = true;
  const remeshes = await reader.list({ resource: "remesh" });
  assert.deepEqual(lastArgs, ["tasks", "list", "--page-size", "100", "--type", "remesh"]);
  assert.deepEqual(remeshes.items.map((i) => [i.taskId, i.resource]), [["0190remesh0001", "remesh"]]);
  await reader.list({ resource: "animations" });
  assert.deepEqual(lastArgs.slice(-2), ["--type", "animate"]);
  // A type the API does not know is a 400, from the CLI's answer; a name that is no type at all
  // is refused before the CLI runs.
  await assert.rejects(() => reader.list({ resource: "bad-resource" }), (err) => err.statusCode === 400 && /unsupported library resource/.test(err.message));
  const before = cliCalls;
  for (const resource of ["creative-lab.figure.build", "Rig", "--type"]) {
    await assert.rejects(() => reader.list({ resource }), (err) => err.statusCode === 400, resource);
  }
  assert.equal(cliCalls, before);
});

test("tasks: a library query for one type asks for it exactly, and the 0.8 print names still work", async () => {
  const NOW = 1_800_000_000_000;
  let lastArgs = null;
  const task = (id, type, at) => ({ id, type, status: "SUCCEEDED", progress: 100, input: {}, output: { model_urls: { glb: "https://assets.meshy.ai/x.glb" } }, created_at: at, finished_at: null, expires_at: null, consumed_credits: 5, task_error: null });
  const data = [task("0190refine0001", "text-to-3d-refine", NOW - 1000), task("0190preview001", "text-to-3d-preview", NOW - 2000), task("0190single0001", "text-to-3d", NOW - 2500), task("0190repair0001", "print-repair", NOW - 3000)];
  const reader = createLibraryReader({ now: () => NOW, cli: async (args) => { lastArgs = args; return { ok: true, result: { data, has_more: false } }; } });
  // A stage of Text to 3D is asked for and kept exactly; the newer refine cannot take its place.
  const previews = await reader.list({ resource: "text-to-3d-preview", limit: 1 });
  assert.deepEqual(lastArgs.slice(-2), ["--type", "text-to-3d-preview"]);
  assert.deepEqual(previews.items.map((i) => [i.taskId, i.type, i.resource]), [["0190preview001", "text-to-3d-preview", "text-to-3d"]]);
  const refines = await reader.list({ resource: "text-to-3d-refine" });
  assert.deepEqual(lastArgs.slice(-2), ["--type", "text-to-3d-refine"]);
  assert.deepEqual(refines.items.map((i) => i.taskId), ["0190refine0001"]);
  // `text-to-3d` takes all of Text to 3D.
  const all3d = await reader.list({ resource: "text-to-3d" });
  assert.deepEqual(lastArgs.slice(-2), ["--type", "text-to-3d"]);
  assert.deepEqual(all3d.items.map((i) => i.taskId), ["0190refine0001", "0190preview001", "0190single0001"]);
  for (const [old, type] of [["multi-color-print", "print-multi-color"], ["analyze-printability", "print-analyze"], ["repair-printability", "print-repair"], ["auto-split", "print-split"]]) {
    await reader.list({ resource: old });
    assert.deepEqual(lastArgs.slice(-2), ["--type", type], old);
  }
  const repairs = await reader.list({ resource: "repair-printability", refresh: true });
  assert.deepEqual(repairs.items.map((i) => [i.taskId, i.resource]), [["0190repair0001", "print-repair"]]);
  // A command name still reads as the type it creates, as before.
  for (const [command, type] of [["print.repair", "print-repair"], ["rig.create", "rig"], ["text-to-3d.create", "text-to-3d"]]) {
    await reader.list({ resource: command, refresh: true });
    assert.deepEqual(lastArgs.slice(-2), ["--type", type], command);
  }
  // A printability report has only its report: a query for its type keeps it, under its 0.8 name
  // or its v2 type; the library itself still leaves out tasks with nothing to show.
  const report = { ...task("0190report0001", "print-analyze", NOW - 1000), output: { printability: { status: "ok" } } };
  const empty = { ...task("0190empty00001", "text-to-3d", NOW - 2000), output: {} };
  const reports = createLibraryReader({ now: () => NOW, cli: async () => ({ ok: true, result: { data: [report, empty], has_more: false } }) });
  for (const resource of ["analyze-printability", "print-analyze"]) {
    const found = await reports.list({ resource });
    assert.deepEqual(found.items.map((i) => [i.taskId, i.kind]), [["0190report0001", "none"]], resource);
  }
  assert.deepEqual((await reports.list()).items, []);
});

test("tasks: listModels walks workspace boundedly, includes .meshy/models, skips node_modules and symlinks", async () => {
  const ws = join(dir, "ws-models");
  mkdirSync(join(ws, "meshy_output"), { recursive: true });
  mkdirSync(join(ws, ".meshy", "models"), { recursive: true });
  mkdirSync(join(ws, ".hidden"), { recursive: true });
  mkdirSync(join(ws, "node_modules", "pkg"), { recursive: true });
  writeFileSync(join(ws, "meshy_output", "a.glb"), "aaa");
  writeFileSync(join(ws, "meshy_output", "print.3mf"), "PK");
  writeFileSync(join(ws, ".meshy", "models", "b.glb"), "bbb");
  writeFileSync(join(ws, ".hidden", "secret.glb"), "ccc");
  writeFileSync(join(ws, "node_modules", "pkg", "dep.glb"), "ddd");
  const outside = join(dir, "outside.glb");
  writeFileSync(outside, "outside");
  symlinkSync(outside, join(ws, "linked.glb"));

  const models = await listModels(ws);
  const names = models.map((m) => m.file).sort();
  assert.deepEqual(names, [".meshy/models/b.glb", "meshy_output/a.glb", "meshy_output/print.3mf"]);
});

test("tasks: workspace path resolution refuses traversal, symlinks escaping workspace, and non-glb preview", async () => {
  const ws = join(dir, "ws-safe");
  mkdirSync(join(ws, "sub"), { recursive: true });
  writeFileSync(join(ws, "sub", "ok.glb"), "glb-data");
  writeFileSync(join(ws, "sub", "print.3mf"), "3mf-data");
  writeFileSync(join(ws, "sub", "notes.txt"), "text");
  const secret = join(dir, "secret.glb");
  writeFileSync(secret, "secret");
  symlinkSync(secret, join(ws, "escape.glb"));

  const ok = await resolveWorkspaceFile(ws, "sub/ok.glb", { allowedExts: new Set([".glb"]) });
  assert.equal(ok.rel, "sub/ok.glb");

  await assert.rejects(() => resolveWorkspaceFile(ws, "../secret.glb"), /escapes/);
  await assert.rejects(() => resolveWorkspaceFile(ws, "escape.glb"), /escapes/);
  await assert.rejects(() => resolveWorkspaceFile(ws, "sub/notes.txt", { allowedExts: new Set([".glb"]) }), /unsupported file extension/);

  const res = await serveWorkspaceModel(ws, "sub/ok.glb");
  assert.equal(res.headers.get("content-type"), "model/gltf-binary");
  assert.equal(await res.text(), "glb-data");
  const print = await serveWorkspaceModel(ws, "sub/print.3mf");
  assert.equal(print.headers.get("content-type"), "model/3mf");
  await assert.rejects(() => serveWorkspaceModel(ws, "sub/notes.txt"), /unsupported file extension/);
  await assert.rejects(() => serveWorkspaceModel(ws, "sub/ok.glb", { max: 2 }), /too large/);
});

test("tasks: fetchModel refuses non-Meshy hosts and enforces streaming byte cap", async () => {
  await assert.rejects(() => fetchModel("https://evil.example/a.glb"), /not a Meshy asset URL/);

  const fakeFetch = async () => new Response(new Uint8Array(100), { status: 200, headers: { "content-length": "100" } });
  const ok = await fetchModel("https://assets.meshy.ai/ok.glb", { max: 200, fetchImpl: fakeFetch });
  assert.equal((await ok.arrayBuffer()).byteLength, 100);

  await assert.rejects(() => fetchModel("https://assets.meshy.ai/big.glb", { max: 50, fetchImpl: fakeFetch }), /too large/);

  // Undisclosed content-length still capped while streaming
  const streamFetch = async () => new Response(new ReadableStream({
    start(c) { c.enqueue(new Uint8Array(40)); c.enqueue(new Uint8Array(40)); c.close(); },
  }), { status: 200 });
  const res = await fetchModel("https://assets.meshy.ai/stream.glb", { max: 50, fetchImpl: streamFetch });
  await assert.rejects(() => res.arrayBuffer(), /too large/);

  // The declared size goes along only when asked, and only for a body that passes through unpacked.
  assert.equal(ok.headers.get("x-model-size"), null);
  const sized = await fetchModel("https://cdn.meshy.ai/w.glb", { max: 200, fetchImpl: fakeFetch, withSize: true });
  assert.equal(sized.headers.get("x-model-size"), "100");
  const packedFetch = async () => new Response(new Uint8Array(100), { status: 200, headers: { "content-length": "60", "content-encoding": "gzip" } });
  const packed = await fetchModel("https://cdn.meshy.ai/w.glb", { max: 200, fetchImpl: packedFetch, withSize: true });
  assert.equal(packed.headers.get("x-model-size"), null);
  const unsized = await fetchModel("https://cdn.meshy.ai/w.glb", { max: 200, fetchImpl: streamFetch, withSize: true });
  assert.equal(unsized.headers.get("x-model-size"), null);

  // Closing the layer while it loads: the page's request ends, and so does the CDN download.
  let upstream;
  const watchFetch = async (_url, init) => { upstream = init.signal; return new Response(new Uint8Array(10), { status: 200 }); };
  const page = new AbortController();
  await fetchModel("https://cdn.meshy.ai/w.glb", { fetchImpl: watchFetch, signal: page.signal });
  assert.equal(upstream.aborted, false);
  page.abort();
  assert.equal(upstream.aborted, true, "the CDN download is cancelled with the page's request");
});

test("tasks: a Showcase model address comes only from a known work, on the asked site's CDN", () => {
  assert.equal(workModelUrl("gildedOwl", "global"), "https://cdn.meshy.ai/meshy-connectors/dsh/works/gilded-owl/model-full.glb");
  assert.equal(workModelUrl("gildedOwl", "cn"), "https://cdn.meshy.cn/meshy-connectors/dsh/works/gilded-owl/model-full.glb");
  assert.equal(workModelUrl("gildedOwl", null), "https://cdn.meshy.ai/meshy-connectors/dsh/works/gilded-owl/model-full.glb");
  for (const work of ["iceQueen", "constructor", "__proto__", "../gilded-owl", "gilded-owl", ""]) assert.equal(workModelUrl(work, "global"), null, work);
});

test("tasks: a Showcase work's other models come only by their listed ids; any other is refused", () => {
  const W = "meshy-connectors/dsh/works";
  assert.equal(workModelUrl("oldWoman", "global", "nu"), `https://cdn.meshy.ai/${W}/old-woman/model-nu.glb`);
  assert.equal(workModelUrl("oldWoman", "cn", "ai"), `https://cdn.meshy.cn/${W}/old-woman/model-ai.glb`);
  assert.equal(workModelUrl("oldWoman", "global", "le"), `https://cdn.meshy.ai/${W}/old-woman/model-le.glb`);
  assert.equal(workModelUrl("oldWoman", "global", "xi"), `https://cdn.meshy.ai/${W}/old-woman/model-full.glb`);
  // None named: the work's first.
  assert.equal(workModelUrl("oldWoman", "global"), `https://cdn.meshy.ai/${W}/old-woman/model-full.glb`);
  assert.equal(workModelUrl("goblinKid", "global", "full"), null, "the goblin kid is shown by its film");
  for (const variant of ["", "NU", "model-nu.glb", "../model-nu", "constructor", "__proto__", "toString", "hasOwnProperty", "full"]) {
    assert.equal(workModelUrl("oldWoman", "global", variant), null, variant);
  }
  for (const variant of ["nu", "xi", "constructor"]) assert.equal(workModelUrl("gildedOwl", "global", variant), null, variant);
});

test("tasks: a Showcase film address comes only from a work without a model, on the asked site's CDN", () => {
  assert.equal(workFilmUrl("zenCorner", "cn"), "https://cdn.meshy.cn/meshy-connectors/dsh/works/zen-corner/demo-hd.mp4");
  assert.equal(workFilmUrl("ladyM", undefined), "https://cdn.meshy.ai/meshy-connectors/dsh/works/lady-m/demo-hd.mp4");
  for (const work of ["gildedOwl", "constructor", "__proto__", "../lady-m", "lady-m", "", null]) assert.equal(workFilmUrl(work, "global"), null, String(work));
});


test("tasks: the asset index records tasks atomically and keeps concurrent writes", async () => {
  const ws = join(dir, "ws-index");
  mkdirSync(ws, { recursive: true });
  assert.deepEqual(await readAssetIndex(ws), {});
  await Promise.all(Array.from({ length: 8 }, (_, i) => recordAsset(ws, `0190idx${String(i).padStart(7, "0")}`, {
    resource: "text-to-3d", title: `Item ${i}`, file: `meshy_output/item-${i}.glb`, files: [`meshy_output/item-${i}.glb`],
  })));
  const index = await readAssetIndex(ws);
  assert.equal(Object.keys(index).length, 8);
  assert.deepEqual(index["0190idx0000003"], {
    resource: "text-to-3d", kind: null, title: "Item 3", file: "meshy_output/item-3.glb", files: ["meshy_output/item-3.glb"], createdAt: index["0190idx0000003"].createdAt,
  });
  // A later download merges into the entry and keeps the task's first name; what it produced is
  // recorded once known; a bad id is ignored; no temp files are left behind.
  await recordAsset(ws, "0190idx0000003", { files: ["meshy_output/item-3.fbx"], file: "meshy_output/item-3.fbx", title: "Waiting for item 3", kind: "model" });
  let entry = (await readAssetIndex(ws))["0190idx0000003"];
  assert.equal(entry.title, "Item 3");
  assert.equal(entry.kind, "model");
  // Files accumulate; the one the Studio opens stays the most previewable (a GLB over an FBX).
  assert.deepEqual(entry.files, ["meshy_output/item-3.glb", "meshy_output/item-3.fbx"]);
  assert.equal(entry.file, "meshy_output/item-3.glb");
  // A later 3MF does not replace the GLB either; a "nothing" read never downgrades a model.
  await recordAsset(ws, "0190idx0000003", { files: ["meshy_output/item-3.3mf"], file: "meshy_output/item-3.3mf", kind: "none" });
  entry = (await readAssetIndex(ws))["0190idx0000003"];
  assert.equal(entry.file, "meshy_output/item-3.glb");
  assert.equal(entry.files.length, 3);
  assert.equal(entry.kind, "model");
  // Without a GLB, a 3MF is preferred over an image.
  await recordAsset(ws, "0190idx0000099", { files: ["out/p.png", "out/p.3mf"], file: "out/p.png" });
  assert.equal((await readAssetIndex(ws))["0190idx0000099"].file, "out/p.3mf");
  assert.equal(await recordAsset(ws, "--bad", { file: "x" }), null);
  assert.deepEqual(readdirSync(join(ws, ".meshy")), ["dsh-assets.json"]);
  assert.equal(statSync(join(ws, ".meshy", "dsh-assets.json")).mode & 0o777, 0o600);
  assert.ok(existsSync(join(ws, ".meshy", "dsh-assets.json")));
});

test("tasks: outputKind reads what a task produced; kindOfResource only guesses for a running one", () => {
  const task = (output, status = "SUCCEEDED") => ({ id: "0190abc12345", type: "x", status, input: {}, output });
  assert.equal(outputKind(viewOf(task({ model_urls: { "3mf": "https://assets.meshy.ai/m.3mf" } }))), "model");
  assert.equal(outputKind(viewOf(task({ rigged_character_glb_url: "https://assets.meshy.ai/r.glb" }))), "model");
  assert.equal(outputKind(viewOf(task({ image_urls: ["https://assets.meshy.ai/a.png"] }))), "image");
  // A printability report: finished, nothing to show.
  assert.equal(outputKind(viewOf(task({ printability: { status: "ok" }, metrics: {} }))), "none");
  assert.equal(outputKind(viewOf(task(null, "IN_PROGRESS"))), null);
  assert.equal(outputKind(null), null);
  // A URL the plugin will not fetch still says what the task made.
  assert.equal(outputKind(viewOf(task({ model_urls: { glb: "http://example.com/m.glb" } }))), "model");
  assert.equal(outputKind(viewOf(task({ image_urls: ["http://example.com/a.png"] }))), "image");
  assert.equal(kindOfResource("text-to-image"), "image");
  assert.equal(kindOfResource("image-to-image"), "image");
  assert.equal(kindOfResource("multi-image-to-3d"), "model");
  assert.equal(kindOfResource("analyze-printability"), "model");
});

// Outputs as the API sends them when the account's plan, or the sign-in, may not download the files
// freely (the CLI's own test shapes): the previews keep their links, every file field is there
// without one.
const WITHHELD_MODEL = { model_urls: {}, thumbnail_url: "https://assets.meshy.ai/preview.png", alpha_thumbnail_url: null, texture_urls: [{ base_color: null, metallic: null }] };
const WITHHELD_RIG = { rigged_character_glb_url: null, rigged_character_fbx_url: null, basic_animations: { walking_glb_url: null, walking_fbx_url: null, running_glb_url: null, walking_armature_glb_url: null } };
const WITHHELD_ANIMATION = { animation_glb_url: null, animation_fbx_url: null };

test("tasks: a finished task whose model files came without links made a model, with nothing to fetch", () => {
  const task = (output, status = "SUCCEEDED", type = "image-to-3d") => ({ id: "0190free000001", type, status, input: {}, output });
  for (const [name, output, type] of [
    ["a model", WITHHELD_MODEL, "image-to-3d"],
    ["a web-only preview in a GLB field", { model_urls: { glb: "https://assets.meshy.ai/m.meshy?x=1" } }, "image-to-3d"],
    ["a web-only rig", { rigged_character_glb_url: "https://assets.meshy.ai/m.meshy" }, "rig"],
    ["a model listing its formats without links", { model_urls: { glb: null, fbx: null }, thumbnail_url: null }, "text-to-3d-refine"],
    ["a rig", WITHHELD_RIG, "rig"],
    ["an animation", WITHHELD_ANIMATION, "animate"],
  ]) {
    const v = viewOf(task(output, "SUCCEEDED", type));
    assert.equal(outputKind(v), "model", name);
    assert.equal(v.withheld, true, name);
    assert.equal(v.glb, null, name);
    assert.equal(v.printFile, null, name);
    assert.deepEqual(v.variants, [], name);
    assert.deepEqual(v.formats, [], name);
  }
  // Its preview still shows.
  assert.equal(viewOf(task(WITHHELD_MODEL)).thumbnail, "https://assets.meshy.ai/preview.png");

  // Not one: a running task, one with its links, a depth-map relief (its map is its file), a report.
  for (const [name, t, kind] of [
    ["running", task(WITHHELD_MODEL, "IN_PROGRESS"), null],
    ["linked", task({ model_urls: { glb: "https://assets.meshy.ai/m.glb" } }), "model"],
    ["depth map", task({ model_urls: {}, depth_map_url: "https://assets.meshy.ai/d.png", thumbnail_url: "https://assets.meshy.ai/p.png" }, "SUCCEEDED", "relief"), "none"],
    ["previews only", task({ thumbnail_url: "https://assets.meshy.ai/p.png", alpha_thumbnail_url: null, thumbnail_urls: { front: null } }), "none"],
    ["a file linked in a list", task({ model_urls: {}, files: [{ file_url: "https://assets.meshy.ai/m.glb" }] }), "none"],
    ["a clip the API does not hand out", task({ processed_animation_fps_fbx_url: null }, "SUCCEEDED", "animate"), "none"],
    ["report", task({ printability: { ok: true }, issues: [] }, "SUCCEEDED", "print-analyze"), "none"],
  ]) {
    const v = viewOf(t);
    assert.equal(v.withheld, false, name);
    assert.equal(outputKind(v), kind, name);
  }
});

test("tasks: the library lists models whose files came without links, with their previews; a report stays out", async () => {
  const NOW = 1_800_000_000_000;
  const task = (id, type, output) => ({ id, type, status: "SUCCEEDED", progress: 100, input: {}, output, created_at: NOW - 60_000, finished_at: NOW - 30_000, expires_at: null, consumed_credits: 0, task_error: null });
  const reader = createLibraryReader({
    now: () => NOW,
    cli: async () => ({
      ok: true,
      result: {
        data: [
          task("0190free000001", "image-to-3d", WITHHELD_MODEL),
          task("0190free000002", "rig", WITHHELD_RIG),
          task("0190free000003", "animate", WITHHELD_ANIMATION),
          task("0190free000004", "print-analyze", { printability: { ok: true } }),
        ],
        has_more: false,
      },
    }),
  });
  const { items } = await reader.list();
  assert.deepEqual(items.map((i) => [i.taskId, i.resource, i.kind, i.withheld, i.model]), [
    ["0190free000001", "image-to-3d", "model", true, false],
    ["0190free000002", "rig", "model", true, false],
    ["0190free000003", "animate", "model", true, false],
  ]);
  assert.equal(items[0].thumbnail, "https://assets.meshy.ai/preview.png");
});

test("tasks: a task with only a print file keeps its 3MF host-side as the model to show", () => {
  const v = viewOf({ id: "0190abc12345", type: "print-multi-color", status: "SUCCEEDED", input: {}, output: { model_urls: { "3mf": "https://assets.meshy.ai/p.3mf" } } });
  assert.equal(v.glb, null);
  assert.equal(v.printFile, "https://assets.meshy.ai/p.3mf");
  assert.deepEqual(v.formats, ["3mf"]);
  assert.equal(outputKind(v), "model");
});

test("tasks: viewOf reads a v2 task: id, input and output, formats, thumbnail fallback and parentTaskId", () => {
  const v = viewOf({
    id: "0190abc12345",
    type: "retexture",
    status: "SUCCEEDED",
    progress: 100,
    created_at: 1795660001000,
    finished_at: 1795660045000,
    expires_at: 1795919245000,
    consumed_credits: 10,
    task_error: null,
    input: { input_task_id: "0190prev1234", texture_prompt: "weathered oak" },
    output: {
      image_urls: ["https://assets.meshy.ai/out.png"],
      thumbnail_url: null,
      model_urls: { glb: "https://assets.meshy.ai/m.glb", obj: "https://assets.meshy.ai/m.obj", fbx: "https://evil.com/x.fbx", pre_remeshed_glb: "https://assets.meshy.ai/pre.glb" },
    },
  });
  assert.equal(v.taskId, "0190abc12345");
  assert.equal(v.type, "retexture");
  assert.equal(v.prompt, "weathered oak");
  assert.equal(v.thumbnail, "https://assets.meshy.ai/out.png");
  assert.deepEqual(v.formats, ["glb", "obj"]);
  assert.equal(v.parentTaskId, "0190prev1234");
  assert.deepEqual([v.createdAt, v.finishedAt, v.expiresAt, v.credits], [1795660001000, 1795660045000, 1795919245000, 10]);
  const failed = viewOf({ id: "0190abc12345", type: "image-to-3d", status: "FAILED", input: { image_url: "x" }, output: null, task_error: { type: "invalid_input", code: "image_too_complex", message: "The image is too complex.", doc_url: null } });
  assert.equal(failed.error, "The image is too complex.");
  assert.equal(failed.prompt, null);
});

test("tasks: glbsOf and viewOf expose a rigging task's GLB variants, preferring an animated one", () => {
  const rigging = {
    id: "0190rig0000001",
    type: "rig",
    status: "SUCCEEDED",
    input: { input_task_id: "0190model00001" },
    output: {
      rigged_character_glb_url: "https://assets.meshy.ai/rigged.glb",
      rigged_character_fbx_url: "https://assets.meshy.ai/rigged.fbx",
      basic_animations: {
        walking_glb_url: "https://assets.meshy.ai/walking.glb",
        walking_armature_glb_url: "https://assets.meshy.ai/walking-armature.glb",
        running_glb_url: "https://assets.meshy.ai/running.glb",
        running_fbx_url: null,
        running_armature_glb_url: null,
      },
    },
  };
  assert.deepEqual(glbsOf(rigging), {
    rigged: "https://assets.meshy.ai/rigged.glb",
    walking: "https://assets.meshy.ai/walking.glb",
    running: "https://assets.meshy.ai/running.glb",
  });
  const view = viewOf(rigging);
  assert.equal(view.glb, "https://assets.meshy.ai/walking.glb");
  assert.deepEqual(view.variants, ["rigged", "walking", "running"]);

  assert.equal(view.parentTaskId, "0190model00001");
  // The skeleton the rig was asked for: biped when its request names none, as the API defaults.
  assert.equal(view.rigType, "biped");
  assert.equal(viewOf({ ...rigging, input: { input_task_id: "0190model00001", animation_type: "quadruped" } }).rigType, "quadruped");
  assert.equal(viewOf({ ...rigging, input: null }).rigType, null);

  const animation = { id: "0190anim000001", type: "animate", status: "SUCCEEDED", input: { rig_task_id: "0190rig0000001" }, output: { animation_glb_url: "https://assets.meshy.ai/anim.glb", animation_fbx_url: "https://assets.meshy.ai/anim.fbx" } };
  assert.equal(viewOf(animation).glb, "https://assets.meshy.ai/anim.glb");
  assert.deepEqual(viewOf(animation).variants, ["animation"]);

  assert.equal(viewOf(animation).parentTaskId, "0190rig0000001");
  assert.equal(viewOf(animation).rigType, null);

  const model = { id: "0190model00001", type: "image-to-3d", status: "SUCCEEDED", input: {}, output: { model_urls: { glb: "https://assets.meshy.ai/m.glb", fbx: "https://assets.meshy.ai/m.fbx" } } };
  assert.deepEqual(viewOf(model).variants, ["model"]);
  assert.deepEqual(viewOf({ id: "0190none000001", type: "rig", status: "SUCCEEDED", input: {}, output: { rigged_character_glb_url: "http://insecure.example/x.glb" } }).variants, []);
});

test("tasks: a motion clip from text or video to motion is a 3D asset with its format and length", async () => {
  const at = 1_800_000_000_000;
  const prime = { id: "0190tmot000001", type: "text-to-motion", status: "SUCCEEDED", progress: 100, input: { prompt: "a person waves", duration: 3, mode: "prime" }, output: { motion_url: "https://assets.meshy.ai/m/clip.fbx", motion_format: "fbx", duration_ms: 3000, mode: "prime" }, created_at: at };
  const swift = { ...prime, id: "0190tmot000002", input: { prompt: "a jump", duration: 4.5, mode: "swift" }, output: { motion_url: "https://assets.meshy.ai/m/clip.bvh", motion_format: "bvh", duration_ms: 4500, mode: "swift" } };
  const video = { id: "0190vmot000001", type: "video-to-motion", status: "SUCCEEDED", progress: 100, input: { video_url: "https://assets.meshy.ai/in/dance.mp4" }, output: { motion_url: "https://assets.meshy.ai/m/clip.glb", motion_format: "glb", duration_ms: 12300 }, created_at: at };
  // A text to motion clip is FBX or BVH, a skeleton alone: no GLB to show, but its own file.
  const p = viewOf(prime);
  assert.deepEqual(p.motion, { format: "fbx", durationMs: 3000 });
  assert.equal(p.glb, null);
  assert.deepEqual(p.variants, []);
  assert.deepEqual(p.formats, ["fbx"]);
  assert.equal(outputKind(p), "model");
  assert.deepEqual(viewOf(swift).formats, ["bvh"]);
  // A video to motion clip is a GLB of the motion on a stand-in character: the viewer plays it.
  const v = viewOf(video);
  assert.deepEqual(v.motion, { format: "glb", durationMs: 12300 });
  assert.deepEqual(v.variants, ["motion"]);
  assert.equal(v.glb, "https://assets.meshy.ai/m/clip.glb");
  assert.deepEqual(v.formats, ["glb"]);
  assert.equal(outputKind(v), "model");
  // Running, a text to motion knows the length it asked for; a clip Meshy cannot serve still counts.
  assert.deepEqual(viewOf({ ...prime, status: "IN_PROGRESS", output: null }).motion, { format: null, durationMs: 3000 });
  assert.deepEqual(viewOf({ ...video, status: "IN_PROGRESS", output: null }).motion, { format: null, durationMs: null });
  const unserved = viewOf({ ...prime, output: { motion_url: null, motion_format: "fbx", duration_ms: 3000, mode: "prime" } });
  assert.equal(outputKind(unserved), "model");
  assert.deepEqual(unserved.formats, []);
  // Any other task has no motion.
  assert.equal(viewOf({ id: "0190anim000001", type: "animate", status: "SUCCEEDED", input: {}, output: { animation_glb_url: "https://assets.meshy.ai/a.glb" } }).motion, null);

  // The account library lists them, newest first, with their motion.
  assert.ok(LIBRARY_RESOURCES.includes("text-to-motion") && LIBRARY_RESOURCES.includes("video-to-motion"));
  const reader = createLibraryReader({
    now: () => at + 3600_000,
    cli: async () => ({ ok: true, result: { data: [{ ...video, created_at: at + 1000 }, prime, { ...swift, created_at: at - 1000 }] } }),
  });
  const { items } = await reader.list();
  assert.deepEqual(items.map((i) => [i.resource, i.kind, i.model]), [["video-to-motion", "model", true], ["text-to-motion", "model", false], ["text-to-motion", "model", false]]);
  assert.deepEqual(items.map((i) => i.motion), [{ format: "glb", durationMs: 12300 }, { format: "fbx", durationMs: 3000 }, { format: "bvh", durationMs: 4500 }]);
  assert.deepEqual(items[0].variants, ["motion"]);
  assert.equal(items[1].prompt, "a person waves");
});

test("tasks: 403 classified as auth is not treated as signed out and caches task read failures", async () => {
  const { isAuthError, isReloginDownloadAuth } = await import("../lib/tasks.js");
  // Missing credential and 401 remain auth errors; 403 auth errors do not.
  assert.equal(isAuthError({ ok: false, error: { code: "auth", message: "No credentials found." } }), true);
  assert.equal(isAuthError({ ok: false, error: { code: "auth", http_status: 401, message: "Unauthorized" } }), true);
  assert.equal(isAuthError({ ok: false, error: { code: "server", http_status: 403, message: "Forbidden" } }), false);
  assert.equal(isAuthError({ ok: false, error: { code: "auth", http_status: 403, message: "Missing scope", details: { code: "scope_not_granted" } } }), false);
  assert.equal(isAuthError({ ok: false, error: { code: "auth", http_status: 403, message: "IP not authorized", details: { code: "ip_not_authorized" } } }), false);

  // Download re-login guidance applies to legacy no-status auth, 401, and OAuth 403 with login recovery;
  // other 403 auth refusals keep the CLI's own message.
  assert.equal(isReloginDownloadAuth({ ok: false, error: { code: "auth", message: "Missing download scope" } }), true);
  assert.equal(isReloginDownloadAuth({ ok: false, error: { code: "auth", http_status: 401, message: "Expired" } }), true);
  assert.equal(isReloginDownloadAuth({ ok: false, error: { code: "auth", http_status: 403, recovery: { action: "login" }, details: { code: "scope_not_granted" } } }), true);
  assert.equal(isReloginDownloadAuth({ ok: false, error: { code: "auth", http_status: 403, details: { code: "ip_not_authorized" } } }), false);
  assert.equal(isReloginDownloadAuth({ ok: false, error: { code: "auth", http_status: 403, details: { code: "team_access_denied" } } }), false);
  assert.equal(isReloginDownloadAuth({ ok: false, error: { code: "auth", http_status: 403, details: { code: "scope_not_granted" } } }), false);

  // A 403 auth read failure is cached for the live TTL instead of re-invoking the CLI on every poll.
  let calls = 0;
  let clock = 1_800_000_000_000;
  const states = createTaskStates({
    catalog: createCatalog({ cli: async () => SCHEMA }),
    now: () => clock,
    cli: async () => {
      calls++;
      return { ok: false, error: { code: "auth", http_status: 403, message: "Creative Lab takes an API key", details: { code: "scope_not_granted" } } };
    },
  });
  const first = await states.get("creative-lab.figure.build", "0190clab403001");
  const second = await states.get("creative-lab.figure.build", "0190clab403001");
  assert.match(first.failed, /API key/);
  assert.equal(second.failed, first.failed);
  assert.equal(calls, 1, "403 auth failure is cached instead of polling on every read");
});
