// Unit tests for lib/service.js (the public `meshy` Cordis service) and lib/compose.js (the
// adaptive `meshy:compose` system prompt section).
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
    if (argv[0] === "auth") return { ok: false, result: { authenticated: false } };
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
  // A model sent without file links downloads by plan: where the tool does not download it, the
  // agent opens it for the user to preview on Meshy and takes no other route to its files.
  assert.match(base, /A model Meshy sent without downloadable file links downloads as usual on Pro and higher plans\. When the `meshy` tool says it does not download one, open the task with `meshy_preview_model` and tell the user what the tool says: preview it on the Meshy website, or upgrade where it offers that\. Do not download, export or convert it any other way, including through the shell\./);
  // Parameters come from the schema: a native call's `--help` is plain text the tool drops.
  assert.match(base, /\["schema", "image-to-3d", "create"\]/);
  assert.ok(!/\["image-to-3d", "create", "--help"\]/.test(base));
  // That holds for every command, the ones without a schema too, whose usage is in the skills.
  assert.match(base, /`--help` prints plain text this tool does not return, on every command: where the skills say `meshy COMMAND --help` \(such as `meshy creative-lab --help`\), look the command up in its schema or in the skills instead/);
  assert.match(base, /Creative Lab's in meshy-3d-printing's `references\/creative-lab\.md`/);
  // The skills' DeepSeek Harness case hangs on a variable only a shell shows: the prompt names the
  // host and the first read, so a session without a shell starts there too.
  assert.match(base, /This is DeepSeek Harness with the Meshy plugin, so the Meshy skills' DeepSeek Harness case applies/);
  assert.match(base, /Before the first Meshy command, read the meshy-cli skill through this tool with `\["skills", "read", "meshy-cli"\]`, and follow the skills' `references\/hosts\/deepseek-harness\.md` in place of their shell and install steps/);
  // Every skill file the prompt names is one the bundled skills carry.
  const named = [...base.matchAll(/`(references\/[\w/.-]+\.md)`/g)].map((m) => m[1]);
  assert.deepEqual(named, ["references/hosts/deepseek-harness.md", "references/creative-lab.md"]);
  for (const [file, skills] of [[named[0], ["meshy-3d-generation", "meshy-3d-printing"]], [named[1], ["meshy-3d-printing"]]]) {
    for (const skill of skills) assert.ok(existsSync(new URL(`../skills/${skill}/${file}`, import.meta.url)), `${skill}/${file}`);
  }
  // The low-poly model is the model Meshy picks, over the skills' and the CLI's Meshy T2.5, but for
  // a character to rig; a face-count budget takes the triangles Meshy T3 Preview makes on request,
  // and the estimate is T3 Preview's.
  const lowPoly = base.split("\n").find((line) => line.startsWith("- Low-poly model"));
  assert.ok(lowPoly, "the prompt has the low-poly rule");
  assert.match(lowPoly, /takes precedence over the skills and over the CLI's descriptions of `ai_model`, `target_polycount`, `topology` and `model_type`, which still describe Meshy T2\.5 here/);
  assert.match(lowPoly, /for a game asset, many props for a game scene, a low-poly or game-ready model, or a face-count budget, image-to-3d and text-to-3d take `--ai-model meshy-smart-topology-latest`, the smart topology model Meshy picks \(Meshy T3 Preview today\)/);
  assert.match(lowPoly, /A game character to rig and animate stays on `meshy-t2\.5`, as the skills say \(rigging takes no finger bones on the quads Meshy T3 Preview makes by default\)/);
  assert.match(lowPoly, /Otherwise name `meshy-t2\.5` or `meshy-t2` only when the user asks for that model/);
  // Triangles for a budget, which the skills count in triangles. Meshy N1 textures Meshy T3
  // Preview's own quads, so the rule asks for none with it.
  assert.match(lowPoly, /Meshy T3 Preview makes quads by default; add `--topology triangle` for a face-count budget, which the skills measure in triangles\./);
  assert.match(lowPoly, /100 to 30,000 triangles \(default 15,000\), or 100 to 15,000 quads \(default 7,500\)/);
  // The skills' remesh for another face count or an LOD is refused on such a task's ID, not on its file.
  assert.match(lowPoly, /Remesh refuses a Meshy T3 Preview task by its ID: for another face count or an LOD of one, save a GLB of it and remesh that file with `--model-url`/);
  assert.match(lowPoly, /Estimate a create on `meshy-smart-topology-latest` from the published price list's `meshy-t3-preview` column, not the `meshy-t2\.5` one/);
  // Nowhere does the prompt hand the agent a Meshy T2.5 or T2 create.
  assert.ok(!/--ai-model meshy-t2/.test(base));
  // Rigging, which the skills write for humanoids only: a four-legged animal takes the quadruped
  // rig, without a skeleton template or fingers; a humanoid takes finger bones unless its mesh is quads.
  const rigging = base.split("\n").find((line) => line.startsWith("- Rigging"));
  assert.ok(rigging, "the prompt has the rigging rule");
  assert.match(rigging, /takes precedence over the skills' rigging and animation reference, which is written for humanoids only/);
  assert.match(rigging, /For a four-legged animal, such as a dog, a horse or a cat, pass `--animation-type quadruped`, and neither `--skeleton-template` nor `--include-fingers`, which a four-legged rig refuses/);
  assert.match(rigging, /its rig usually carries walking and running clips too \(confirm with `download --list`\)/);
  assert.match(rigging, /the animation library's entries whose `rig_type` is `quadruped`/);
  assert.match(rigging, /generated motion does not apply to it/);
  assert.match(rigging, /For a humanoid, pass `--include-fingers` so the rig has finger bones, unless the user asks for none or the model is a quad mesh \(Meshy T3 Preview's default, or a model made or remeshed with `--topology quad`\), where rigging refuses it; if Meshy refuses it for another model, rig that model again without it\./);
  // The Studio's request says "with finger bones": a rig without them is explained, whatever the reason.
  assert.match(rigging, /Whenever a humanoid rig goes without the finger bones the user did not decline \(a quad mesh, or a refusal\), tell the user it has none and why/);
  assert.match(rigging, /run `rigging check create` on the task, whose `animation_type` says which/);
  // A motion made from a video or a description is a clip alone: it is put on a humanoid rig with
  // `--motion-task-id` before the Studio can play it. Prices stay on the published list.
  const motion = base.split("\n").find((line) => line.startsWith("- A new motion for a rigged humanoid"));
  assert.ok(motion, "the prompt has the motion rule");
  assert.match(motion, /`video-to-motion create --video-url` with the video's workspace path \(MP4, MOV or AVI, 2 to 60 seconds, up to 200 MB; one person in full view reads best; it is charged by the second of video, and a video Meshy refuses costs nothing\)/);
  assert.match(motion, /the bundled clips and the library come first, as the skills say, and `text-to-motion create` makes one they lack or one the user asks to generate/);
  assert.match(motion, /`--duration` \(2 to 10 seconds\) and `--mode prime` for the best quality or `--mode swift`, which is faster and costs less/);
  assert.match(motion, /where Meshy says prime is not available, use swift/);
  // The Studio and My assets list a clip: a video's GLB plays as it is, a text clip only on a character.
  assert.match(motion, /Either makes a motion clip alone, which the Studio and My assets list: a video to motion clip is a GLB of the motion on a stand-in character and plays there as it is; a text to motion clip \(FBX or BVH\) is a skeleton alone and shows only once it is on a character/);
  // An unknown skeleton is read before a motion is paid for: a four-legged rig takes none.
  assert.match(motion, /Before paying for a motion meant for a character whose skeleton you do not know, read its rig task with `\["tasks", "get", RIG_ID\]`: `input\.animation_type` is `quadruped` for a four-legged rig, which takes no generated motion/);
  assert.match(motion, /if `input` itself is null, as on an older task, ask the user which it is/);
  assert.match(motion, /To put it on the user's character, wait for it, then run `animations create --rig-task-id RIG_ID --motion-task-id MOTION_ID` \(a humanoid rig only, within 3 days of the motion\) and save that animation, which the Studio plays/);
  assert.ok(!/does not show/.test(motion), "the prompt no longer says the Studio hides a motion clip");
  assert.match(motion, /Estimate both from the published price list/);
  assert.match(motion, /A free plan may be refused both while rigging and library actions still run; then offer a library action/);
  // Videos picked in the Studio land where picked images do.
  assert.match(base, /Images and videos the user picks from a Meshy entry or the Studio are saved under `meshy_input\/`/);
  // Apart from those rules, no CLI flag, model or price lives in the prompt: the skills teach those.
  const rest = base.split("\n").filter((line) => line !== lowPoly && line !== rigging && line !== motion).join("\n");
  assert.ok(!/--animation-type|--include-fingers|--motion-task-id|--video-url/.test(rest));
  assert.ok(!/--image-url|--ai-model|--texture-model|meshy-(?:[67]|n1|t[23])|credits\b.*\d/.test(rest));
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
