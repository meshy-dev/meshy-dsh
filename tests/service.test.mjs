// Unit tests for lib/service.js (the public `meshy` Cordis service) and lib/compose.js (the
// adaptive `meshy:compose` system prompt section).
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createCatalog } from "../lib/catalog.js";
import { buildComposeText, registerCompose } from "../lib/compose.js";
import { createEventBus } from "../lib/events.js";
import { createMeshyService } from "../lib/service.js";
import { createLibraryReader, createTaskStates, readAssetIndex } from "../lib/tasks.js";
import { createTools } from "../lib/tools.js";
import { withSchema } from "./fixtures/schema.mjs";

const dir = mkdtempSync(join(tmpdir(), "meshy-dsh-service-"));
const ws = join(dir, "workspace");
mkdirSync(ws, { recursive: true });
writeFileSync(join(ws, "hero.glb"), Buffer.from("glTF-hero"));
test.after(() => rmSync(dir, { recursive: true, force: true }));

function setup({ approvalOutcome = "allowed-once" } = {}) {
  const events = createEventBus();
  const emitted = [];
  events.subscribe((e) => emitted.push(e));
  const approvals = [];
  const runs = [];
  const cli = withSchema(async (argv, opts) => {
    if (argv[0] === "balance" && argv[1] === "get") return { ok: true, result: { balance: 99 } };
    runs.push({ argv, opts });
    if (argv[0] === "tasks" && argv[1] === "get") return { ok: true, result: { task: { id: argv[2], type: "text-to-3d", status: "SUCCEEDED", progress: 100, input: {}, output: null } } };
    const T = "0190made12345678";
    return { ok: true, command: argv[0], result: { task_id: T, task: { id: T, type: "text-to-3d", status: "SUCCEEDED", progress: 100, consumed_credits: 30, input: { prompt: "a red fox" }, output: null }, submission: { state: "accepted", task_id: T } } };
  });
  const catalog = createCatalog({ cli });
  const ctx = { approval: { request: async (req) => { approvals.push(req); return approvalOutcome; } }, jobs: { start: () => { throw new Error("the service never starts a job"); } } };
  const { meshyTool } = createTools({ ctx, cli, catalog, signIn: async () => ({}), events });
  const service = createMeshyService({
    getStatus: async () => ({ authenticated: true, region: "global", balance: 99 }),
    sessionTasks: async (id) => ({ workspace: ws, tasks: [{ id: "op-1", sessionId: id }], models: [] }),
    library: createLibraryReader({ cli }),
    taskStates: createTaskStates({ cli, catalog }),
    events,
    meshyTool,
  });
  return { service, approvals, runs, emitted };
}

test("service: exposes status, tasks, models, ui, run and subscribe; no price table and no typed generators", async () => {
  const { service, emitted } = setup();
  assert.equal(service.version, 1);
  assert.equal(service.pricing, undefined);
  assert.equal(service.generate, undefined);
  assert.deepEqual(await service.status(), { authenticated: true, region: "global", balance: 99 });
  assert.equal((await service.tasks.session("s-1")).tasks[0].sessionId, "s-1");
  assert.equal((await service.tasks.get("text-to-3d", "0190abcdef1234")).view.status, "SUCCEEDED");
  assert.equal(await service.tasks.get("../x", "0190abcdef1234"), undefined);
  assert.equal(await service.tasks.get("text-to-3d", "--help"), undefined);
  assert.deepEqual((await service.models.list(ws)).map((m) => m.file), ["hero.glb"]);

  const announced = await service.models.announce(ws, "hero.glb", { sessionId: "s-1", taskId: "0190hero12345678", resource: "text-to-3d" });
  assert.deepEqual(announced, { file: "hero.glb" });
  assert.equal((await readAssetIndex(ws))["0190hero12345678"].file, "hero.glb");
  await assert.rejects(() => service.models.announce(ws, "../x.glb"));

  service.ui.openModel("s-1", { file: "hero.glb" });
  service.ui.openTasks("s-1");
  const got = [];
  const off = service.subscribe((e) => got.push(e.type));
  service.ui.openTasks("s-1");
  off();
  service.ui.openTasks("s-1");
  assert.deepEqual(got, ["open"]);
  assert.equal(emitted.filter((e) => e.type === "open").length, 4);
});

test("service: run takes CLI arguments, asks the user before a paid command, and waits for the result", async () => {
  const { service, approvals, runs } = setup();
  const agent = { session: { header: { id: "s-1", cwd: ws } } };
  const free = await service.run({ agent, args: ["tasks", "get", "0190abcdef1234"] });
  assert.equal(free.status, "ok");
  assert.equal(approvals.length, 0);

  const made = await service.run({ agent, requester: "Canvas plugin", args: ["make", "a red fox"], estimatedCredits: 30, estimateSource: "make --dry-run", title: "fox" });
  assert.equal(made.status, "ok");
  assert.equal(made.credits, 30);
  assert.equal(made.title, "fox");
  assert.equal(approvals.length, 1);
  assert.equal(approvals[0].displayReason.en, "Run meshy make 'a red fox' (requested by Canvas plugin). Estimated ~30 credits (make --dry-run). Balance: 99 credits.");
  assert.deepEqual(runs.at(-1).argv, ["make", "a red fox"]);

  const declined = setup({ approvalOutcome: "rejected" });
  await assert.rejects(() => declined.service.run({ agent, args: ["make", "a red fox"] }), /declined/);
  assert.equal(declined.runs.length, 0);
});

test("compose: guides the meshy tool and the skills' cost rule, adapts only to installed tools, never mentions installing plugins", () => {
  const baseCtx = { tools: { definitions: () => [{ name: "meshy" }] } };
  const base = buildComposeText(baseCtx);
  assert.match(base, /native `meshy` tool/);
  assert.match(base, /`make --dry-run` or the published price list, never a guess/);
  assert.match(base, /background jobs/);
  assert.match(base, /do not poll/);
  assert.match(base, /returns as soon as the task is accepted/);
  // Tasks are followed with `tasks stream`, which reports progress; `-o` goes to the download.
  assert.match(base, /Follow it with `\["tasks", "stream", ID\]`, which shows its progress on its card/);
  assert.match(base, /follow it again with `\["tasks", "stream", ID\]` \(or the wait of its Creative Lab stage\); if a stream drops or goes idle, pick the task up with `\["tasks", "wait", ID\]`/);
  // The account goes with every follow-up and download; `-o` goes to the download.
  assert.match(base, /Every follow-up and `download` of the task takes the first command's `--profile` if it had one, and its `-o` goes to the `download`; never run the `make` or `create` again/);
  // The schema is for API commands; the others take their usage from the skills.
  assert.match(base, /every API parameter of a command, with its default, is in its schema/);
  assert.match(base, /Options the CLI adds itself, and `make`, `download` and Creative Lab commands, which have no schema, are in the skills/);
  // With a browser sign-in: no key file, no stored key, no shell run.
  assert.match(base, /never pass a key file or site, never store a key with `auth login` or suggest storing one, and never run Creative Lab in the shell/);
  // A key profile the user already stored may be named; the agent never stores one.
  assert.match(base, /With a browser sign-in, run it only when the user names an API-key profile they already stored: then use this tool with `--profile` and that name \(its creates still ask for approval\); otherwise tell the user Creative Lab is not available here/);
  assert.ok(!/--with-key/.test(base));
  assert.match(base, /meshy_input\//);
  assert.match(base, /meshy_sign_in/);
  // Parameters come from the schema: a native call's `--help` is plain text the tool drops.
  assert.match(base, /\["schema", "image-to-3d", "create"\]/);
  assert.ok(!/\["image-to-3d", "create", "--help"\]/.test(base));
  // No CLI flag, model or price lives in the prompt: the skills teach those.
  assert.ok(!/--image-url|meshy-7|meshy-6|credits\b.*\d/.test(base));
  assert.ok(!/canvas_write/.test(base));
  assert.ok(!/interactive UI rendering/.test(base));
  assert.ok(!/plugin_manager|install .*plugin/i.test(base));

  const enhanced = buildComposeText({ tools: { definitions: () => [{ name: "meshy" }, { name: "canvas_write" }, { name: "genui_render" }] } });
  assert.match(enhanced, /canvas_write/);
  assert.match(enhanced, /interactive UI rendering/);

  // A tool set without any Meshy tool gets no section.
  assert.equal(buildComposeText({ tools: { definitions: () => [{ name: "read_file" }] } }, { toolSet: {} }), "");
  assert.notEqual(buildComposeText({ tools: { definitions: () => [{ name: "meshy_sign_in" }] } }, { toolSet: {} }), "");

  let registered = null;
  registerCompose({ systemPrompt: { section: (s) => { registered = s; } }, tools: baseCtx.tools });
  assert.equal(registered.name, "meshy:compose");
  assert.equal(registered.interpolate, false);
  assert.match(registered.text({}), /Meshy 3D Creation/);
});
