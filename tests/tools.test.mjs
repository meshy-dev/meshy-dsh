// Unit tests for the native Cordis tools in lib/tools.js: the `meshy` tool's argument passthrough
// (what it refuses, what it owns), which commands ask for approval and what the dialog says, the
// background-job path and its inline fallback, the CLI envelope becoming the card and the Studio's
// rows and files, and `meshy_sign_in` / `meshy_preview_model`. The CLI is a stand-in answering as
// Meshy CLI 1.x does (v2 tasks, `meshy.cli/v2` envelopes), except where the bundled CLI reads back
// the skill it carries, which needs no sign-in; no network, no credits.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createCatalog } from "../lib/catalog.js";
import { createEventBus } from "../lib/events.js";
import { hostCommand, nativeBinary } from "../lib/index.js";
import { readAssetIndex, recordAsset, sessionStateDir } from "../lib/tasks.js";
import { collectFiles, collectTasks, createTools, displayOf, inputImageOf, prepareArgs } from "../lib/tools.js";
import { withSchema } from "./fixtures/schema.mjs";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

const dir = mkdtempSync(join(tmpdir(), "meshy-dsh-tools-"));
const ws = join(dir, "workspace");
mkdirSync(join(ws, "meshy_input"), { recursive: true });
writeFileSync(join(ws, "meshy_input", "fox.png"), Buffer.from([137, 80, 78, 71]));
writeFileSync(join(ws, "mesh.glb"), Buffer.from("glTF-mesh"));
test.after(() => rmSync(dir, { recursive: true, force: true }));

const TASK = "0190aaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
/** A v2 image-to-3d task, as `tasks get` prints it; `output` is null until it succeeds. */
const taskView = (status, progress, extra = {}) => ({
  id: TASK,
  type: "image-to-3d",
  status,
  progress,
  created_at: 1795660001000,
  consumed_credits: status === "SUCCEEDED" ? 30 : null,
  task_error: null,
  input: { image_url: "data:image/png;base64,iVBORw0KGgo=", texture_prompt: "Red fox" },
  output: status === "SUCCEEDED"
    ? { model_urls: { glb: "https://assets.meshy.ai/fox.glb" }, thumbnail_url: "https://assets.meshy.ai/fox.png", thumbnail_urls: null, texture_urls: [] }
    : null,
  ...extra,
});

/**
 * The credentials file the stand-in CLI reads for `auth status --show-token`, by profile ("" the
 * active one): a browser sign-in on meshy.ai, and the API key stored as "other" on meshy.cn.
 */
const STORED = {
  "": { kind: "oauth", token: "eyJhbGci.active.sig", expires_at: Date.now() + 3600_000, base_url: "https://api.meshy.ai/openapi/v2" },
  other: { kind: "api_key", token: "msy_other", expires_at: null, base_url: "https://api.meshy.cn/openapi/v2" },
};

/**
 * The tools over a stand-in CLI. `outcome(argv, opts)` answers every command but `schema`, `balance get`
 * and `auth status --show-token` (from `stored`, signed out for a profile it lacks). Meshy's userinfo
 * answers with `plan` (or `plan(token)`): a body (200), a status, "network" (a read that fails), or
 * null (404); `planReads` lists what it was asked, `[url, token]`.
 */
function harness({ approvalOutcome = "allowed-once", hasApproval = true, jobs = null, outcome, preset = null, policy, plan = null, stored = STORED } = {}) {
  const events = createEventBus();
  const emitted = [];
  events.subscribe((e) => emitted.push(e));
  const approvals = [];
  const runs = [];
  const bound = [];
  const planReads = [];
  const cli = withSchema(async (argv, opts) => {
    if (argv[0] === "balance" && argv[1] === "get") {
      const balance = argv.includes("--profile") ? (argv[argv.indexOf("--profile") + 1] === "other" ? 17 : 0) : 420;
      return { ok: true, result: { balance, monthly_credits: 0, permanent_credits: balance, monthly_resets_at: null } };
    }
    if (argv[0] === "auth" && argv[1] === "status" && argv.includes("--show-token")) {
      const profile = argv.find((a) => a.startsWith("--profile="))?.slice("--profile=".length) ?? "";
      const login = stored[profile];
      return login
        ? { ok: true, command: "auth.status", result: { authenticated: true, source: "file", profile: profile || "default", ...login } }
        : { ok: false, command: "auth.status", result: { authenticated: false }, error: { code: "auth", message: "No credentials found." } };
    }
    runs.push({ argv, opts });
    if (outcome) return outcome(argv, opts);
    return { ok: true, command: argv.slice(0, 2).join(" "), result: { echoed: argv } };
  });
  const ctx = {
    ...(hasApproval ? { approval: { request: async (req) => { approvals.push(req); return typeof approvalOutcome === "function" ? approvalOutcome(req) : approvalOutcome; }, overrideOf: () => policy } } : {}),
    // dsh-permission-presets: the chat's preset by name, and its sandbox/approval bundle (`custom` has none).
    ...(preset ? { permissionPresets: { current: () => preset.name, resolve: (name) => { if (!preset.spec) throw new Error(`unknown preset ${name}`); return preset.spec; } } } : {}),
    ...(jobs ? { jobs } : {}),
  };
  const fetchImpl = async (url, init) => {
    const token = init.headers.authorization.replace(/^Bearer /, "");
    planReads.push([String(url), token]);
    const answer = typeof plan === "function" ? plan(token) : plan;
    if (answer === null) return new Response('{"error":"not_found"}', { status: 404 });
    if (answer === "network") throw new TypeError("fetch failed");
    if (typeof answer === "number") return new Response('{"error":"invalid_token"}', { status: answer });
    return Response.json(answer);
  };
  const { tools } = createTools({
    ctx,
    cli,
    fetchImpl,
    catalog: createCatalog({ cli }),
    signIn: async (region) => ({ status: "waiting_for_approval", verification_url: `https://www.meshy.${region === "cn" ? "cn" : "ai"}/device`, user_code: "ABCD-1234", expires_in: 600 }),
    events,
    bindProfile: (taskId, profile) => bound.push([taskId, profile]),
  });
  const byName = new Map(tools.map((t) => [t.name, t]));
  const exec = (overrides = {}) => ({ callId: "call-42", agent: { session: { header: { id: "sess-1", cwd: ws } } }, ...overrides });
  return { byName, meshy: byName.get("meshy"), approvals, runs, emitted, exec, bound, planReads };
}

/** A fake dsh job registry: records each spec and keeps the hooks `run` returned. */
function fakeJobs({ fail = false } = {}) {
  const started = [];
  return {
    started,
    start(spec) {
      if (fail) throw new Error("no job controller attached");
      const progress = [];
      const output = [];
      const handle = { id: `job-${started.length + 1}`, append: (t) => output.push(t), updateProgress: (p) => progress.push(p) };
      const hooks = spec.run(handle);
      started.push({ spec, hooks, progress, output });
      return handle.id;
    },
  };
}

/** `image-to-3d create --wait -o meshy_output/fox/` as the CLI reports it: the task it followed and the saved files. */
function imageTo3d({ write = true } = {}) {
  return async () => {
    const out = join(ws, "meshy_output", "fox");
    if (write) {
      mkdirSync(out, { recursive: true });
      writeFileSync(join(out, "model.glb"), "glTF");
      writeFileSync(join(out, "preview.png"), Buffer.from([137, 80, 78, 71]));
    }
    return {
      schema_version: "meshy.cli/v2",
      ok: true,
      command: "image-to-3d.create",
      result: {
        task_id: TASK,
        task: taskView("SUCCEEDED", 100),
        submission: { state: "accepted", operation_id: "op-1", task_id: TASK },
        wait: { timed_out: false, elapsed_seconds: 42, polls: 9 },
        downloads: {
          state: "completed",
          files: [
            { key: "model.glb", path: join(out, "model.glb"), status: "written" },
            { key: "thumbnail", path: join(out, "preview.png"), status: "written" },
            { key: "texture", path: join(out, "missing.png"), status: "failed" },
            { key: "elsewhere", path: join(dir, "outside.glb"), status: "written" },
          ],
          metadata_path: join(out, "meta.json"),
        },
      },
    };
  };
}

/** `tasks stream ID` as the CLI streams it: a line per task event, then the outcome. */
function stream() {
  return async (_argv, opts) => {
    opts.onEvent?.({ ok: true, command: "tasks.stream", event: "task", sequence: 1, result: { task: taskView("PENDING", 0) } });
    opts.onEvent?.({ ok: true, command: "tasks.stream", event: "task", sequence: 2, result: { task: taskView("IN_PROGRESS", 45) } });
    return { ok: true, command: "tasks.stream", result: { task_id: TASK, task: taskView("SUCCEEDED", 100), stream: { events: 3, ended: "terminal" } } };
  };
}

const card = (tool, args, value) => {
  const meta = tool.output.presentationMeta(args, value);
  for (const [k, v] of Object.entries(meta)) assert.ok(v !== null && v !== undefined, `${tool.name} meta.${k} is null`);
  return meta;
};

// ---------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------

test("tools: the agent's arguments pass through, minus the options the plugin owns", () => {
  assert.deepEqual(prepareArgs(["image-to-3d", "create", "--image-url", "meshy_input/fox.png", "-o", "meshy_output/"]), ["image-to-3d", "create", "--image-url", "meshy_input/fox.png", "-o", "meshy_output/"]);
  assert.deepEqual(prepareArgs(["meshy", "balance", "get"]), ["balance", "get"]);
  assert.deepEqual(prepareArgs(["balance", "get", "--format", "pretty", "--json", "--no-update-check", "--workspace", "/elsewhere", "--format=ndjson", "--workspace=/x"]), ["balance", "get"]);
  // After `--` everything is the agent's, as given.
  assert.deepEqual(prepareArgs(["make", "--", "--format", "a red fox"]), ["make", "--", "--format", "a red fox"]);
  assert.deepEqual(prepareArgs(["auth", "status"]), ["auth", "status"]);
  // The skills read the meshy-cli skill from the CLI.
  assert.deepEqual(prepareArgs(["skills", "list"]), ["skills", "list"]);
  assert.deepEqual(prepareArgs(["skills", "read", "meshy-cli/references/auth.md"]), ["skills", "read", "meshy-cli/references/auth.md"]);
});

test("tools: the workspace picture a create starts from, for the Studio's progress", () => {
  assert.equal(inputImageOf(["make", "meshy_input/cat.webp", "-o", "out/"]), "meshy_input/cat.webp");
  assert.equal(inputImageOf(["make", "-o", "preview.png", "./photo.JPG"]), "./photo.JPG");
  assert.equal(inputImageOf(["make", "--", "a.png"]), "a.png");
  assert.equal(inputImageOf(["image-to-3d", "create", "--image-url", "meshy_input/fox.png", "--wait"]), "meshy_input/fox.png");
  assert.equal(inputImageOf(["image-to-3d", "create", "--image-url=meshy_input/fox.jpeg"]), "meshy_input/fox.jpeg");
  assert.equal(inputImageOf(["multi-image-to-3d", "create", "--image-urls", "front.png", "--image-urls", "side.png"]), "front.png");
  // A prompt, a URL or a non-picture is not one.
  assert.equal(inputImageOf(["make", "a red fox", "-o", "fox.png"]), null);
  assert.equal(inputImageOf(["image-to-3d", "create", "--image-url", "https://cdn.meshy.ai/x.png"]), null);
  assert.equal(inputImageOf(["image-to-3d", "create", "--image-url", "data:image/png;base64,AAAA.png"]), null);
  assert.equal(inputImageOf(["text-to-3d", "create", "--prompt", "fox.png"]), null);
});

test("tools: arguments that start with an option, replace or print the sign-in, log in, start a viewer or install are refused", () => {
  assert.throws(() => prepareArgs([]), /starting with the command/);
  // Both write outside the workspace, with npm and npx; the plugin ships the CLI and its skills.
  assert.throws(() => prepareArgs(["install"]), /installs nothing/);
  assert.throws(() => prepareArgs(["install", "--cli-skill-only"]), /installs nothing/);
  assert.throws(() => prepareArgs(["skills", "install"]), /installs nothing/);
  assert.throws(() => prepareArgs(["skills", "--debug", "install", "--cli-skill-only"]), /installs nothing/);
  assert.throws(() => prepareArgs("make a fox"), /list of strings/);
  assert.throws(() => prepareArgs(["--format", "json", "balance"]), /start with the command/);
  assert.throws(() => prepareArgs(["auth", "login"]), /meshy_sign_in/);
  assert.throws(() => prepareArgs(["auth", "logout"]), /meshy_sign_in/);
  assert.throws(() => prepareArgs(["view", "meshy_output/fox.glb", "--detach"]), /meshy_preview_model/);
  assert.throws(() => prepareArgs(["balance", "--api-key", "msy_x"]), /--api-key is not allowed/);
  assert.throws(() => prepareArgs(["balance", "--api-key-file=.env"]), /--api-key-file is not allowed/);
  assert.throws(() => prepareArgs(["balance", "--base-url-v1", "https://example.com"]), /--base-url-v1 is not allowed/);
  assert.throws(() => prepareArgs(["balance", "get", "--base-url-v2=https://example.com/openapi/v2"]), /--base-url-v2 is not allowed/);
  assert.throws(() => prepareArgs(["auth", "status", "--show-token"]), /--show-token is not allowed/);
  assert.throws(() => prepareArgs(["balance", 3]), /args\[1\] must be a string/);
  assert.throws(() => prepareArgs(["balance", "a\0b"]), /args\[1\]/);
  assert.equal(displayOf(["make", "a red fox", "-o", "meshy_output/"]), "meshy make 'a red fox' -o meshy_output/");
  assert.equal(displayOf(["make", "it's"]), `meshy make 'it'\\''s'`);
});

// ---------------------------------------------------------------------------
// Free commands
// ---------------------------------------------------------------------------

test("tools: a free command runs at once in the workspace, with this chat's state dir, and returns the envelope", async () => {
  const { meshy, approvals, runs, exec } = harness();
  const value = await meshy.execute({ args: ["tasks", "get", TASK] }, exec());
  assert.equal(approvals.length, 0);
  assert.deepEqual(runs[0].argv, ["tasks", "get", TASK]);
  assert.equal(runs[0].opts.cwd, ws);
  assert.equal(runs[0].opts.workspace, ws);
  assert.equal(runs[0].opts.stream, false);
  assert.deepEqual(runs[0].opts.extraEnv, { DSH_MESHY_STATE_DIR: sessionStateDir(ws, "sess-1") });
  assert.equal(value.status, "ok");
  const text = meshy.output.render({}, value)[0].text;
  assert.deepEqual(JSON.parse(text), { ok: true, command: "tasks get", result: { echoed: ["tasks", "get", TASK] } });
  assert.deepEqual(card(meshy, {}, value), { tool: "meshy", status: "ok", command: `meshy tasks get ${TASK}`, tasks: [], files: [] });
});

test("tools: a video to motion create gives its upload nine minutes, under the plugin's own ten; other commands keep the CLI's limit", async () => {
  const { meshy, runs, exec } = harness();
  await meshy.execute({ args: ["video-to-motion", "create", "--video-url", "meshy_input/dance.mp4"] }, exec());
  const video = runs.at(-1).opts;
  assert.deepEqual(video.extraEnv, { DSH_MESHY_STATE_DIR: sessionStateDir(ws, "sess-1"), MESHY_READ_TIMEOUT_MS: "540000" });
  assert.ok(Number(video.extraEnv.MESHY_READ_TIMEOUT_MS) < video.timeoutMs);
  await meshy.execute({ args: ["image-to-3d", "create", "--image-url", "meshy_input/fox.png"] }, exec());
  assert.equal(runs.at(-1).opts.extraEnv.MESHY_READ_TIMEOUT_MS, undefined);
});

test("tools: a failed free command comes back as the CLI's own error envelope", async () => {
  const message = `GET /v2/tasks/${TASK} returned 404: Task not found`;
  const { meshy, exec } = harness({ outcome: () => ({ ok: false, command: "tasks.get", result: null, error: { code: "not_found", message, http_status: 404 } }) });
  const value = await meshy.execute({ args: ["tasks", "get", TASK] }, exec());
  assert.equal(value.status, "failed");
  assert.equal(value.error, message);
  assert.match(meshy.output.render({}, value)[0].text, /"code":"not_found"/);
});

test("tools: the meshy tool needs a session workspace", async () => {
  const { meshy } = harness();
  await assert.rejects(() => meshy.execute({ args: ["balance", "get"] }, { agent: { session: { header: { id: "s" } } } }), /session workspace/);
});

// ---------------------------------------------------------------------------
// Approval
// ---------------------------------------------------------------------------

test("tools: a paid command asks first, with the agent's estimate, its source and the balance, in both languages", async () => {
  const { meshy, approvals, runs, exec } = harness({ outcome: imageTo3d({ write: false }) });
  await meshy.execute({ args: ["image-to-3d", "create", "--image-url", "meshy_input/fox.png"], estimated_credits: 30, estimate_source: "Meshy pricing page" }, exec());
  assert.equal(approvals.length, 1);
  const req = approvals[0];
  assert.equal(req.toolName, "meshy");
  assert.equal(req.callId, "call-42");
  assert.equal(req.displayReason.en, "Run meshy image-to-3d create --image-url meshy_input/fox.png. Estimated ~30 credits (Meshy pricing page). Balance: 420 credits.");
  assert.equal(req.displayReason.zh, "运行 meshy image-to-3d create --image-url meshy_input/fox.png。预计约 30 积分（Meshy pricing page）。当前余额 420 积分。");
  assert.equal(req.reason, req.displayReason.en);
  assert.equal(runs.length, 1);
  // A create returns once the task is accepted: it runs inside the call.
  assert.equal(runs[0].opts.stream, false);
});

test("tools: the approval shows the balance of the account the command runs as, or none when that is unclear", async () => {
  const { meshy, approvals, runs, exec } = harness({ approvalOutcome: "rejected" });
  for (const args of [["make", "a red fox", "--profile", "other"], ["make", "a red fox", "--profile=other"], ["make", "a red fox"], ["make", "a red fox", "--profile", "a", "--profile=b"], ["make", "a red fox", "--title", "--profile", "other"], ["make", "a red fox", "-oout", "--profile", "other"]]) {
    await assert.rejects(meshy.execute({ args }, exec()), /The user declined/);
  }
  // An attached `-o<dir>` carries its own value, so the profile after it is clear.
  assert.deepEqual(approvals.map((a) => a.displayReason.en.match(/Balance: (\d+) credits/)?.[1] ?? null), ["17", "17", "420", null, null, "17"]);
  assert.equal(runs.length, 0);
});

test("tools: without an estimate the dialog says the cost is unknown and the actual amount is charged", async () => {
  const { meshy, approvals, exec } = harness();
  await meshy.execute({ args: ["make", "a red fox"] }, exec());
  assert.match(approvals[0].displayReason.zh, /价格未知，以实际扣费为准。/);
  assert.match(approvals[0].displayReason.en, /Cost unknown; you'll be charged the actual amount\./);
});

test("tools: a delete asks first by every route, naming the task and saying it cannot be undone, not its credits", async () => {
  const id = "0193aaaa-bbbb-7ccc-8ddd-eeeeffff00de";
  await recordAsset(ws, id, { resource: "image-to-3d", kind: "model", title: "oak chest" });
  const deletes = {
    en: `This permanently deletes the Meshy task ${id} ("oak chest"). It cannot be undone, and a finished task is not refunded.`,
    zh: `这会永久删除 Meshy 任务 ${id}（“oak chest”），无法恢复；已完成的任务不退积分。`,
  };
  const cancels = {
    en: `This cancels the Creative Lab task ${id} ("oak chest"). It cannot be undone, and a task that has started is not refunded.`,
    zh: `这会取消创意工坊任务 ${id}（“oak chest”），无法撤销；已经开始的任务不退积分。`,
  };
  for (const [args, said] of [
    [["tasks", "delete", id], deletes],
    [["creative-lab", "figure", "build", "delete", "--profile", "other", id], cancels],
    [["api", "DELETE", `/v2/tasks/${id}?x=1`], deletes],
  ]) {
    const { meshy, approvals, runs, exec, planReads } = harness({ plan: PLANS.free });
    const value = await meshy.execute({ args, estimated_credits: 30 }, exec());
    assert.equal(approvals.length, 1);
    assert.equal(approvals[0].displayReason.en, `Run ${displayOf(args)}. ${said.en}`);
    assert.equal(approvals[0].displayReason.zh, `运行 ${displayOf(args)}。${said.zh}`);
    assert.deepEqual(runs.map((r) => r.argv), [args]);
    assert.equal(value.paid, undefined);
    assert.equal(planReads.length, 0);
    const declined = harness({ approvalOutcome: "rejected" });
    await assert.rejects(declined.meshy.execute({ args }, declined.exec()), /The user declined; meshy .* did not run \(nothing was deleted\)\./);
    assert.equal(declined.runs.length, 0);
  }
  // A task without a name here goes by its id; a command that names none says so.
  const { meshy, approvals, exec } = harness();
  await meshy.execute({ args: ["tasks", "delete", TASK.replace(/^0190/, "0199")] }, exec());
  assert.match(approvals[0].displayReason.en, /deletes the Meshy task 0199aaaa-bbbb-cccc-dddd-eeeeeeeeeeee\. It cannot/);
  await meshy.execute({ args: ["api", "DELETE", "/v2/x"] }, exec());
  assert.match(approvals[1].displayReason.en, /deletes the Meshy task it names\. It cannot/);
  assert.match(approvals[1].displayReason.zh, /永久删除 Meshy 任务（见上面的命令），无法恢复/);
  // An option may hide the verb: it still asks, and never takes another word for the task.
  await meshy.execute({ args: ["creative-lab", "keychain", "build", "--unknown", "delete", TASK] }, exec());
  assert.match(approvals[2].displayReason.en, /cancels the Creative Lab task it names\. It cannot/);
});

test("tools: Full access deletes without asking and counts no credits; a session that never asks deletes nothing", async () => {
  const h = fullAccessHarness();
  for (const args of [["api", "DELETE", `/v2/tasks/${TASK}`], ["tasks", "delete", TASK], ["tasks", "delete", TASK]]) {
    const value = await h.meshy.execute({ args }, h.exec());
    assert.equal(value.fullAccess, undefined);
  }
  assert.equal(h.approvals.length, 0);
  assert.equal(h.runs.length, 3);
  assert.deepEqual(await spend(h, [99]), [null]);
  const child = harness({ preset: { name: "custom", spec: null }, policy: "never", approvalOutcome: "rejected" });
  await assert.rejects(child.meshy.execute({ args: ["tasks", "delete", TASK] }, child.exec()), /never asks for approval \(a sub-agent or an unattended run\), so it deletes no task\..*nothing was deleted/);
  assert.equal(child.runs.length, 0);
});

test("tools: a create that could not save its files is refused before it asks or spends, in Full access too", async () => {
  mkdirSync(join(ws, "taken"), { recursive: true });
  writeFileSync(join(ws, "taken", "meta.json"), "{}");
  const create = ["image-to-3d", "create", "--image-url", "meshy_input/fox.png"];
  for (const opts of [{}, { preset: FULL_ACCESS, policy: "never" }]) {
    const { meshy, approvals, runs, exec } = harness(opts);
    for (const [args, said] of [
      [[...create, "-o", "fresh"], /^-o needs --wait: the files exist only once the task SUCCEEDED\. meshy image-to-3d create .* did not run \(0 credits spent\)\.$/],
      [[...create, "--wait=false", "--output=fresh"], /^-o needs --wait: /],
      [[...create, "--enable-pbr", "--wait=false", "-o", "fresh"], /^-o needs --wait: /],
      [[...create, "--wait", "--wait=false", "-o", "fresh"], /^-o needs --wait: /],
      [["text-to-3d", "create", "--prompt", "--wait", "-o", "fresh"], /^-o needs --wait: /],
      [[...create, "-o", "fresh", "--", "--wait"], /^-o needs --wait: /],
      [["creative-lab", "figure", "build", "create", "--input-task-id", TASK, "-ofresh"], /^-o needs --wait: /],
      [[...create, "--wait", "-o", "taken"], /^-o taken: .*meta\.json already exists, and a new task's files replace nothing; choose another path \(nothing was submitted\)\. meshy .* did not run \(0 credits spent\)\.$/],
      [[...create, "--enable-pbr", "--wait", "-o", "../fresh"], /^-o .* is outside /],
      [["make", "a red fox", "-o", "taken/"], /already exists/],
      [["make", "a red fox", "-o", "fox.obj"], /names none of the files the task can bring/],
    ]) {
      const err = await rejection(meshy.execute({ args }, exec()));
      assert.match(err?.message, said);
    }
    assert.equal(approvals.length, 0);
    assert.equal(runs.length, 0);
    await meshy.execute({ args: [...create, "--wait", "-o", "fresh"] }, exec());
    await meshy.execute({ args: [...create, "--enable-pbr", "--wait", "-o", "fresh"] }, exec());
    await meshy.execute({ args: [...create, "--wait=false", "--wait=true", "-o", "fresh"] }, exec());
    // A Creative Lab value starting with -o is consumed by its option, not mistaken for -o.
    const labArgs = ["creative-lab", "figure", "build", "create", "--input-task-id", TASK, "--name", "-ocean", "--wait", "-o", "fresh"];
    await meshy.execute({ args: labArgs }, exec());
    assert.deepEqual(runs.at(-1).argv, labArgs);
    const labShort = ["creative-lab", "figure", "build", "create", "--input-task-id", TASK, "--name", "-o", "--wait", "-ofresh"];
    await meshy.execute({ args: labShort }, exec());
    assert.deepEqual(runs.at(-1).argv, labShort);
    const labNoOut = ["creative-lab", "figure", "build", "create", "--input-task-id", TASK, "--name", "-ocean"];
    await meshy.execute({ args: labNoOut }, exec());
    assert.deepEqual(runs.at(-1).argv, labNoOut);
    await assert.rejects(
      meshy.execute({ args: ["creative-lab", "figure", "build", "create", "--input-task-id", TASK, "--name", "-ocean", "-o", "fresh"] }, exec()),
      { message: /^-o needs --wait: / },
    );
    await assert.rejects(
      meshy.execute({ args: ["creative-lab", "figure", "build", "create", "--input-task-id", TASK, "--name", "-ocean", "--wait", "-o", "taken"] }, exec()),
      { message: /already exists/ },
    );
    assert.equal(runs.length, 6);
  }
});

test("tools: a chat whose workspace is a symbolic link still saves a relative -o", async (t) => {
  const link = `${ws}-link`;
  try {
    symlinkSync(ws, link, "dir");
  } catch {
    return t.skip("no symbolic links here");
  }
  t.after(() => rmSync(link, { force: true }));
  const { meshy, runs, exec } = harness();
  const linked = exec({ agent: { session: { header: { id: "sess-link", cwd: link } } } });
  await meshy.execute({ args: ["make", "a red fox", "-o", "linked.glb"] }, linked);
  await meshy.execute({ args: ["image-to-3d", "create", "--image-url", "meshy_input/fox.png", "--wait", "-o", "."] }, linked);
  assert.equal(runs.length, 2);
});

test("tools: a create run again with its journaled --operation-id keeps its -o, which a new one may not take", async () => {
  mkdirSync(join(ws, "resumed"), { recursive: true });
  writeFileSync(join(ws, "resumed", "meta.json"), "{}");
  const journal = join(sessionStateDir(ws, "sess-resume"), "operations");
  mkdirSync(journal, { recursive: true });
  writeFileSync(join(journal, "fox-1.json"), JSON.stringify({ schema_version: 1, operation_id: "fox-1", resource: "image-to-3d.create", state: "accepted", task_id: TASK, started_at: "2026-12-01T00:00:00Z" }));
  const { meshy, approvals, exec } = harness();
  const resumed = exec({ agent: { session: { header: { id: "sess-resume", cwd: ws } } } });
  const args = (id) => ["image-to-3d", "create", "--image-url", "meshy_input/fox.png", "--wait", ...id, "-o", "resumed"];
  for (const id of [["--operation-id", "fox-1"], ["--operation-id=fox-1"]]) await meshy.execute({ args: args(id) }, resumed);
  assert.equal(approvals.length, 2);
  for (const id of [["--operation-id", "fox-2"], []]) await assert.rejects(meshy.execute({ args: args(id) }, resumed), /already exists/);
  // Last --operation-id wins (matching CLI pflag), -- ends option parsing, and a value of another flag is never an option.
  await meshy.execute({ args: args(["--operation-id", "fox-2", "--operation-id", "fox-1"]) }, resumed);
  await meshy.execute({ args: args(["--operation-id=fox-2", "--operation-id=fox-1"]) }, resumed);
  assert.equal(approvals.length, 4);
  for (const bad of [
    args(["--operation-id", "fox-1", "--operation-id", "fox-2"]),
    args(["--operation-id=fox-1", "--operation-id=fox-2"]),
    args(["--operation-id", "fox-1", "--operation-id="]),
    ["image-to-3d", "create", "--image-url", "meshy_input/fox.png", "--wait", "-o", "resumed", "--", "--operation-id", "fox-1"],
    ["make", "-o", "resumed", "--", "--operation-id=fox-1"],
    ["text-to-3d", "create", "--prompt", "--operation-id=fox-1", "--wait", "-o", "resumed"],
    ["text-to-3d", "create", "--prompt", "--operation-id", "--wait", "-o", "resumed"],
  ]) {
    await assert.rejects(meshy.execute({ args: bad }, resumed), /already exists/);
  }
  // Another chat has its own journal.
  await assert.rejects(meshy.execute({ args: args(["--operation-id", "fox-1"]) }, exec()), /already exists/);
  assert.equal(approvals.length, 4);
});

test("tools: on the Free plan the approval says, before anything is spent, that the model cannot be used here", async () => {
  const en = "You're on the Free plan, which can't preview or download models here: preview this one for free on the Meshy website, or upgrade to preview and download it here.";
  const zh = "你当前是免费套餐，不能在这里预览和下载模型：可以到 Meshy 网站免费预览这个模型，升级后也能在这里预览和下载。";
  const asked = async (plan, args) => {
    const h = harness({ plan, approvalOutcome: "rejected" });
    await rejection(h.meshy.execute({ args, estimated_credits: 30 }, h.exec()));
    assert.equal(h.runs.length, 0);
    return h.approvals[0].displayReason;
  };
  const create = ["image-to-3d", "create", "--image-url", "meshy_input/fox.png"];
  for (const args of [["make", "a red fox"], create, ["api", "POST", "/v2/text-to-3d"], ["api", "--data", "{}", "POST", "/openapi/v2/image-to-3d?x=1"]]) {
    const said = await asked(PLANS.free, args);
    assert.equal(said.en, `Run ${displayOf(args)}. Estimated ~30 credits. Balance: 420 credits. ${en}`);
    assert.equal(said.zh, `运行 ${displayOf(args)}。预计约 30 积分。当前余额 420 积分。${zh}`);
  }
  // The Free plan does not make these, so no free preview of "this one" is promised.
  for (const args of [["multi-image-to-3d", "create", "--image-urls", "a.png"], ["convert", "create", "--input-task-id", TASK], ["rigging", "create", "--input-task-id", TASK], ["retexture", "create", "--input-task-id", TASK], ["api", "POST", "/v2/rigging"]]) {
    const said = await asked(PLANS.free, args);
    assert.equal(said.en, `Run ${displayOf(args)}. Estimated ~30 credits. Balance: 420 credits. You're on the Free plan, which can't preview or download models here.`);
    assert.equal(said.zh, `运行 ${displayOf(args)}。预计约 30 积分。当前余额 420 积分。你当前是免费套餐，不能在这里预览和下载模型。`);
  }
  // Any other plan, one that cannot be read, and a command that makes no model say nothing of it.
  for (const plan of [PLANS.starter, PLANS.pro, PLANS.max, null, "network", 401]) assert.doesNotMatch((await asked(plan, create)).en, /plan/i);
  for (const args of [["text-to-image", "create", "--prompt", "fox"], ["rigging", "check", "create", "--input-task-id", TASK], ["text-to-motion", "create", "--prompt", "wave"], ["video-to-motion", "create", "--video-url", "a.mp4"], ["api", "POST", "/v2/rigging/check"], ["api", "POST", "/v2/text-to-image"], ["api", "PUT", "/v2/text-to-3d"], ["creative-lab", "figure", "build", "create", "--input-task-id", TASK]]) assert.doesNotMatch((await asked(PLANS.free, args)).en, /plan/i);
  // The plan is the one of the account the command runs as; an unclear one says nothing.
  const byAccount = (token) => (token === "msy_other" ? PLANS.free : PLANS.pro);
  assert.match((await asked(byAccount, [...create, "--profile", "other"])).en, /Free plan/);
  assert.doesNotMatch((await asked(byAccount, create)).en, /plan/i);
  assert.doesNotMatch((await asked(PLANS.free, [...create, "--profile", "a", "--profile=b"])).en, /plan/i);
});

test("tools: make --dry-run, help, a GET api call and other verbs run without asking", async () => {
  const { meshy, approvals, runs, exec } = harness();
  for (const args of [["make", "a red fox", "--dry-run"], ["make", "--help"], ["image-to-3d", "create", "--image-url", "a.png", "--dry-run"], ["api", "GET", "/v2/balance"], ["tasks", "list"], ["download", TASK], ["doctor"], ["print", "analyze", "create", "--model-url", "a.glb"], ["schema", "image-to-3d", "create"]]) {
    await meshy.execute({ args }, exec());
  }
  assert.equal(approvals.length, 0);
  assert.equal(runs.length, 9);
  const { approvals: asked } = await (async () => {
    const h = harness();
    await h.meshy.execute({ args: ["api", "POST", "/v2/text-to-3d", "--data", "{}"] }, h.exec());
    await h.meshy.execute({ args: ["creative-lab", "figure", "prototype", "create", "--image-url", "a.png"] }, h.exec());
    return h;
  })();
  assert.equal(asked.length, 2);
});

test("tools: a --dry-run or help in any other form asks, and a declined one runs nothing", async () => {
  const { meshy, approvals, runs, exec } = harness({ approvalOutcome: "rejected" });
  const forms = [["make", "a red fox", "--dry-run", "--dry-run=false"], ["make", "a red fox", "--dry-run", "--wait"], ["image-to-3d", "create", "--image-url", "--dry-run"], ["make", "--", "--help"], ["make", "--help", "-h=false"], ["creative-lab", "--profile", "get", "figure", "build", "create", "--input-task-id", "x"]];
  for (const args of forms) await assert.rejects(meshy.execute({ args }, exec()), /The user declined/);
  assert.equal(approvals.length, forms.length);
  assert.equal(runs.length, 0);
});

test("tools: an approved Creative Lab wait whose verb an option may hide still runs as a background job", async () => {
  const jobs = fakeJobs();
  const { meshy, approvals, exec } = harness({ jobs });
  const started = await meshy.execute({ args: ["creative-lab", "--profile", "work", "figure", "build", "wait", TASK, "-o", "create"] }, exec());
  assert.equal(approvals.length, 1);
  assert.equal(started.status, "started");
  assert.equal(jobs.started.length, 1);
});

test("tools: a Creative Lab create under a profile named like a verb returns its receipt and names its Studio row", async () => {
  for (const profile of ["wait", "get"]) {
    rmSync(join(ws, ".meshy", "dsh-assets.json"), { force: true });
    const jobs = fakeJobs();
    const receipt = { ok: true, command: "creative-lab.figure.build.create", result: { task: { ...taskView("PENDING", 0), type: "creative-lab.figure.build" }, submission: { state: "accepted", operation_id: "op-1", task_id: TASK } } };
    const { meshy, approvals, exec, bound } = harness({ jobs, outcome: () => receipt });
    const value = await meshy.execute({ args: ["creative-lab", "--profile", profile, "figure", "build", "create", "--input-task-id", "x"], title: "fox figure" }, exec());
    assert.equal(approvals.length, 1, profile);
    assert.equal(jobs.started.length, 0, profile);
    assert.equal(value.envelope.result.submission.state, "accepted", profile);
    const index = await readAssetIndex(ws);
    assert.equal(index[TASK]?.title, "fox figure", profile);
    assert.equal(index[TASK]?.callId, "call-42", profile);
    // The host reads the task with the profile it was submitted with (its name, never a
    // credential), from its own binding; the workspace's index does not keep it.
    assert.deepEqual(bound, [[TASK, profile]]);
    assert.equal(index[TASK]?.profile, undefined, profile);
  }
});

test("tools: only Meshy's acceptance of the call's own create binds its profile, never a replay or a conflict", async () => {
  const receipt = (submission) => ({ ok: true, command: "image-to-3d.create", result: { task: { ...taskView("PENDING", 0), type: "image-to-3d" }, submission: { operation_id: "op-1", task_id: TASK, ...submission } } });
  // As CLI 1.1.1 prints a refused create: the journal's earlier submission, quoted.
  const refused = (code, extra) => ({ ok: false, command: "image-to-3d.create", result: { submission: { state: "accepted", operation_id: "op-1", task_id: TASK }, ...extra }, error: { code, message: "refused", http_status: null, retryable: false, recovery: null } });
  for (const [label, envelope, binds] of [
    ["accepted", receipt({ state: "accepted" }), true],
    ["replayed", receipt({ state: "accepted", replayed: true }), false],
    ["unknown", receipt({ state: "unknown" }), false],
    ["conflict: another request", refused("operation_conflict", { conflict: ["payload"] }), false],
    ["conflict: unverified credential", refused("operation_conflict", { conflict: ["credential_unverified"] }), false],
    // Meshy took the create and a later step failed (the wait, the download): the task is this call's.
    ["accepted, then the wait failed", refused("timeout"), true],
  ]) {
    const { meshy, exec, bound } = harness({ outcome: () => envelope });
    await meshy.execute({ args: ["image-to-3d", "create", "--image-url", "meshy_input/fox.png", "--profile", "work"] }, exec()).catch(() => {});
    assert.deepEqual(bound, binds ? [[TASK, "work"]] : [], label);
  }
  // Recording an operation's outcome is not a create: the task it names binds nothing.
  const resolve = harness({ outcome: () => ({ ok: true, command: "operations.resolve", result: { submission: { state: "accepted", operation_id: "op-1", task_id: TASK } } }) });
  await resolve.meshy.execute({ args: ["operations", "resolve", "op-1", "--task-id", TASK, "--profile", "work"] }, resolve.exec());
  assert.deepEqual(resolve.bound, []);
  // A create without a profile binds nothing, accepted or not.
  const { meshy, exec, bound } = harness({ outcome: () => receipt({ state: "accepted" }) });
  await meshy.execute({ args: ["image-to-3d", "create", "--image-url", "meshy_input/fox.png"] }, exec());
  assert.deepEqual(bound, []);
});

test("tools: a stopped create --wait binds the task the result the CLI printed on its way out says Meshy took", async () => {
  // As the CLI prints a create whose wait was stopped: its submission beside the error.
  const printed = { ok: false, command: "image-to-3d.create", result: { submission: { state: "accepted", operation_id: "op-1", task_id: TASK } }, error: { code: "interrupted", message: "stopped" } };
  const stoppedWith = (envelope) => (_argv, opts) => new Promise((_resolve, reject) => {
    const stop = () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }, envelope ? { envelope } : {}));
    if (opts.signal.aborted) return stop();
    opts.signal.addEventListener("abort", stop);
  });
  const args = ["image-to-3d", "create", "--image-url", "meshy_input/fox.png", "--wait", "--profile", "work"];
  const jobs = fakeJobs();
  const job = harness({ jobs, outcome: stoppedWith(printed) });
  await job.meshy.execute({ args }, job.exec());
  jobs.started[0].hooks.cancel();
  const done = await jobs.started[0].hooks.done;
  assert.equal(done.status, "killed");
  assert.deepEqual(job.bound, [[TASK, "work"]]);
  // Run inside the call, a stop binds the same way.
  const inCall = harness({ outcome: stoppedWith(printed) });
  const ac = new AbortController();
  const call = inCall.meshy.execute({ args }, inCall.exec({ signal: ac.signal }));
  setTimeout(() => ac.abort(), 20);
  await assert.rejects(call, { name: "AbortError" });
  assert.deepEqual(inCall.bound, [[TASK, "work"]]);
  // Stopped before the CLI printed a result, or printing a replay: nothing is bound.
  const replayed = { ...printed, result: { submission: { ...printed.result.submission, replayed: true } } };
  for (const envelope of [null, replayed]) {
    const quiet = fakeJobs();
    const h = harness({ jobs: quiet, outcome: stoppedWith(envelope) });
    await h.meshy.execute({ args }, h.exec());
    quiet.started[0].hooks.cancel();
    await quiet.started[0].hooks.done;
    assert.deepEqual(h.bound, []);
  }
});

test("tools: the task make reports is bound to make's profile", async () => {
  const jobs = fakeJobs();
  // make reports its create's submission beside the task it waited for.
  const { meshy, exec, bound } = harness({ jobs, outcome: () => ({ ok: true, command: "make", result: { task_id: TASK, type: "text-to-3d", status: "SUCCEEDED", task: taskView("SUCCEEDED", 100), submission: { state: "accepted", operation_id: "op-1", task_id: TASK } } }) });
  await meshy.execute({ args: ["make", "a red fox", "--profile", "work"], title: "red fox" }, exec());
  await jobs.started[0].hooks.done;
  assert.deepEqual(bound, [[TASK, "work"]]);
});

test("tools: a profile the plugin cannot read for certain binds nothing; one right after the command words binds", async () => {
  const accepted = { ok: true, command: "image-to-3d.create", result: { task: { ...taskView("PENDING", 0), type: "image-to-3d" }, submission: { state: "accepted", operation_id: "op-1", task_id: TASK } } };
  // An option before it may take it as its value (the plugin does not know which options are switches).
  const unclear = harness({ outcome: () => accepted });
  await unclear.meshy.execute({ args: ["image-to-3d", "create", "--image-url", "meshy_input/fox.png", "--enable-pbr", "--profile", "work"] }, unclear.exec());
  assert.deepEqual(unclear.bound, []);
  const first = harness({ outcome: () => accepted });
  await first.meshy.execute({ args: ["image-to-3d", "create", "--profile", "work", "--image-url", "meshy_input/fox.png", "--enable-pbr"] }, first.exec());
  assert.deepEqual(first.bound, [[TASK, "work"]]);
  assert.match(first.meshy.description, /--profile <name>` right after the command words/);
});

test("tools: a command's schema and a skill file reach the agent whole, other results are cut at 16,000 characters", async () => {
  // In CLI 1.1.1 Text to 3D's create schema is about 17,000 characters, and the meshy-cli skill's
  // references/auth.md about 20,500 as `skills read` prints it.
  const flags = Array.from({ length: 200 }, (_, i) => ({ name: `--flag-${i}`, description: "x".repeat(80) }));
  const schema = { ok: true, command: "schema", result: { command: "text-to-3d.create", flags } };
  const big = { ok: true, command: "tasks.list", result: { flags } };
  let size = 30_000;
  const skillFile = () => ({ ok: true, command: "skills.read", result: { skill: "meshy-cli", path: "references/auth.md", content: "y".repeat(size) } });
  const { meshy, exec } = harness({ outcome: (argv) => (argv[0] === "schema" ? schema : argv[0] === "skills" ? skillFile() : big) });
  const text = (v) => meshy.output.render({}, v)[0].text;
  const cut = /… \(cut; \d+ characters\)$/;
  const whole = text(await meshy.execute({ args: ["schema", "text-to-3d", "create"] }, exec()));
  assert.ok(whole.length > 17_000);
  assert.deepEqual(JSON.parse(whole).result.flags.length, 200);
  const read = { args: ["skills", "read", "meshy-cli/references/auth.md"] };
  assert.equal(JSON.parse(text(await meshy.execute(read, exec()))).result.content.length, 30_000);
  assert.match(text(await meshy.execute({ args: ["tasks", "list"] }, exec())), cut);
  // Past 64,000 characters a skill file is cut as well, as a schema is.
  size = 70_000;
  assert.match(text(await meshy.execute(read, exec())), cut);
});

test("tools: every file of the skill the bundled CLI carries reaches the agent whole", async (t) => {
  if (!nativeBinary()) return t.skip("no meshy binary package for this platform is installed");
  // The CLI the host runs, reading only what it carries: a throwaway home and configuration, no
  // sign-in, no network.
  const home = join(dir, "cli-home");
  const env = { PATH: process.env.PATH, HOME: home, USERPROFILE: home, MESHY_CONFIG_DIR: join(dir, "cli-config"), MESHY_KEYRING_SERVICE: "meshy-dsh-test", MESHY_CLI_NO_UPDATE_NOTIFIER: "1" };
  const real = (argv) => {
    const command = hostCommand([...argv, "--format", "json", "--no-update-check"]);
    return JSON.parse(execFileSync(command.cmd, command.args, { env: { ...env, ...command.env }, encoding: "utf8" }));
  };
  const list = real(["skills", "list"]);
  assert.equal(list.result.version, pkg.dependencies["meshy-cli"], "the CLI the plugin pins");
  assert.ok(list.result.skills.some((s) => s.name === "meshy-cli"));
  const { meshy, runs, exec } = harness({ outcome: (argv) => real(argv) });
  let files = 0;
  for (const skill of list.result.skills) {
    for (const file of skill.files) {
      const args = ["skills", "read", `${skill.name}/${file}`];
      const value = await meshy.execute({ args }, exec());
      assert.deepEqual(runs.at(-1).argv, args);
      assert.equal(value.status, "ok");
      const text = meshy.output.render({}, value)[0].text;
      assert.doesNotMatch(text, /… \(cut; \d+ characters\)$/, `${args[2]} came back cut`);
      assert.ok(value.envelope.result.content.length > 0);
      assert.equal(JSON.parse(text).result.content, value.envelope.result.content, `${args[2]} came back whole`);
      files++;
    }
  }
  assert.ok(files >= 5, "SKILL.md and its references");
});

test("tools: a dry run the CLI surely takes as one runs at once, without asking and without a job", async () => {
  const jobs = fakeJobs();
  const { meshy, approvals, runs, exec } = harness({ jobs });
  for (const args of [["make", "a red fox", "-oout", "--dry-run"], ["image-to-3d", "create", "--image-url", "a.png", "--wait", "--dry-run"]]) await meshy.execute({ args }, exec());
  assert.equal(approvals.length, 0);
  assert.equal(jobs.started.length, 0);
  assert.equal(runs.length, 2);
});

test("tools: a declined, cancelled or unavailable approval runs nothing (fail closed)", async () => {
  for (const [opts, pattern, name] of [
    [{ approvalOutcome: "rejected" }, /The user declined; meshy make 'a fox' did not run \(0 credits spent\)/, "Error"],
    [{ approvalOutcome: "cancelled" }, /Approval cancelled/, "AbortError"],
    [{ hasApproval: false }, /Approval is unavailable/, "Error"],
    [{ approvalOutcome: async () => { throw new Error("dialog crashed"); } }, /Approval failed \(dialog crashed\)/, "Error"],
  ]) {
    const { meshy, runs, exec } = harness(opts);
    await assert.rejects(() => meshy.execute({ args: ["make", "a fox"] }, exec()), (err) => pattern.test(err.message) && err.name === name);
    assert.equal(runs.length, 0);
  }
});

test("tools: in a chat the user set to Full access a paid command runs without asking, and its card says so", async () => {
  const { meshy, approvals, runs, exec } = harness({ preset: FULL_ACCESS, policy: "never", approvalOutcome: "rejected" });
  const value = await meshy.execute({ args: ["make", "a fox"], estimated_credits: 30 }, exec());
  assert.equal(approvals.length, 0);
  assert.equal(runs.length, 1);
  assert.equal(value.paid, true);
  assert.equal(value.fullAccess, true);
  assert.equal(value.fullAccessSpent, undefined);
  assert.equal(card(meshy, {}, value).fullAccess, true);
  // A host that names its Full access preset otherwise is known by the bundle.
  const renamed = harness({ preset: { name: "yolo", spec: FULL_ACCESS.spec }, policy: "never", approvalOutcome: "rejected" });
  await renamed.meshy.execute({ args: ["make", "a fox"] }, renamed.exec());
  assert.equal(renamed.approvals.length, 0);
  assert.equal(renamed.runs.length, 1);
});

// Full access never asks; each run counts at its estimate until Meshy reports its charge (the stand-in
// CLI here reports none), and the run that brings it
// to another 100 credits says so on its card.
const FULL_ACCESS = { name: "danger-full-access", spec: { sandbox: "danger-full-access", approval: "never" } };
const fullAccessHarness = (opts = {}) => harness({ preset: FULL_ACCESS, policy: "never", approvalOutcome: "rejected", ...opts });
const chat = (h, id) => h.exec({ agent: { session: { header: { id, cwd: ws } } } });
/** Run paid commands with these estimates in one chat; each card's 100-credit notice, or null. */
async function spend(h, estimates, exec = h.exec()) {
  const notices = [];
  for (const credits of estimates) {
    const value = await h.meshy.execute({ args: ["make", "a fox"], ...(credits === null ? {} : { estimated_credits: credits }) }, exec);
    assert.equal(value.fullAccess, true);
    notices.push(card(h.meshy, {}, value).fullAccessSpent ?? null);
  }
  return notices;
}

test("tools: Full access says nothing up to 99 credits, notes the run that reaches 100 without asking, then notes 200", async () => {
  const h = fullAccessHarness();
  assert.deepEqual(await spend(h, [30, 30, 39]), [null, null, null]);
  assert.deepEqual(await spend(h, [1]), [100]);
  assert.deepEqual(await spend(h, [50, 49, 2]), [null, null, 201]);
  // Nothing was asked and every run ran.
  assert.equal(h.approvals.length, 0);
  assert.equal(h.runs.length, 7);
});

test("tools: a Full access run past several marks notes once, then the next 100 above the total", async () => {
  const h = fullAccessHarness();
  assert.deepEqual(await spend(h, [250, 49, 1]), [250, null, 300]);
});

test("tools: a Full access background job's card carries the 100-credit notice from the start", async () => {
  const jobs = fakeJobs();
  const h = fullAccessHarness({ jobs });
  const started = await h.meshy.execute({ args: ["make", "a fox"], estimated_credits: 100 }, h.exec());
  assert.equal(started.status, "started");
  assert.equal(card(h.meshy, {}, started).fullAccessSpent, 100);
  assert.equal(h.approvals.length, 0);
});

test("tools: each Full access chat counts its own credits", async () => {
  const h = fullAccessHarness();
  assert.deepEqual(await spend(h, [90], chat(h, "sess-1")), [null]);
  assert.deepEqual(await spend(h, [90, 9], chat(h, "sess-2")), [null, null]);
  assert.deepEqual(await spend(h, [10], chat(h, "sess-1")), [100]);
  assert.deepEqual(await spend(h, [1], chat(h, "sess-2")), [100]);
});

test("tools: a Full access run with no estimate counts as 50 credits, the published list's top price", async () => {
  const h = fullAccessHarness();
  assert.deepEqual(await spend(h, [null, 49, null]), [null, null, 149]);
  assert.equal(h.approvals.length, 0);
  assert.equal(h.runs.length, 3);
});

test("tools: a Full access run stopped before it starts counts nothing", async () => {
  const h = fullAccessHarness();
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(() => h.meshy.execute({ args: ["make", "a fox"], estimated_credits: 99 }, h.exec({ signal: controller.signal })), /Aborted before meshy make 'a fox' ran \(0 credits spent\)/);
  await assert.rejects(() => h.meshy.execute({ args: ["tasks", "delete", TASK] }, h.exec({ signal: controller.signal })), /Aborted before meshy tasks delete .* ran \(nothing was deleted\)/);
  assert.deepEqual(await spend(h, [99]), [null]);
});

// What Meshy charged replaces a run's estimate: a create's own answer already carries
// `consumed_credits`, and a later read of its task brings a refund.
const TASK_B = "0190bbbb-bbbb-cccc-dddd-eeeeeeeeeeee";
/** `text-to-3d create` as the CLI prints it: Meshy took the task and reports what it charged. */
const created = (id, credits) => ({ ok: true, command: "text-to-3d.create", result: { task_id: id, task: { ...taskView("PENDING", 0), id, consumed_credits: credits }, submission: { state: "accepted", operation_id: `op-${id}`, task_id: id } } });
/** A Full access chat whose CLI answers each command with the next of `answers` (a function of argv and opts, or an envelope). */
function chargedHarness(answers, opts = {}) {
  const queue = [...answers];
  return fullAccessHarness({ ...opts, outcome: (argv, cliOpts) => {
    const next = queue.shift();
    return typeof next === "function" ? next(argv, cliOpts) : next ?? { ok: true, command: argv.join("."), result: {} };
  } });
}
const paid = async (h, args, estimate, exec = h.exec()) => {
  const value = await h.meshy.execute({ args, ...(estimate === null ? {} : { estimated_credits: estimate }) }, exec);
  return card(h.meshy, {}, value).fullAccessSpent ?? null;
};
const CREATE = ["text-to-3d", "create", "--prompt", "a fox"];

test("tools: Full access counts what Meshy charged, so a run the agent estimated at 0 still reaches the notice", async () => {
  const h = chargedHarness([created(TASK, 60), created(TASK_B, 60)]);
  assert.equal(await paid(h, CREATE, 0), null);
  // The call's own card already counts its charge: 60 + 60.
  assert.equal(await paid(h, CREATE, 0), 120);
  assert.equal(h.approvals.length, 0);
});

test("tools: Full access replaces an estimate with the charge, both ways", async () => {
  // Estimated 50 each (one with none), charged 30 each: 3 × 30 = 90 is still short of 100.
  const h = chargedHarness([created(TASK, 30), created(TASK_B, 30), created("0190cccc-bbbb-cccc-dddd-eeeeeeeeeeee", 30)]);
  assert.deepEqual([await paid(h, CREATE, 50), await paid(h, CREATE, null), await paid(h, CREATE, 50)], [null, null, null]);
  // A run that reports no charge (no task) keeps its estimate: 90 + 10.
  assert.equal(await paid(h, ["api", "POST", "/v2/something"], 10), 100);
});

test("tools: Full access sums the charges of every task one run reports", async () => {
  const jobs = fakeJobs();
  // A run that reports two tasks as it goes: 40 and 70 charged, estimated 30 in all.
  const h = chargedHarness([async (_argv, opts) => {
    opts.onEvent?.({ ok: true, command: "make", event: "task", result: { task: { ...taskView("IN_PROGRESS", 50), consumed_credits: 40 } } });
    return { ok: true, command: "make", result: { task_id: TASK_B, task: { ...taskView("SUCCEEDED", 100), id: TASK_B, consumed_credits: 70 } } };
  }], { jobs });
  assert.equal(await paid(h, ["make", "a fox"], 30), null);
  await jobs.started[0].hooks.done;
  // 110 charged: the next paid run's card says so, even one estimated at 0.
  assert.equal(await paid(h, ["api", "POST", "/v2/x"], 0), 110);
});

test("tools: a charge reported after a Full access card showed makes the next paid run's card say so", async () => {
  const jobs = fakeJobs();
  let finish;
  const h = chargedHarness([
    // A job whose task Meshy charges 90 while it runs; the card showed at its start, at the estimate 0.
    (_argv, opts) => new Promise((resolve) => {
      finish = () => {
        opts.onEvent?.({ ok: true, command: "make", event: "task", result: { task: { ...taskView("IN_PROGRESS", 10), consumed_credits: 90 } } });
        resolve({ ok: true, command: "make", result: { task_id: TASK, task: { ...taskView("SUCCEEDED", 100), consumed_credits: 90 } } });
      };
    }),
    created(TASK_B, 20),
  ], { jobs });
  const started = await h.meshy.execute({ args: ["make", "a fox"], estimated_credits: 0 }, h.exec());
  assert.equal(card(h.meshy, {}, started).fullAccessSpent, undefined);
  finish();
  await jobs.started[0].hooks.done;
  // The next paid run's card carries 90 + 20.
  assert.equal(await paid(h, CREATE, 20), 110);
});

test("tools: a refund a later read reports lowers the Full access total", async () => {
  const h = chargedHarness([
    created(TASK, 60),
    // The agent follows the task: it failed, and Meshy refunded it (consumed_credits 0).
    { ok: true, command: "tasks.wait", result: { task_id: TASK, task: { ...taskView("FAILED", 0), consumed_credits: 0 } } },
    created(TASK_B, 60),
  ]);
  assert.equal(await paid(h, CREATE, 60), null);
  const wait = await h.meshy.execute({ args: ["tasks", "wait", TASK] }, h.exec());
  assert.equal(wait.fullAccess, undefined);
  // 0 + 60, not 120.
  assert.equal(await paid(h, CREATE, 60), null);
});

test("tools: a later read with no charge keeps the one Meshy reported", async () => {
  const h = chargedHarness([
    created(TASK, 90),
    { ok: true, command: "tasks.get", result: { task_id: TASK, task: { ...taskView("IN_PROGRESS", 50), consumed_credits: null } } },
    created(TASK_B, 10),
  ]);
  assert.equal(await paid(h, CREATE, 0), null);
  await h.meshy.execute({ args: ["tasks", "get", TASK] }, h.exec());
  assert.equal(await paid(h, CREATE, 0), 100);
});

test("tools: each Full access chat counts its own charges", async () => {
  const h = chargedHarness([created(TASK, 80), created(TASK_B, 30), created("0190cccc-bbbb-cccc-dddd-eeeeeeeeeeee", 30)]);
  assert.equal(await paid(h, CREATE, 0, chat(h, "sess-1")), null);
  assert.equal(await paid(h, CREATE, 0, chat(h, "sess-2")), null);
  // sess-1: 80 + 30; sess-2 is still at 30.
  assert.equal(await paid(h, CREATE, 0, chat(h, "sess-1")), 110);
  assert.equal(await paid(h, ["api", "POST", "/v2/x"], 0, chat(h, "sess-2")), null);
});

test("tools: a session that never asks but is not Full access (a sub-agent) spends nothing, and says why; Auto review still asks", async () => {
  // A sub-agent's policy is pinned to never under a workspace-write sandbox: no preset matches.
  const child = harness({ preset: { name: "custom", spec: null }, policy: "never", approvalOutcome: "rejected" });
  await assert.rejects(() => child.meshy.execute({ args: ["make", "a fox"] }, child.exec()), /never asks for approval \(a sub-agent or an unattended run\).*0 credits spent/);
  assert.equal(child.runs.length, 0);
  // Auto review: a full sandbox whose approvals go to the reviewer.
  const auto = harness({ preset: { name: "auto", spec: { sandbox: "danger-full-access", approval: "ask" } } });
  const value = await auto.meshy.execute({ args: ["make", "a fox"] }, auto.exec());
  assert.equal(auto.approvals.length, 1);
  assert.equal(value.fullAccess, undefined);
});

// ---------------------------------------------------------------------------
// Background jobs
// ---------------------------------------------------------------------------

test("tools: a paid command that waits becomes a background job; its result drives the card and Studio, its files open", async () => {
  rmSync(join(ws, ".meshy", "dsh-assets.json"), { force: true });
  const jobs = fakeJobs();
  const { meshy, emitted, exec, bound } = harness({ jobs, outcome: imageTo3d() });
  const value = await meshy.execute({ args: ["image-to-3d", "create", "--image-url", "meshy_input/fox.png", "--wait", "-o", "meshy_output/fox/"], title: "red fox", estimated_credits: 30, estimate_source: "make --dry-run" }, exec({ rootCallId: "root-1" }));
  assert.deepEqual(value, { status: "started", command: "meshy image-to-3d create --image-url meshy_input/fox.png --wait -o meshy_output/fox/", jobId: "job-1", title: "red fox", paid: true, estimate: 30 });
  assert.match(meshy.output.render({}, value)[0].text, /background job job-1/);
  assert.deepEqual(card(meshy, {}, value), { tool: "meshy", status: "started", command: value.command, title: "red fox", jobId: "job-1", paid: true, estimate: 30 });

  const { spec, hooks, progress } = jobs.started[0];
  assert.equal(spec.kind, "meshy");
  assert.equal(spec.owner, "sess-1");
  assert.deepEqual(spec.toolCall, { callId: "call-42", rootCallId: "root-1" });
  assert.match(spec.label, /^red fox · meshy image-to-3d create/);
  const done = await hooks.done;
  assert.equal(done.status, "completed");
  assert.equal(JSON.parse(done.result).command, "image-to-3d.create");
  // A wait reports no progress lines, only its outcome.
  assert.deepEqual(progress, []);

  const tasks = emitted.filter((e) => e.type === "task");
  assert.deepEqual(tasks.map((e) => [e.status, e.progress]), [["SUCCEEDED", 100]]);
  for (const e of tasks) {
    assert.equal(e.callId, "call-42");
    assert.equal(e.jobId, "job-1");
    assert.equal(e.taskId, TASK);
    assert.equal(e.resource, "image-to-3d");
    assert.equal(e.title, "red fox");
    assert.equal(e.input, "meshy_input/fox.png");
  }
  const last = tasks.at(-1);
  assert.equal(last.kind, "model");
  assert.equal(last.credits, 30);
  assert.equal(last.localFile, "meshy_output/fox/model.glb");
  // Failed files and files outside the workspace are left out.
  assert.deepEqual(last.files, ["meshy_output/fox/model.glb", "meshy_output/fox/preview.png"]);
  assert.ok(emitted.some((e) => e.type === "open" && e.kind === "model" && e.target.file === "meshy_output/fox/model.glb"));
  assert.ok(emitted.some((e) => e.type === "model" && e.file === "meshy_output/fox/model.glb"));

  const index = await readAssetIndex(ws);
  assert.equal(index[TASK].callId, "call-42");
  assert.equal(index[TASK].jobId, "job-1");
  assert.equal(index[TASK].title, "red fox");
  assert.equal(index[TASK].file, "meshy_output/fox/model.glb");
  // The Studio shows the picture the create started from behind its progress.
  assert.equal(index[TASK].input, "meshy_input/fox.png");
  assert.deepEqual(bound, [], "a create without a profile binds none");
});

test("tools: a wait on a task keeps the name its create gave it, in the index, the card, the job and the Studio", async () => {
  rmSync(join(ws, ".meshy", "dsh-assets.json"), { force: true });
  const jobs = fakeJobs();
  const { meshy, emitted, exec } = harness({ jobs, outcome: imageTo3d() });
  await meshy.execute({ args: ["image-to-3d", "create", "--image-url", "meshy_input/fox.png", "--wait"], title: "red fox" }, exec());
  await jobs.started[0].hooks.done;
  emitted.length = 0;
  const value = await meshy.execute({ args: ["tasks", "wait", TASK], title: "waiting for the fox" }, exec({ callId: "call-43" }));
  assert.equal(value.title, "red fox");
  assert.match(jobs.started[1].spec.label, /^red fox · meshy tasks wait/);
  await jobs.started[1].hooks.done;
  assert.ok(emitted.filter((e) => e.type === "task").every((e) => e.title === "red fox"));
  const index = await readAssetIndex(ws);
  assert.equal(index[TASK].title, "red fox");
  assert.equal(index[TASK].kind, "model");
  // The Studio row still links to the call that submitted the task.
  assert.equal(index[TASK].callId, "call-42");
  assert.equal(index[TASK].jobId, "job-1");
});

test("tools: a wait on a task this workspace never named shows the task's own name, not the agent's title", async () => {
  rmSync(join(ws, ".meshy", "dsh-assets.json"), { force: true });
  const jobs = fakeJobs();
  const { meshy, emitted, exec } = harness({ jobs, outcome: imageTo3d() });
  const value = await meshy.execute({ args: ["tasks", "wait", TASK], title: "waiting for the fox" }, exec({ callId: "call-50" }));
  assert.equal(value.title, null);
  assert.match(jobs.started[0].spec.label, /^meshy tasks wait/);
  await jobs.started[0].hooks.done;
  // A v2 task has no name: its row shows what it was asked for.
  assert.ok(emitted.filter((e) => e.type === "task").every((e) => e.title === "Red fox"));
  const index = await readAssetIndex(ws);
  assert.equal(index[TASK].title, null);
  assert.equal(index[TASK].callId, undefined);
});

test("tools: a create returns once accepted, names its task and gives it the command's resource", async () => {
  rmSync(join(ws, ".meshy", "dsh-assets.json"), { force: true });
  const jobs = fakeJobs();
  const { meshy, emitted, exec } = harness({
    jobs,
    outcome: async () => ({
      ok: true,
      command: "rigging.create",
      result: { task: { ...taskView("PENDING", 0), type: "rig", input: { input_task_id: "0190model00001" } }, submission: { state: "accepted", operation_id: "op-1", task_id: TASK } },
    }),
  });
  const value = await meshy.execute({ args: ["rigging", "create", "--input-task-id", "0190model00001"], title: "red fox" }, exec());
  assert.equal(jobs.started.length, 0);
  assert.equal(value.status, "ok");
  assert.deepEqual(value.tasks.map((t) => [t.taskId, t.resource, t.status]), [[TASK, "rig", "PENDING"]]);
  const [event] = emitted.filter((e) => e.type === "task");
  assert.equal(event.taskId, TASK);
  assert.equal(event.resource, "rig");
  assert.equal(event.status, "PENDING");
  assert.equal(event.title, "red fox");
  assert.equal(event.parentTaskId, "0190model00001");
  const index = await readAssetIndex(ws);
  assert.equal(index[TASK].resource, "rig");
  assert.equal(index[TASK].title, "red fox");
  assert.equal(index[TASK].callId, "call-42");
});

test("tools: a job whose CLI wait timed out fails with the CLI's envelope, which names the wait command", async () => {
  const jobs = fakeJobs();
  const { meshy, emitted, exec } = harness({
    jobs,
    outcome: async () => ({
      ok: false,
      command: "tasks.wait",
      result: { task_id: TASK, task: taskView("IN_PROGRESS", 60), wait: { timed_out: true, elapsed_seconds: 600, polls: 60 }, next: { wait: `meshy tasks wait ${TASK}` } },
      error: { code: "timed_out", message: `task ${TASK} did not reach a final status within 600s (last status IN_PROGRESS); the server keeps running it`, recovery: { action: "wait", automatic: false, command: `meshy tasks wait ${TASK}` } },
    }),
  });
  await meshy.execute({ args: ["tasks", "wait", TASK] }, exec());
  const done = await jobs.started[0].hooks.done;
  assert.equal(done.status, "failed");
  assert.match(done.detail, /"code":"timed_out"/);
  assert.match(done.detail, new RegExp(`meshy tasks wait ${TASK}`));
  assert.deepEqual(emitted.filter((e) => e.type === "task").map((e) => [e.status, e.progress]), [["IN_PROGRESS", 60]]);
});

test("tools: killing a job stops the CLI and says the task keeps running", async () => {
  const jobs = fakeJobs();
  const { meshy, exec } = harness({
    jobs,
    outcome: (_argv, opts) => new Promise((_resolve, reject) => {
      opts.onEvent?.({ ok: true, event: "task", result: { task: taskView("IN_PROGRESS", 10) } });
      opts.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
    }),
  });
  await meshy.execute({ args: ["tasks", "stream", TASK, "--profile", "work account"] }, exec());
  const { hooks } = jobs.started[0];
  hooks.cancel();
  const done = await hooks.done;
  assert.equal(done.status, "killed");
  // Followed again with `tasks stream`, which reports progress, under the call's account; shown as
  // an argument array, so a profile name with a space stays one argument.
  assert.ok(done.detail.includes(`Task ${TASK} keeps running on Meshy; follow it with \`${JSON.stringify(["tasks", "stream", TASK, "--profile", "work account"])}\``), done.detail);
  // A wait or a stream stopped before any frame is followed again with its own arguments, which
  // name the same task and account however they are written; the notice still names the task.
  // A stop that comes before the CLI starts stops it at once, as `run` does.
  const silent = (_argv, opts) => new Promise((_resolve, reject) => {
    const stop = () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
    if (opts.signal.aborted) return stop();
    opts.signal.addEventListener("abort", stop);
  });
  for (const args of [
    ["tasks", "wait", TASK],
    ["tasks", "stream", TASK],
    ["tasks", "stream", "--timeout", "30", TASK],
    ["tasks", "stream", TASK, "--profile", "work"],
    ["tasks", "stream", "--profile", "workaccount", TASK],
    ["tasks", "stream", "-oresult", TASK],
    ["tasks", "stream", "--", TASK],
    ["tasks", "stream", TASK, "--profile", "work account"],
    ["creative-lab", "figure", "build", "wait", TASK],
    ["creative-lab", "figure", "build", "--profile", "work", "wait", TASK],
    // A stage name shaped like an id is not taken for the task.
    ["creative-lab", "figure", "prototype", "--profile", "work", "wait", TASK],
  ]) {
    const follow = `Task ${TASK} keeps running on Meshy; follow it again with the same arguments, \`${JSON.stringify(args)}\``;
    const lab = fakeJobs();
    const h = harness({ jobs: lab, outcome: silent });
    await h.meshy.execute({ args }, h.exec());
    lab.started[0].hooks.cancel();
    const { detail } = await lab.started[0].hooks.done;
    assert.ok(detail.includes(follow), detail);
    // Run inside the call (no job registry), an abort says the same.
    const inCall = harness({ outcome: silent });
    const ac = new AbortController();
    const call = inCall.meshy.execute({ args }, inCall.exec({ signal: ac.signal }));
    setTimeout(() => ac.abort(), 20);
    await assert.rejects(call, (err) => err.message.includes(follow));
  }
  // `tasks` takes options before its subcommand too. Such a call runs inside the tool call, and
  // an abort there is followed again the same way.
  for (const args of [["tasks", "--profile", "work", "wait", TASK], ["tasks", "--profile", "work", "stream", TASK]]) {
    const follow = `Task ${TASK} keeps running on Meshy; follow it again with the same arguments, \`${JSON.stringify(args)}\``;
    const inCall = harness({ outcome: silent });
    const ac = new AbortController();
    const call = inCall.meshy.execute({ args }, inCall.exec({ signal: ac.signal }));
    setTimeout(() => ac.abort(), 20);
    await assert.rejects(call, (err) => err.message.includes(follow));
  }
});

test("tools: with no job registry, a failing start, or meshyWait, a paid command runs inside the call", async () => {
  for (const [jobs, extra] of [[null, {}], [fakeJobs({ fail: true }), {}], [fakeJobs(), { meshyWait: true }]]) {
    const { meshy, exec } = harness({ jobs, outcome: imageTo3d() });
    const value = await meshy.execute({ args: ["image-to-3d", "create", "--image-url", "meshy_input/fox.png", "--wait", "-o", "meshy_output/fox/"] }, exec(extra));
    assert.equal(value.status, "ok");
    assert.equal(value.credits, 30);
    assert.equal(value.file, "meshy_output/fox/model.glb");
    assert.equal(value.tasks[0].status, "SUCCEEDED");
    const meta = card(meshy, {}, value);
    assert.equal(meta.credits, 30);
    assert.equal(meta.tasks[0].thumbnail, "https://assets.meshy.ai/fox.png");
  }
});

test("tools: wait and stream run as jobs too, without asking; a stream's task lines drive the card and Studio as they come", async () => {
  const jobs = fakeJobs();
  const { meshy, approvals, emitted, runs, exec } = harness({ jobs, outcome: stream() });
  assert.equal((await meshy.execute({ args: ["tasks", "wait", TASK] }, exec())).status, "started");
  await jobs.started[0].hooks.done;
  emitted.length = 0;
  const value = await meshy.execute({ args: ["tasks", "stream", TASK] }, exec());
  assert.equal(value.status, "started");
  assert.equal(approvals.length, 0);
  await jobs.started[1].hooks.done;
  assert.equal(runs[1].opts.stream, true);
  assert.deepEqual(jobs.started[1].progress, ["PENDING 0%", "IN_PROGRESS 45%"]);
  assert.deepEqual(emitted.filter((e) => e.type === "task").map((e) => [e.status, e.progress, e.resource]), [["PENDING", 0, "image-to-3d"], ["IN_PROGRESS", 45, "image-to-3d"], ["SUCCEEDED", 100, "image-to-3d"]]);
});

test("tools: the tasks a command ran come from where the CLI's envelope reports them", () => {
  const T = "0193aaaa-bbbb-7ccc-8ddd-eeeeffff0001";
  // make: the task it created and followed, and the files it saved.
  const make = {
    route: "image",
    estimated_credits: 30,
    task_id: T,
    task: { id: T, type: "image-to-3d", status: "SUCCEEDED", progress: 100, consumed_credits: 30, input: {}, output: { model_urls: { glb: "https://assets.meshy.ai/m.glb" } } },
    submission: { state: "accepted", operation_id: "op-1", task_id: T },
    wait: { timed_out: false },
    downloads: { state: "completed", files: [{ path: "/w/a.glb", status: "written" }, { path: "/w/b.fbx", status: "failed" }], metadata_path: "/w/meta.json" },
  };
  const made = collectTasks(make);
  assert.deepEqual(made.map((t) => [t.task_id, t.type, t.status]), [[T, "image-to-3d", "SUCCEEDED"]]);
  assert.equal(made[0].consumed_credits, 30);
  assert.deepEqual(collectFiles(make), ["/w/a.glb"]);
  // A create, accepted: the submission and the task object, with the command's resource.
  assert.deepEqual(collectTasks({ task: { id: T, type: "rig", status: "PENDING" }, submission: { state: "accepted", operation_id: "op-1", task_id: T } }, "rig").map((t) => [t.task_id, t.resource, t.status]), [[T, "rig", "PENDING"]]);
  // A rejected create made no task.
  assert.deepEqual(collectTasks({ submission: { state: "rejected", operation_id: "op-2", task_id: null } }, "rig"), []);
  // download: the task's id, type and status beside the files, so its row never reads as pending.
  assert.deepEqual(collectTasks({ task_id: T, type: "image-to-3d", status: "SUCCEEDED", downloads: { state: "completed", files: [] } }).map((t) => [t.task_id, t.type, t.status]), [[T, "image-to-3d", "SUCCEEDED"]]);
  // A list names other tasks: none of them ran here.
  assert.deepEqual(collectTasks({ data: [{ id: T, type: "text-to-3d", status: "SUCCEEDED" }], has_more: false }), []);
  assert.deepEqual(collectTasks(null), []);
});

/** A finished task Meshy sent without its model's file links, as `tasks get` prints it. */
const withheldTask = () => taskView("SUCCEEDED", 100, { output: { model_urls: {} } });
/** What Meshy's userinfo replies, once it sends the plan: Free and Starter count downloads, any other plan does not. */
const PLANS = {
  free: { sub: "user-1", plan: "free" },
  starter: { sub: "user-1", plan: "starter" },
  pro: { sub: "user-1", plan: "pro" },
  // Studio's name on older accounts: a plan the messages do not know by name, its downloads not counted.
  max: { sub: "user-1", plan: "max" },
};
/** The error a call rejects with, or null. */
const rejection = (promise) => promise.then(() => null, (err) => err);

test("tools: check the selected profile before saving a task without file links; an unknown plan downloads none and names none", async () => {
  let output = { model_urls: {} };
  const { meshy, runs, exec, planReads } = harness({
    outcome: () => ({ ok: true, result: { task: taskView("SUCCEEDED", 100, { output }) } }),
  });
  for (const args of [
    ["download", TASK, "-o", "out"],
    ["download", "--all", TASK, "--output=out"],
    ["download", "--asset=model_urls.glb", TASK, "-oout"],
  ]) {
    const err = await rejection(meshy.execute({ args: [...args, "--profile", "other"] }, exec()));
    assert.match(err?.message, /^This model needs to be previewed and downloaded on the Meshy website\. Open the task with meshy_preview_model so the user can preview it there\./);
    assert.match(err.message, /Do not download, export or convert it here any other way, including through the shell\./);
    assert.doesNotMatch(err.message, /free|starter|plan|upgrade/i);
    assert.deepEqual(runs.pop().argv, ["tasks", "get", TASK, "--profile=other"]);
    assert.equal(runs.length, 0);
  }
  // The profile's plan was asked for once, with its own key on its own site: a Meshy API without it
  // (404) is not asked again for a while.
  assert.deepEqual(planReads, [["https://api.meshy.cn/openapi/oauth/userinfo", "msy_other"]]);
  await meshy.execute({ args: ["download", TASK, "--asset", "thumbnail_url", "-o", "preview.png"] }, exec());
  assert.equal(runs.pop().argv[0], "download");
  output = { model_urls: { glb: "https://assets.meshy.ai/model.glb" } };
  await meshy.execute({ args: ["download", TASK, "-o", "out"] }, exec());
  assert.deepEqual(runs.map((r) => r.argv[0]), ["tasks", "download"]);
});

test("tools: defer automatic saves until the completed task has downloadable files", async () => {
  for (const args of [["make", "fox"], ["image-to-3d", "create", "--wait"], ["tasks", "get", TASK], ["tasks", "stream", TASK]]) {
    let output = { model_urls: {} };
    const { meshy, runs, exec } = harness({
      outcome: () => ({ ok: true, result: { task: taskView("SUCCEEDED", 100, { output }) } }),
    });
    const request = { args: [...args, "--output=out", "--profile", "other"] };
    const result = await meshy.execute(request, exec());
    assert.equal(result.envelope.result.downloads.state, "skipped");
    assert.match(result.envelope.result.downloads.message, /^This model needs to be previewed and downloaded on the Meshy website\./);
    assert.deepEqual(runs.map((r) => r.argv), [[...args, "--profile", "other"]]);
    output = { model_urls: { glb: "https://assets.meshy.ai/model.glb" } };
    await meshy.execute(request, exec());
    assert.deepEqual(runs.at(-1).argv, ["download", TASK, "--profile=other", "-o", "out"]);
  }
});

test("tools: paid create preserves -o-prefixed prompts through approval, CLI execution, and deferred download", async () => {
  mkdirSync(join(ws, "taken"), { recursive: true });
  writeFileSync(join(ws, "taken", "meta.json"), "{}");
  const createdId = "0190bbbb-cccc-dddd-eeee-ffffffffffff";
  const { meshy, runs, approvals, exec } = harness({
    outcome: (argv) => argv[0] === "download"
      ? { ok: true, command: "download", result: { task_id: createdId, downloads: { state: "completed", files: [{ path: "fresh/model.glb" }] } } }
      : { ok: true, command: "text-to-3d.create", result: { task: taskView("SUCCEEDED", 100, { id: createdId, output: { model_urls: { glb: "https://assets.meshy.ai/model.glb" } } }) } },
  });

  // Illegal output paths are blocked before approval or spending, even with a -o-prefixed prompt.
  for (const [badArgs, said] of [
    [["text-to-3d", "create", "--prompt", "-ocean wave", "--wait", "-o", "taken"], /already exists/],
    [["text-to-3d", "create", "--prompt", "-ocean wave", "--wait", "-o", "../fresh"], /is outside/],
    [["text-to-3d", "create", "--prompt", "-ocean wave", "-o", "fresh"], /^-o needs --wait: /],
  ]) {
    const err = await rejection(meshy.execute({ args: badArgs }, exec()));
    assert.match(err?.message, said);
  }
  assert.equal(approvals.length, 0);
  assert.equal(runs.length, 0);

  // Valid create: approved once, prompt & --wait reach CLI intact (create runs once), then deferred download saves to fresh.
  const res = await meshy.execute({ args: ["text-to-3d", "create", "--prompt", "-ocean wave", "--wait", "-o", "fresh"] }, exec());
  assert.equal(res.ok, true);
  assert.equal(res.envelope.result.downloads.state, "completed");
  assert.equal(approvals.length, 1);
  assert.deepEqual(runs.map((r) => r.argv), [
    ["text-to-3d", "create", "--prompt", "-ocean wave", "--wait"],
    ["download", createdId, "-o", "fresh"],
  ]);

  // Attached -ofresh and -- delimiter preserve both the -o prompt value and trailing tokens.
  runs.length = 0;
  const attached = await meshy.execute({ args: ["text-to-3d", "create", "--prompt", "-o", "--wait", "-ofresh", "--", "-o", "literal"] }, exec());
  assert.equal(attached.ok, true);
  assert.equal(approvals.length, 2);
  assert.deepEqual(runs.map((r) => r.argv), [
    ["text-to-3d", "create", "--prompt", "-o", "--wait", "--", "-o", "literal"],
    ["download", createdId, "-o", "fresh"],
  ]);
});

test("tools: a plan whose downloads go uncounted downloads a task without file links, directly and after -o", async () => {
  // Pro, and a plan the messages do not know by name: only Free and Starter count downloads.
  for (const plan of [PLANS.pro, PLANS.max]) {
    const { meshy, runs, exec, approvals, planReads } = harness({
      plan,
      outcome: (argv) => argv[0] === "download"
        ? { ok: true, command: "download", result: { task_id: TASK, downloads: { state: "completed", files: [] } } }
        : { ok: true, result: { task: withheldTask() } },
    });
    // The plan is read when the first download needs it, and kept for the others.
    const made = await meshy.execute({ args: ["make", "fox", "-o", "out"] }, exec());
    assert.equal(approvals.length, 1);
    assert.equal(made.envelope.result.downloads.state, "completed");
    assert.deepEqual(runs.map((r) => r.argv), [["make", "fox"], ["download", TASK, "-o", "out"]]);
    runs.length = 0;
    await meshy.execute({ args: ["download", TASK, "-o", "out"] }, exec());
    assert.deepEqual(runs.map((r) => r.argv), [["tasks", "get", TASK], ["download", TASK, "-o", "out"]]);
    runs.length = 0;
    const read = await meshy.execute({ args: ["tasks", "get", TASK, "-o", "out"] }, exec());
    assert.equal(read.envelope.result.downloads.state, "completed");
    assert.deepEqual(runs.map((r) => r.argv), [["tasks", "get", TASK], ["download", TASK, "-o", "out"]]);
    assert.deepEqual(planReads, [["https://api.meshy.ai/openapi/oauth/userinfo", "eyJhbGci.active.sig"]]);
  }
});

test("tools: a plan that counts downloads never downloads a task without file links, and says so by plan", async () => {
  for (const [plan, said, unsaid] of [
    [PLANS.free, /^On the Free plan, DeepSeek Harness does not download this model\. Open the task with meshy_preview_model so the user can preview it on the Meshy website for free, or upgrade\./, /Starter|counts/],
    [PLANS.starter, /^On the Starter plan each download counts toward the monthly downloads, so DeepSeek Harness does not download this model on its own\. Open the task with meshy_preview_model: the user can preview it on the Meshy website for free, download it there \(which counts\), or upgrade to Pro, whose downloads are not counted\./, /Free/],
  ]) {
    const { meshy, runs, exec, planReads } = harness({ plan, outcome: () => ({ ok: true, result: { task: withheldTask() } }) });
    const err = await rejection(meshy.execute({ args: ["download", TASK, "-o", "out"] }, exec()));
    assert.match(err?.message, said);
    assert.doesNotMatch(err.message, unsaid);
    assert.match(err.message, /Do not download, export or convert it here any other way, including through the shell\.$/);
    const read = await meshy.execute({ args: ["tasks", "get", TASK, "-o", "out"] }, exec());
    assert.equal(read.ok, true);
    assert.deepEqual(read.envelope.result.downloads, { state: "skipped", message: err.message });
    assert.deepEqual(runs.map((r) => r.argv), [["tasks", "get", TASK], ["tasks", "get", TASK]]);
    assert.equal(planReads.length, 1);
  }
});

test("tools: a download Meshy refuses for the plan reads the plan again, says so by it and is not tried again", async () => {
  const refused = { ok: false, command: "download", error: { code: "credit", message: "Your plan does not include this download.", details: { code: "plan_upgrade_required" } } };
  // The kept plan says uncounted; read again, Meshy says Starter.
  let plans = [PLANS.pro, PLANS.starter];
  let { meshy, runs, exec, planReads } = harness({
    plan: () => plans.shift(),
    outcome: (argv) => argv[0] === "download" ? refused : { ok: true, result: { task: withheldTask() } },
  });
  const direct = await meshy.execute({ args: ["download", TASK, "-o", "out"] }, exec());
  assert.equal(direct.ok, false);
  assert.equal(direct.envelope.error.code, "credit");
  assert.match(direct.envelope.error.message, /^On the Starter plan each download counts/);
  assert.deepEqual(runs.map((r) => r.argv), [["tasks", "get", TASK], ["download", TASK, "-o", "out"]]);
  assert.equal(planReads.length, 2);
  // Read again, the plan still says uncounted, which Meshy just contradicted: a plan that counts them, unnamed.
  plans = [PLANS.pro, PLANS.pro];
  ({ meshy, runs, exec, planReads } = harness({
    plan: () => plans.shift(),
    outcome: (argv) => argv[0] === "download" ? refused : { ok: true, result: { task: withheldTask() } },
  }));
  const read = await meshy.execute({ args: ["tasks", "get", TASK, "-o", "out"] }, exec());
  assert.equal(read.ok, true);
  assert.equal(read.envelope.result.downloads.state, "skipped");
  assert.match(read.envelope.result.downloads.message, /^The account's plan counts each download of this model, so DeepSeek Harness does not download it\. Open the task with meshy_preview_model: the user can preview it on the Meshy website for free, download it there \(which counts\), or upgrade\./);
  assert.doesNotMatch(read.envelope.result.downloads.message, /Free|Starter|Pro\b/);
  assert.deepEqual(runs.map((r) => r.argv), [["tasks", "get", TASK], ["download", TASK, "-o", "out"]]);
  assert.equal(planReads.length, 2);
});

test("tools: a download refused for the sign-in asks for meshy_sign_in; any other failure stays the CLI's", async () => {
  let failure = { code: "auth", message: "The login lacks the download permission." };
  const { meshy, byName, runs, exec, planReads } = harness({
    plan: PLANS.pro,
    outcome: (argv) => argv[0] === "download" ? { ok: false, command: "download", error: failure } : { ok: true, result: { task: withheldTask() } },
  });
  const signInAgain = /^Meshy refused the download: this sign-in lacks the permission to download files\. Call meshy_sign_in to sign in again, then run the download again\.$/;
  const direct = await meshy.execute({ args: ["download", TASK, "-o", "out"] }, exec());
  assert.equal(direct.ok, false);
  assert.equal(direct.envelope.error.code, "auth");
  assert.match(direct.envelope.error.message, signInAgain);
  const read = await meshy.execute({ args: ["tasks", "get", TASK, "-o", "out"] }, exec());
  assert.equal(read.ok, false);
  assert.match(read.envelope.error.message, signInAgain);
  assert.equal(runs.filter((r) => r.argv[0] === "download").length, 2);
  assert.equal(planReads.length, 1);
  // Signing in again reads the plan again: the new sign-in may be another account.
  await byName.get("meshy_sign_in").execute({}, exec());
  failure = { code: "network", message: "The download failed on the network." };
  const other = await meshy.execute({ args: ["download", TASK, "-o", "out"] }, exec());
  assert.deepEqual(other.envelope.error, failure);
  assert.equal(planReads.length, 2);

  // Newer CLI classifies OAuth 403 scope_not_granted with recovery.action "login": still asks to sign in again.
  failure = { code: "auth", http_status: 403, message: "POST /v2/tasks/.../download returned 403: Missing scope", details: { code: "scope_not_granted", required_scopes: ["asset:file:download"] }, recovery: { action: "login" } };
  const oauthScope = await meshy.execute({ args: ["download", TASK, "-o", "out"] }, exec());
  assert.equal(oauthScope.ok, false);
  assert.match(oauthScope.envelope.error.message, signInAgain);

  // Non-relogin 403 auth errors (IP allowlist, team denial, restricted API key) keep the CLI's own error and hint.
  for (const err of [
    { code: "auth", http_status: 403, message: "IP not authorized", hint: "Add this IP to the allowlist.", details: { code: "ip_not_authorized" } },
    { code: "auth", http_status: 403, message: "Team access denied", hint: "Check the team.", details: { code: "team_access_denied" } },
    { code: "auth", http_status: 403, message: "API key lacks asset:file:download", hint: "Edit access on API Keys page.", details: { code: "scope_not_granted" } },
  ]) {
    failure = err;
    const kept = await meshy.execute({ args: ["download", TASK, "-o", "out"] }, exec());
    assert.equal(kept.ok, false);
    assert.deepEqual(kept.envelope.error, err);
  }
});

test("tools: JSON progress lines on stderr during a waiting background job append to job output without breaking the stdout envelope", async () => {
  const appended = [];
  let finished;
  const jobs = {
    async start(spec) {
      const hooks = spec.run({
        id: "job-stderr-1",
        append: (chunk) => appended.push(chunk),
        updateProgress: () => {},
      });
      finished = hooks.done;
      return "job-stderr-1";
    },
  };
  const { meshy, exec } = harness({
    jobs,
    outcome: async (_argv, opts) => {
      opts.onStderrLine?.('{"event":"accepted","task_id":"0190aaaa-bbbb-cccc-dddd-eeeeeeeeeeee"}');
      opts.onStderrLine?.('{"event":"status","task_id":"0190aaaa-bbbb-cccc-dddd-eeeeeeeeeeee","status":"PENDING"}');
      opts.onStderrLine?.('{"event":"status","task_id":"0190aaaa-bbbb-cccc-dddd-eeeeeeeeeeee","status":"SUCCEEDED"}');
      return {
        ok: true,
        command: "tasks.wait",
        result: { task_id: TASK, task: taskView("SUCCEEDED", 100) },
      };
    },
  });
  const started = await meshy.execute({ args: ["tasks", "wait", TASK] }, exec());
  assert.equal(started.status, "started");
  assert.equal(started.jobId, "job-stderr-1");
  const done = await finished;
  assert.equal(done.status, "completed");
  const env = JSON.parse(done.result);
  assert.equal(env.ok, true);
  assert.equal(env.result.task.status, "SUCCEEDED");
  assert.deepEqual(appended, [
    '{"event":"accepted","task_id":"0190aaaa-bbbb-cccc-dddd-eeeeeeeeeeee"}\n',
    '{"event":"status","task_id":"0190aaaa-bbbb-cccc-dddd-eeeeeeeeeeee","status":"PENDING"}\n',
    '{"event":"status","task_id":"0190aaaa-bbbb-cccc-dddd-eeeeeeeeeeee","status":"SUCCEEDED"}\n',
  ]);
});

test("tools: a plan userinfo cannot say (a refused credential, a 404, no claim) is kept as unknown; a failed read (429, 5xx, the network) or a profile with no credential is read again", async () => {
  const withheld = () => ({ ok: true, result: { task: withheldTask() } });
  const unknownText = /^This model needs to be previewed and downloaded on the Meshy website\./;
  for (const [label, plan, reads] of [
    // An API key, before Meshy takes one at userinfo; a credential it forbids; no endpoint; no claim yet.
    ["401", 401, 1],
    ["403", 403, 1],
    ["404", null, 1],
    ["no plan", { sub: "user-1" }, 1],
    // Too many requests, Meshy failing, or the network: asked again each time.
    ["429", 429, 2],
    ["500", 500, 2],
    ["503", 503, 2],
    ["network", "network", 2],
  ]) {
    const { meshy, runs, exec, planReads } = harness({ plan, outcome: withheld });
    for (let i = 0; i < 2; i++) {
      const err = await rejection(meshy.execute({ args: ["download", TASK, "--profile", "other", "-o", "out"] }, exec()));
      assert.match(err?.message, unknownText, label);
      assert.doesNotMatch(err.message, /free|starter|plan|upgrade/i, label);
    }
    assert.equal(planReads.length, reads, label);
    assert.ok(planReads.every(([url, token]) => url === "https://api.meshy.cn/openapi/oauth/userinfo" && token === "msy_other"), label);
    assert.equal(runs.filter((r) => r.argv[0] === "download").length, 0, label);
  }
  // A profile the credentials file has no sign-in for, or whose token `auth status` shows expired:
  // unknown, nothing asked of userinfo, and its credential read again next time.
  for (const stored of [{ ...STORED, other: undefined }, { ...STORED, other: { ...STORED.other, kind: "oauth", expires_at: Date.now() - 1000 } }]) {
    const { meshy, exec, planReads } = harness({ plan: PLANS.pro, outcome: withheld, stored });
    for (let i = 0; i < 2; i++) {
      const err = await rejection(meshy.execute({ args: ["download", TASK, "--profile", "other", "-o", "out"] }, exec()));
      assert.match(err?.message, unknownText);
    }
    assert.deepEqual(planReads, []);
  }
});

test("tools: a download's or delete's partial answer never turns a finished model's row into nothing", async () => {
  const T = "0193aaaa-bbbb-7ccc-8ddd-eeeeffff0002";
  const R = "0193aaaa-bbbb-7ccc-8ddd-eeeeffff0003";
  const thumb = join(ws, "meshy_output", "thumb", "preview.png");
  mkdirSync(join(ws, "meshy_output", "thumb"), { recursive: true });
  writeFileSync(thumb, Buffer.from([137, 80, 78, 71]));
  const { meshy, emitted, exec } = harness({
    outcome: (argv) => argv[0] === "tasks" && argv[1] === "get"
      ? { ok: true, result: { task: { id: T, type: "image-to-3d", status: "SUCCEEDED", progress: 100, input: {}, output: { model_urls: { glb: "https://assets.meshy.ai/m.glb" } } } } }
      : argv[0] === "download" && argv[1] === R
        // A download of a task still running: its status, no progress, no files.
        ? { ok: true, result: { task_id: R, type: "image-to-3d", status: "IN_PROGRESS", downloads: { state: "pending", files: [] } } }
        : argv[0] === "download" && argv.includes("--list")
          ? { ok: true, result: { task_id: T, type: "image-to-3d", status: "SUCCEEDED", downloads: { state: "listed", files: [{ key: "model_urls.glb", status: "available" }] } } }
          : argv[0] === "download"
            ? { ok: true, result: { task_id: T, type: "image-to-3d", status: "SUCCEEDED", downloads: { state: "completed", files: [{ key: "thumbnail_url", path: thumb, status: "written" }] } } }
            : { ok: true, result: { task_id: T } },
  });
  for (const args of [["tasks", "get", T], ["download", T, "--list"], ["download", R], ["download", T, "--asset", "thumbnail_url"], ["tasks", "delete", T]]) await meshy.execute({ args }, exec());
  // The Studio keeps a row's kind and progress when an event has none: only the snapshot says
  // what the task made; a running task's download and the delete send nothing.
  assert.deepEqual(emitted.filter((e) => e.type === "task").map((e) => [e.taskId, e.kind, e.status, e.progress]), [
    [T, "model", "SUCCEEDED", 100],
    [T, null, "SUCCEEDED", 100],
    [T, null, "SUCCEEDED", 100],
  ]);
  // The saved thumbnail is recorded and opens, and the task stays a model in the index.
  const index = await readAssetIndex(ws);
  assert.equal(index[T].kind, "model");
  assert.ok(index[T].files.some((f) => f.endsWith("preview.png")));
  assert.ok(emitted.some((e) => e.type === "open" && e.kind === "image"));
  // A task this workspace never read takes its kind from the file it saved.
  const U = "0193aaaa-bbbb-7ccc-8ddd-eeeeffff0004";
  const glb = join(ws, "meshy_output", "thumb", "model.glb");
  writeFileSync(glb, "glTF");
  const fresh = harness({ outcome: () => ({ ok: true, result: { task_id: U, type: "image-to-3d", status: "SUCCEEDED", downloads: { state: "completed", files: [{ key: "model_urls.glb", path: glb, status: "written" }] } } }) });
  await fresh.meshy.execute({ args: ["download", U] }, fresh.exec());
  assert.equal((await readAssetIndex(ws))[U].kind, "model");
});

// ---------------------------------------------------------------------------
// Sign-in and preview
// ---------------------------------------------------------------------------

test("tools: meshy_sign_in returns the link and code, with its card in presentationMeta", async () => {
  const { byName } = harness();
  const tool = byName.get("meshy_sign_in");
  const value = await tool.execute({ region: "cn" });
  assert.match(tool.output.render({ region: "cn" }, value)[0].text, /meshy\.cn\/device.*ABCD-1234/);
  assert.deepEqual(card(tool, { region: "cn" }, value), { tool: "meshy_sign_in", status: "waiting_for_approval", verificationUrl: "https://www.meshy.cn/device", userCode: "ABCD-1234", expiresIn: 600, region: "cn" });
  await assert.rejects(() => tool.execute({ region: "mars" }), /region/);
});

test("tools: meshy_preview_model opens a workspace file, or a task by its type and id, in the Studio", async () => {
  const { byName, emitted, exec } = harness();
  const tool = byName.get("meshy_preview_model");
  const file = await tool.execute({ file: "mesh.glb" }, exec());
  assert.deepEqual(file, { status: "ok", kind: "model", file: "mesh.glb", resource: null, taskId: null });
  // A 3MF print file opens in the Studio as a model too.
  writeFileSync(join(ws, "print.3mf"), "PK");
  assert.equal((await tool.execute({ file: "print.3mf" }, exec())).kind, "model");
  const task = await tool.execute({ resource: "image-to-3d", task_id: TASK }, exec());
  assert.equal(task.kind, "model");
  assert.deepEqual(emitted.filter((e) => e.type === "open").map((e) => e.target), [{ file: "mesh.glb" }, { file: "print.3mf" }, { resource: "image-to-3d", taskId: TASK }]);
  await assert.rejects(() => tool.execute({ resource: "../x", task_id: TASK }, exec()), /not a Meshy task/);
  await assert.rejects(() => tool.execute({ resource: "image-to-3d", task_id: "--help" }, exec()), /not a Meshy task/);
  await assert.rejects(() => tool.execute({ file: "../outside.glb" }, exec()));
  await assert.rejects(() => tool.execute({}, exec()), /provide either/);
});

test("tools: three tools, and every schema conforms to DSH's JSON Schema subset", () => {
  const { byName } = harness();
  const tools = [...byName.values()];
  assert.deepEqual(tools.map((t) => t.name), ["meshy", "meshy_sign_in", "meshy_preview_model"]);
  const VALID_TYPES = new Set(["object", "array", "string", "number", "integer", "boolean", "null"]);
  const ALLOWED_KEYS = new Set(["type", "oneOf", "properties", "required", "additionalProperties", "items", "enum", "const", "description", "title", "default", "examples"]);
  function validateSchema(node, path) {
    assert.ok(node && typeof node === "object" && !Array.isArray(node), `${path} must be an object`);
    for (const key of Object.keys(node)) assert.ok(ALLOWED_KEYS.has(key), `${path}.${key} is not a supported DSH schema keyword`);
    if ("oneOf" in node) {
      node.oneOf.forEach((branch, i) => validateSchema(branch, `${path}.oneOf[${i}]`));
      return;
    }
    assert.ok(VALID_TYPES.has(node.type), `${path}.type "${node.type}" invalid`);
    if (node.type === "object" && node.properties) {
      for (const [k, v] of Object.entries(node.properties)) validateSchema(v, `${path}.properties.${k}`);
      for (const k of node.required ?? []) assert.ok(k in node.properties, `${path}.required "${k}" missing`);
    }
    if (node.type === "array" && node.items) validateSchema(node.items, `${path}.items`);
  }
  for (const tool of tools) {
    validateSchema(tool.parameters, `${tool.name}.parameters`);
    validateSchema(tool.output.schema, `${tool.name}.output.schema`);
    assert.equal(typeof tool.output.presentationMeta, "function");
  }
  // The paid tool stays exclusive: dsh never runs two of them at once on its own.
  assert.equal(byName.get("meshy").isConcurrencySafe, undefined);
});
