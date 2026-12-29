// The host half, run against a fake Meshy CLI 1.x (MESHY_DSH_CLI): fixed arguments, validated input,
// session env and its renewal, the device-code sign-in, the three tools, all 13 /api/meshy.* routes
// (including SSE filtering, env.hdr and the composer's image input), Cordis service registration,
// and adaptive compose prompt. No network, no real CLI.
import test from "node:test";
import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SCHEMA } from "./fixtures/schema.mjs";

const dir = mkdtempSync(join(tmpdir(), "meshy-dsh-host-"));
const log = join(dir, "calls.log");
const store = join(dir, "store");
const ws = join(dir, "workspace");
// While this file exists the fake `auth login` keeps waiting for the approval.
const hold = join(dir, "login-hold");
mkdirSync(store);
mkdirSync(join(ws, ".meshy", "operations"), { recursive: true });
mkdirSync(join(ws, ".meshy", "sessions", "s1", "operations"), { recursive: true });
mkdirSync(join(ws, "meshy_output"), { recursive: true });
writeFileSync(join(ws, "meshy_output", "chest.glb"), Buffer.from("glTF-fake-binary"));

const fake = join(dir, "meshy.js");
writeFileSync(fake, `
const fs = require("node:fs");
const argv = process.argv.slice(2);
const args = argv.join(" ");
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args, apiKey: process.env.MESHY_API_KEY ?? null, host: process.env.DSH_MESHY_CREDENTIAL ?? null, stateDir: process.env.DSH_MESHY_STATE_DIR ?? null }) + "\\n");
const out = (o) => process.stdout.write(JSON.stringify({ schema_version: "meshy.cli/v2", ...o }));
const apiKey = fs.existsSync(${JSON.stringify(join(dir, "api-key-login"))});
// Which sign-in this call reads with: one a host handed over (DSH_MESHY_CREDENTIAL, on its site),
// as the CLI takes it before the credentials file; else the one the file holds: account A (the
// default), "out", "unreadable" (A, but auth status fails), or one of these others.
const handed = { "eyJhbGci.host-session.sig": "a", "eyJhbGci.renewed.sig": "a", "eyJhbGci.account-b.sig": "b", msy_key_one: "key-1", msy_key_two: "key-2" }[process.env.DSH_MESHY_CREDENTIAL];
const who = handed === "a" && process.env.DSH_MESHY_REGION === "global" ? "a-global"
  : handed ?? (fs.existsSync(${JSON.stringify(join(dir, "account"))}) ? fs.readFileSync(${JSON.stringify(join(dir, "account"))}, "utf8") : "a");
const other = {
  b: { kind: "oauth", token: "eyJhbGci.account-b.sig", subject: "user-b", site: "cn" },
  "a-global": { kind: "oauth", token: "eyJhbGci.host-session.sig", subject: "user-9", site: "ai" },
  "key-1": { kind: "api_key", token: "msy_key_one", subject: null, site: "cn" },
  "key-2": { kind: "api_key", token: "msy_key_two", subject: null, site: "cn" },
}[who];
// Each other sign-in lists one task of its own and cannot read A's.
const own = "0190" + who.replace("-", "") + "00001";
const task = (id, status, extra) => ({ id, type: "text-to-3d-preview", status, progress: status === "SUCCEEDED" ? 100 : 40, created_at: 1795660001000, finished_at: status === "SUCCEEDED" ? 1795660045000 : null, expires_at: null, consumed_credits: status === "SUCCEEDED" ? 20 : null, task_error: null, input: { prompt: "Treasure chest" }, output: null, ...extra });
for (const [flag, test, marker] of [["slow-version", args === "--version", "version-replied"], ["slow-balance", args.startsWith("balance get"), "balance-replied"]]) {
  if (test && fs.existsSync(${JSON.stringify(dir)} + "/" + flag)) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 800);
    fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args: marker }) + "\\n");
  }
}
if (args.startsWith("auth status --format") && fs.existsSync(${JSON.stringify(join(dir, "slow-auth-status"))})) {
  // The status page's read, slow; logged only if the process lives to send it.
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 800);
  fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args: "auth-status-replied" }) + "\\n");
}
if (args.startsWith("auth status --show-token") && fs.existsSync(${JSON.stringify(join(dir, "slow-status"))})) {
  // A slow reply; it is logged only if the process lives to send it.
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 800);
  fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args: "status-replied" }) + "\\n");
}
// The stored login as it is when the call starts: a read of the session that is held answers with
// this, even if a renewal stores another token meanwhile.
const stored = { token: fs.existsSync(${JSON.stringify(join(dir, "renewed"))}) ? "eyJhbGci.renewed.sig" : "eyJhbGci.host-session.sig", expiresAt: fs.existsSync(${JSON.stringify(join(dir, "expires-at"))}) ? Number(fs.readFileSync(${JSON.stringify(join(dir, "expires-at"))}, "utf8")) : Date.now() + 3600000 };
// A read of the sign-in, a task, the library or the balance (a renewal), once it has taken who is
// signed in, waits while its hold exists (a task hold naming a task holds that task only).
const heldBy = args.startsWith("auth status --show-token") ? ${JSON.stringify(join(dir, "status-hold"))}
  : argv[0] === "balance" ? ${JSON.stringify(join(dir, "balance-hold"))}
  : argv[0] === "tasks" ? { get: ${JSON.stringify(join(dir, "task-hold"))}, list: ${JSON.stringify(join(dir, "list-hold"))} }[argv[1]] : null;
const holding = () => { try { return [argv[2], ""].includes(fs.readFileSync(heldBy, "utf8")); } catch { return false; } };
if (heldBy && holding()) fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args: "held as " + who }) + "\\n");
while (heldBy && holding()) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
if (args === "--version") process.stdout.write("1.0.1\\n");
else if (args === "schema --format json --no-update-check") process.stdout.write(${JSON.stringify(JSON.stringify(SCHEMA))});
// As CLI 1.1.1 does, a stored profile is refused while a host hands over a credential.
else if (process.env.DSH_MESHY_CREDENTIAL && argv.some((a) => a === "--profile" || a.startsWith("--profile="))) {
  out({ ok: false, command: argv.slice(0, 2).join("."), result: null, error: { code: "usage", message: "--profile cannot be used: DSH_MESHY_CREDENTIAL is set" } });
  process.exitCode = 2;
}
// The API refuses the token named in token-refused (as it may an old one a renewal replaced).
else if (argv[0] === "tasks" && fs.existsSync(${JSON.stringify(join(dir, "token-refused"))}) && fs.readFileSync(${JSON.stringify(join(dir, "token-refused"))}, "utf8") === process.env.DSH_MESHY_CREDENTIAL) {
  out({ ok: false, command: argv.slice(0, 2).join("."), result: null, error: { code: "auth", message: "The API refused the credential.", http_status: 401 } });
  process.exitCode = 3;
}
else if (who === "out" && (args.startsWith("auth status") || argv[0] === "tasks")) {
  out({ ok: false, command: argv.slice(0, 2).join("."), result: args.startsWith("auth status") ? { authenticated: false, credentials_file: ${JSON.stringify(join(store, "credentials.v2.json"))}, profiles: [], active_profile: null } : null, error: { code: "auth", message: "No credentials found." } });
  process.exitCode = 3;
}
else if (who === "unreadable" && args.startsWith("auth status")) {
  // The store cannot be read for a moment; the CLI still runs other commands with A's sign-in.
  out({ ok: false, command: "auth.status", result: null, error: { code: "internal", message: "the credentials store could not be read" } });
  process.exitCode = 1;
}
else if (other && args.startsWith("auth status --show-token")) out({ ok: true, command: "auth.status", result: { authenticated: true, source: "file", kind: other.kind, profile: "default", credential: "…", token: other.token, subject: other.subject, expires_at: other.kind === "oauth" ? Date.now() + 3600000 : null, base_url: "https://api.meshy." + other.site + "/openapi/v2", credentials_file: ${JSON.stringify(join(store, "credentials.v2.json"))}, profiles: ["default"], active_profile: "default" } });
else if (other && argv[0] === "tasks" && argv[1] === "get" && argv[2] !== own) {
  out({ ok: false, command: "tasks.get", result: null, error: { code: "not_found", message: "GET /v2/tasks/" + argv[2] + " returned 404: Task not found", http_status: 404 } });
  process.exitCode = 5;
}
else if (other && args.startsWith("tasks list --page-size 100")) {
  out({ ok: true, command: "tasks.list", result: { data: [task(own, "SUCCEEDED", { created_at: Date.now() - 2000, finished_at: Date.now() - 1000, output: { model_urls: { glb: "https://assets.meshy.ai/" + who + ".glb" } } })], has_more: false } });
}
else if (args.startsWith("auth status --show-token")) out({ ok: true, command: "auth.status", result: { authenticated: true, source: "file", kind: "oauth", profile: "default", credential: "eyJhbGci….sig", token: stored.token, subject: "user-9", expires_at: stored.expiresAt, base_url: "https://api.meshy.cn/openapi/v2", credentials_file: ${JSON.stringify(join(store, "credentials.v2.json"))}, profiles: ["default"], active_profile: "default" } });
else if (args.startsWith("auth status")) out({ ok: true, command: "auth.status", result: apiKey
  ? { authenticated: true, source: "file", kind: "api_key", profile: "default", credential: "msy_Abcd…wxyz", account: null, expires_at: null, base_url: "https://api.meshy.ai/openapi/v2", profiles: ["default"] }
  : { authenticated: true, source: "file", kind: "oauth", profile: "default", credential: "eyJhbGci…abcd", account: { name: "Ada Lovelace", email: "ada@example.com" }, expires_at: Date.now() + 3600000, base_url: "https://api.meshy.cn/openapi/v2", profiles: ["default"] } });
else if (args.startsWith("balance get") && fs.existsSync(${JSON.stringify(join(dir, "balance-refused"))})) {
  out({ ok: false, command: "balance.get", result: null, error: { code: "auth", message: "The login stored as profile 'default' is no longer accepted; sign in again.", hint: "Run: meshy auth login" } });
  process.exitCode = 3;
}
else if (args.startsWith("balance get") && fs.existsSync(${JSON.stringify(join(dir, "expires-at"))})) {
  // The CLI refreshes the stored login close to expiry before the read: the store now holds a new token.
  fs.writeFileSync(${JSON.stringify(join(dir, "renewed"))}, "");
  fs.rmSync(${JSON.stringify(join(dir, "expires-at"))}, { force: true });
  out({ ok: true, command: "balance.get", result: { balance: 1085, monthly_credits: 1000, permanent_credits: 85, monthly_resets_at: null } });
}
else if (args.startsWith("balance get")) out({ ok: true, command: "balance.get", result: { balance: apiKey ? 5 : 1085, monthly_credits: 1000, permanent_credits: 85, monthly_resets_at: null } });
else if (argv[0] === "auth" && argv[1] === "login") {
  const site = argv.includes("cn") ? "cn" : "ai";
  process.stderr.write("To sign in, open https://www.meshy." + site + "/device and enter the code ABCD-1234\\n  (or open https://www.meshy." + site + "/device?user_code=ABCD-1234)\\nWaiting for the approval (the code expires in 9m0s)...\\n");
  const until = Date.now() + 10000;
  const poll = () => {
    if (fs.existsSync(${JSON.stringify(hold)}) && Date.now() < until) return setTimeout(poll, 20);
    if (fs.existsSync(${JSON.stringify(join(dir, "login-expire"))})) {
      out({ ok: false, command: "auth.login", result: null, error: { code: "auth", message: "The login was not approved in time: its code expired." } });
      process.exitCode = 3;
    } else {
      out({ ok: true, command: "auth.login", result: { status: "logged_in", profile: "default", kind: "oauth", credential: "eyJhbGci….sig" } });
    }
  };
  setTimeout(poll, 50);
}
else if (args.startsWith("auth logout") && fs.existsSync(${JSON.stringify(join(dir, "logout-fails"))})) {
  out({ ok: false, command: "auth.logout", result: null, error: { code: "internal", message: "could not remove the stored login" } });
  process.exitCode = 1;
}
else if (args.startsWith("auth logout")) {
  out({ ok: true, command: "auth.logout", result: { status: "removed", profile: "default", revoked: ["default"] } });
}
else if (argv[0] === "creative-lab" && argv[3] === "create" && argv.includes("--wait")) {
  // A wait that is stopped: Meshy took the create, and the CLI prints that before it exits.
  process.on("SIGTERM", () => {
    process.stdout.write(JSON.stringify({ event: "result", sequence: 2, schema_version: "meshy.cli/v2", ok: false, command: "creative-lab.figure.build.create", result: { submission: { state: "accepted", operation_id: "op-wait", task_id: "0190waitfig001" } }, error: { code: "interrupted", message: "stopped" } }) + "\\n");
    process.exit(4);
  });
  fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args: "wait-ready" }) + "\\n");
  setInterval(() => {}, 1000);
}
else if (argv[0] === "creative-lab" && argv[3] === "create") {
  out({ ok: true, command: "creative-lab.figure.build.create", result: { task: { id: "0190figure00001", type: "creative-lab.figure.build", status: "PENDING", progress: 0, created_at: 1795660001000, input: {}, output: null }, submission: { state: "accepted", operation_id: "op-figure", task_id: "0190figure00001" } } });
}
else if (argv[0] === "creative-lab" && argv[3] === "get") {
  // Creative Lab reads its tasks only with the API-key profile they were submitted with.
  if (argv.includes("--profile=print team") && !fs.existsSync(${JSON.stringify(join(dir, "print-team-gone"))})) out({ ok: true, command: "creative-lab.figure.build.get", result: { task: { id: argv[4], type: "creative-lab.figure.build", status: "SUCCEEDED", progress: 100, created_at: 1795660001000, finished_at: 1795660045000, input: {}, output: { thumbnail_url: "https://assets.meshy.ai/figure.png", model_urls: { glb: "https://assets.meshy.ai/figure.glb" } } } } });
  else { out({ ok: false, command: "creative-lab.figure.build.get", result: null, error: { code: "forbidden", message: "Creative Lab takes an API key", http_status: 403 } }); process.exitCode = 3; }
}
else if (argv[0] === "tasks" && argv[1] === "get" && argv.includes("--profile=revoked")) {
  out({ ok: false, command: "tasks.get", result: null, error: { code: "auth", message: "The API key stored as profile 'revoked' is no longer accepted", http_status: 401 } });
  process.exitCode = 3;
}
else if (argv[0] === "tasks" && argv[1] === "get" && argv[2].startsWith("0190free")) {
  // As the API sends a task to a sign-in without the permission to download files: no file links.
  out({ ok: true, command: "tasks.get", result: { task: task(argv[2], "SUCCEEDED", argv[2].includes("rig")
    ? { type: "rig", output: { rigged_character_glb_url: null, rigged_character_fbx_url: null, basic_animations: { walking_glb_url: null, running_glb_url: null } } }
    : { type: "image-to-3d", output: { model_urls: {}, thumbnail_url: "https://assets.meshy.ai/free.png", alpha_thumbnail_url: null, texture_urls: [{ base_color: null }] } }) } });
}
else if (argv[0] === "tasks" && argv[1] === "get" && argv[2].includes("missing")) {
  out({ ok: false, command: "tasks.get", result: null, error: { code: "not_found", message: "GET /v2/tasks/" + argv[2] + " returned 404: Task not found", http_status: 404 } });
  process.exitCode = 5;
}
else if (argv[0] === "tasks" && argv[1] === "get" && argv[2].includes("running")) {
  out({ ok: true, command: "tasks.get", result: { task: task(argv[2], "IN_PROGRESS", { created_at: Date.now() - 30 * 3600000 }) } });
}
else if (argv[0] === "tasks" && argv[1] === "get") {
  out({ ok: true, command: "tasks.get", result: { task: task(argv[2], "SUCCEEDED", { output: { thumbnail_url: "https://assets.meshy.ai/thumb.png", model_urls: { glb: "https://assets.meshy.ai/chest.glb", fbx: "https://assets.meshy.ai/chest.fbx" }, thumbnail_urls: null, texture_urls: [] } }) } });
}
else if (args.startsWith("tasks list --page-size 100")) {
  const item = (type, age) => ({ id: "0190" + type.replace(/-/g, "") + "123456", type, status: "SUCCEEDED", progress: 100, created_at: Date.now() - age, finished_at: Date.now() - age + 5000, expires_at: null, consumed_credits: 10, task_error: null, input: { prompt: type + " item" }, output: { thumbnail_url: "https://assets.meshy.ai/" + type + ".png", model_urls: { glb: "https://assets.meshy.ai/" + type + ".glb" } } });
  out({ ok: true, command: "tasks.list", result: { data: [item("text-to-3d", 3000), item("image-to-3d", 4000), item("retexture", 5000), item("remesh", 6000)], has_more: false } });
}
else { out({ ok: false, error: { message: "unexpected " + args } }); process.exitCode = 2; }
`);
process.env.MESHY_DSH_CLI = fake;
test.after(() => { delete process.env.MESHY_DSH_CLI; rmSync(dir, { recursive: true, force: true }); });

const {
  apply,
  createHostRuntime,
  loginFinish,
  loginStart,
  logout,
  pickUpdate,
  refreshSession,
  hostCommand,
  nativeBinary,
  renewalDelay,
  resolveSession,
  run,
  shellFacts,
  signIn,
  status,
  update,
} = await import("../lib/index.js");
const { registerCompose } = await import("../lib/compose.js");

const post = (body) => new Request("http://host/api/x", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });
// The fake CLI writes the log on its first call: before that there are no calls.
const calls = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const ran = (args) => calls().some((c) => c.args === args);
const withoutError = ({ error: _e, ...rest }) => rest;
const execution = { agent: { session: { header: { id: "s1", cwd: ws } } } };

test("host: apply registers session refresh, meshy service, shellEnv, 3 tools, systemPrompt, and 13 routes", () => {
  const routes = [];
  const pending = [];
  const effects = [];
  const provided = {};
  const ctx = {
    effect: (execute, label) => { effects.push(label); return execute(); },
    provide: (key, value) => { provided[key] = value; },
    connection: { fetch: { register: (route) => { routes.push(`${route.methods} ${route.path}`); return async () => {}; } } },
    inject: (deps, callback) => pending.push({ deps, callback }),
  };
  apply(ctx);
  assert.deepEqual(effects, ["meshy-dsh: session refresh"]);
  assert.equal(provided.meshy.version, 1);
  assert.deepEqual(pending.map((p) => p.deps), [["shellEnv"], ["tools"], ["systemPrompt"], ["connection"]]);
  assert.deepEqual(routes, [], "nothing serves pages in tui or headless, where connection never arrives");

  const registered = { tools: [], sections: [] };
  pending[0].callback({ shellEnv: { register: (c) => { registered.env = c; } } });
  pending[1].callback({ tools: { register: (t) => { registered.tools.push(t.name); } } });
  pending[2].callback({ systemPrompt: { section: (s) => { registered.sections.push(s); } } });
  pending[3].callback(ctx);

  assert.equal(registered.env.name, "meshy");
  assert.ok(Object.keys(registered.env.variables).every((k) => k.startsWith("DSH_MESHY_")));
  assert.deepEqual(registered.tools, ["meshy", "meshy_sign_in", "meshy_preview_model"]);
  assert.equal(registered.sections.length, 1);
  assert.equal(registered.sections[0].name, "meshy:compose");
  assert.deepEqual(routes, [
    "GET /api/meshy.status",
    "GET /api/meshy.update",
    "POST /api/meshy.login",
    "POST /api/meshy.login.finish",
    "POST /api/meshy.logout",
    "GET /api/meshy.tasks",
    "GET /api/meshy.library",
    "GET /api/meshy.model",
    "GET /api/meshy.access",
    "GET /api/meshy.film",
    "POST /api/meshy.input",
    "GET /api/meshy.events",
    "GET /api/meshy.env.hdr",
  ]);
});

test("host: shell calls get the shipped CLI and this chat's own journal; the session once signed in", async () => {
  const facts = shellFacts(execution);
  assert.equal(facts.DSH_MESHY_CLI, fake);
  assert.equal(facts.DSH_MESHY_NODE, process.execPath);
  assert.equal(facts.DSH_MESHY_STATE_DIR, join(ws, ".meshy", "sessions", "s1"));

  await refreshSession();
  assert.ok(ran("auth status --show-token --format json --no-update-check"));
  const signedIn = shellFacts(execution);
  assert.equal(signedIn.DSH_MESHY_CREDENTIAL, "eyJhbGci.host-session.sig");
  assert.equal(signedIn.DSH_MESHY_REGION, "cn");
  assert.equal(signedIn.DSH_MESHY_SUBJECT, "user-9");
  assert.equal(shellFacts({}).DSH_MESHY_STATE_DIR, undefined, "no journal dir outside an agent session");
});

test("host: a change to the credentials file re-reads the session at once", async () => {
  await refreshSession();
  const reads = () => calls().filter((c) => c.args.startsWith("auth status --show-token")).length;
  const before = reads();
  writeFileSync(join(store, "credentials.v2.json.tmp"), "{}");
  writeFileSync(join(store, "credentials.v2.json"), "{}");
  for (let i = 0; i < 100 && reads() === before; i++) await new Promise((r) => setTimeout(r, 30));
  assert.ok(reads() > before, "the session was re-read without waiting for the timer");
});

test("host: when a sign-in is renewed: five minutes before expiry, at once if past that, then just after expiry, then each minute", () => {
  const exp = 1_800_000_000_000;
  const min = 60_000;
  assert.equal(renewalDelay(exp - 60 * min, exp, 0), 55 * min);
  assert.equal(renewalDelay(exp - 3 * min, exp, 0), 0, "loaded inside the window: now");
  assert.equal(renewalDelay(exp - 3 * min, exp, exp - 4 * min), 3 * min + 2000, "tried early, token unchanged: just after expiry");
  assert.equal(renewalDelay(exp + 10_000, exp, exp + 2000), 52_000, "still expired: a minute after the last try");
  assert.equal(renewalDelay(exp + 90_000, exp, exp + 2000), 0);
});

test("host: a stored sign-in is renewed with the free balance read before its token expires", async () => {
  // 1.x refreshes a stored login on a call close to its expiry, and `auth status` never does.
  const renewals = () => calls().filter((c) => c.args === "balance get --format json --no-update-check").length;
  await refreshSession();
  const before = renewals();
  // Five minutes and 400ms left: nothing at once, the renewal 400ms later, well before expiry.
  writeFileSync(join(dir, "expires-at"), String(Date.now() + 5 * 60_000 + 400));
  try {
    await refreshSession();
    for (let i = 0; i < 100 && renewals() === before; i++) await new Promise((r) => setTimeout(r, 30));
    assert.equal(renewals(), before + 1);
    for (let i = 0; i < 50 && shellFacts(execution).DSH_MESHY_CREDENTIAL !== "eyJhbGci.renewed.sig"; i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal(shellFacts(execution).DSH_MESHY_CREDENTIAL, "eyJhbGci.renewed.sig");
  } finally {
    rmSync(join(dir, "expires-at"), { force: true });
    rmSync(join(dir, "renewed"), { force: true });
    await refreshSession();
  }
});

test("host: with its token expired, a read waits for the renewal; with none it answers signed out and reads no credentials file", async () => {
  const balanceHold = join(dir, "balance-hold");
  const statusHold = join(dir, "status-hold");
  const runtime = createHostRuntime({});
  const waitFor = async (done) => {
    for (let i = 0; !done(); i++) {
      if (i > 500) throw new Error("the fake CLI never got there");
      await new Promise((r) => setTimeout(r, 10));
    }
  };
  // The renewal's balance read, to know when it has closed.
  const spawn = childProcess.spawn;
  let balance = null;
  childProcess.spawn = (cmd, argv, opts) => {
    const child = spawn(cmd, argv, opts);
    if (argv.join(" ").includes("balance get")) balance = child;
    return child;
  };
  syncBuiltinESMExports();
  await refreshSession();
  try {
    // A renewal is running (held before it stores the new token) when the token expires: no shell
    // gets the expired token, and a read waits for the renewal and goes out with the new one.
    writeFileSync(join(dir, "expires-at"), String(Date.now() + 5 * 60_000 + 200));
    writeFileSync(balanceHold, "");
    const renewals = count("balance get");
    await refreshSession();
    await waitFor(() => count("balance get") > renewals);
    writeFileSync(join(dir, "expires-at"), String(Date.now() - 1000));
    await refreshSession();
    assert.equal(shellFacts(execution).DSH_MESHY_CREDENTIAL, undefined);
    // A read of the session begun before the renewal stores the new token answers after it, with
    // the old one: the renewal reads the session again rather than take that answer.
    writeFileSync(statusHold, "");
    const held = count("held as a");
    const early = refreshSession();
    await waitFor(() => count("held as a") > held);
    const reading = runtime.library.list({ refresh: true });
    // Once the balance read has closed, the host goes on as far as it can without another process.
    const renewed = new Promise((resolve) => balance.on("close", () => setImmediate(resolve)));
    rmSync(balanceHold);
    await renewed;
    rmSync(statusHold);
    await early;
    assert.equal((await reading).items.length, 3);
    assert.equal(calls().filter((c) => c.args.startsWith("tasks list")).at(-1).host, "eyJhbGci.renewed.sig");

    // Expired again, and the renewal is refused: the read answers signed out and runs no CLI.
    writeFileSync(join(dir, "expires-at"), String(Date.now() - 1000));
    writeFileSync(join(dir, "balance-refused"), "");
    await refreshSession();
    const lists = count("tasks list");
    assert.equal((await runtime.library.list({ limit: 6, refresh: true })).authenticated, false);
    assert.equal(count("tasks list"), lists);
    // A task read answers so too, for itself alone: once the login works again, the next read asks.
    const task = () => runtime.taskStates.get("text-to-3d", "0190chest77770");
    const gets = count("tasks get");
    assert.match((await task()).failed, /expired/);
    assert.equal(count("tasks get"), gets);
    rmSync(join(dir, "balance-refused"));
    rmSync(join(dir, "expires-at"));
    await refreshSession();
    assert.equal((await task()).view.status, "SUCCEEDED");
  } finally {
    childProcess.spawn = spawn;
    syncBuiltinESMExports();
    for (const f of [balanceHold, statusHold, join(dir, "expires-at"), join(dir, "renewed"), join(dir, "balance-refused")]) rmSync(f, { force: true });
    await refreshSession();
  }
});

test("host: a read refused for the token a renewal is replacing is read again with the new one; a refusal is not kept", async () => {
  const refused = join(dir, "token-refused");
  const balanceHold = join(dir, "balance-hold");
  const runtime = createHostRuntime({});
  const waitFor = async (done) => {
    for (let i = 0; !done(); i++) {
      if (i > 500) throw new Error("the fake CLI never got there");
      await new Promise((r) => setTimeout(r, 10));
    }
  };
  // Resolves once the host's next `tasks list` child has closed and the host has gone on as far as
  // it can without another process.
  const spawn = childProcess.spawn;
  let listed = null;
  let statusReads = 0;
  childProcess.spawn = (cmd, argv, opts) => {
    const child = spawn(cmd, argv, opts);
    if (argv.join(" ").includes("auth status --show-token")) statusReads++;
    if (listed && argv.join(" ").includes("tasks list")) child.on("close", setImmediate.bind(null, listed));
    return child;
  };
  syncBuiltinESMExports();
  await refreshSession();
  try {
    // Due in five minutes and 200ms: the renewal starts 200ms on (whenever the last one was), and
    // is held before it stores the new token while the API already refuses the old one.
    writeFileSync(join(dir, "expires-at"), String(Date.now() + 5 * 60_000 + 200));
    writeFileSync(balanceHold, "");
    const renewals = count("balance get");
    await refreshSession();
    await waitFor(() => count("balance get") > renewals);
    writeFileSync(refused, "eyJhbGci.host-session.sig");
    const closed = new Promise((resolve) => { listed = resolve; });
    const reading = runtime.library.list({ refresh: true });
    const reads = statusReads;
    await closed;
    listed = null;
    assert.equal(statusReads, reads, "the session is read again only once the renewal is done");
    rmSync(balanceHold);
    assert.equal((await reading).items.length, 3);

    // Another process renewed the stored login and no renewal runs here: the session is read again.
    rmSync(join(dir, "renewed"));
    await refreshSession();
    writeFileSync(join(dir, "renewed"), "");
    writeFileSync(refused, "eyJhbGci.host-session.sig");
    assert.equal((await runtime.library.list({ limit: 7, refresh: true })).items.length, 3);

    // Refused with no renewal to wait for: signed out this once, and the next read is A's again.
    const task = (id, opts) => runtime.taskStates.get("text-to-3d", id, opts);
    assert.equal((await task("0190chest77771")).view.status, "SUCCEEDED");
    writeFileSync(refused, "eyJhbGci.renewed.sig");
    const tried = count("tasks list");
    assert.equal((await runtime.library.list({ limit: 5, refresh: true })).authenticated, false);
    assert.equal(count("tasks list"), tried + 1, "the same token is not tried again");
    // A task read refused answers that read alone: a task kept before stays as it was, and one
    // never read is asked of the CLI again next time.
    assert.equal((await task("0190chest77771", { fresh: true })).failed, "The API refused the credential.");
    assert.deepEqual(Object.keys(await task("0190chest77771")), ["view"]);
    assert.equal((await task("0190chest77772")).failed, "The API refused the credential.");
    rmSync(refused);
    assert.equal((await runtime.library.list({ limit: 5 })).items.length, 3);
    assert.equal((await task("0190chest77772")).view.status, "SUCCEEDED");

    // Refused, and read again the session holds a token that has expired, not to be renewed: signed
    // out, with no second try from the credentials file.
    writeFileSync(refused, "eyJhbGci.renewed.sig");
    writeFileSync(join(dir, "expires-at"), String(Date.now() - 1000));
    writeFileSync(join(dir, "balance-refused"), "");
    const once = count("tasks list");
    assert.equal((await runtime.library.list({ limit: 8, refresh: true })).authenticated, false);
    assert.equal(count("tasks list"), once + 1);
  } finally {
    childProcess.spawn = spawn;
    syncBuiltinESMExports();
    for (const f of [refused, balanceHold, join(dir, "expires-at"), join(dir, "renewed"), join(dir, "balance-refused")]) rmSync(f, { force: true });
    await refreshSession();
  }
});

test("host: on Windows the host runs the native binary itself, so a stop or a timeout ends the CLI", async (t) => {
  // The launcher runs the binary as a child of its own there; a kill of the launcher does not reach it.
  const hook = process.env.MESHY_DSH_CLI;
  delete process.env.MESHY_DSH_CLI;
  try {
    assert.deepEqual(hostCommand(["--version"], { platform: "win32", binary: "C:/m/bin/meshy.exe" }), { cmd: "C:/m/bin/meshy.exe", args: ["--version"], env: { MESHY_CLI_NPM_PACKAGE: "meshy-cli", MESHY_CLI_CLIENT: "dsh" } });
    const posix = hostCommand(["--version"], { platform: "linux", binary: "/m/bin/meshy" });
    assert.deepEqual(posix.env, { MESHY_CLI_CLIENT: "dsh" }, "the CLI names DeepSeek Harness in its User-Agent on every host call");
    assert.equal(posix.cmd, process.execPath, "POSIX keeps the launcher, which replaces itself with the binary");
    assert.match(posix.args[0], /meshy-cli[\\/]npm[\\/]meshy\.js$/);
    assert.equal(hostCommand(["--version"], { platform: "win32", binary: null }).cmd, process.execPath, "no binary package: the launcher says why");
  } finally {
    process.env.MESHY_DSH_CLI = hook;
  }

  // The binary resolved like the launcher resolves it, run directly, stops when asked: a wait that
  // keeps polling an API that is not there ends at once, and no process is left.
  const binary = nativeBinary();
  if (!binary) return t.skip("no meshy binary package for this platform is installed");
  const id = `0190abcd-0000-7000-8000-${String(process.pid).padStart(12, "0")}`;
  const env = { ...process.env, MESHY_CONFIG_DIR: join(dir, "native-config"), DSH_MESHY_CREDENTIAL: "msy_dummy", MESHY_BASE_URL_V2: "http://127.0.0.1:9/openapi/v2" };
  const ac = new AbortController();
  const started = Date.now();
  const running = run(binary, ["tasks", "wait", id, "--timeout", "60", "--format", "json", "--no-update-check"], 60_000, env, ac.signal);
  await new Promise((r) => setTimeout(r, 300));
  ac.abort();
  await assert.rejects(running, { name: "AbortError" });
  assert.ok(Date.now() - started < 5000, "the stop did not wait for the CLI to end on its own");
  const { execFileSync } = await import("node:child_process");
  if (process.platform !== "win32") assert.doesNotMatch(execFileSync("ps", ["-ax", "-o", "command"], { encoding: "utf8" }), new RegExp(id));
});

test("host: the CLI never sees an exported MESHY_API_KEY or a credential handed to this process", async () => {
  process.env.MESHY_API_KEY = "msy_exported_key";
  process.env.DSH_MESHY_CREDENTIAL = "msy_at_from_an_outer_dsh";
  try {
    await refreshSession();
  } finally {
    delete process.env.MESHY_API_KEY;
    delete process.env.DSH_MESHY_CREDENTIAL;
  }
  const last = calls().at(-1);
  assert.deepEqual([last.apiKey, last.host], [null, null]);
});

test("host: status reports the CLI, the account, the site and the credits, never the credential", async () => {
  const body = await (await status()).json();
  // The balance comes from the free `balance get`, which is also what verifies the sign-in.
  assert.ok(ran("balance get --format json --no-update-check"));
  assert.deepEqual(body, {
    cli: { version: "1.0.1" },
    auth: {
      authenticated: true,
      verified: true,
      method: "browser",
      account: { name: "Ada Lovelace", email: "ada@example.com" },
      region: "cn",
      balance: 1085,
      hint: null,
    },
  });
});

test("host: a sign-in the site refuses shows as not verified, with the CLI's hint", async () => {
  writeFileSync(join(dir, "balance-refused"), "");
  try {
    const { auth } = await (await status()).json();
    assert.deepEqual([auth.authenticated, auth.verified, auth.balance, auth.hint], [true, false, null, "Run: meshy auth login"]);
  } finally {
    rmSync(join(dir, "balance-refused"));
  }
});

test("host: status tells an API key sign-in from a browser one", async () => {
  writeFileSync(join(dir, "api-key-login"), "");
  try {
    const body = await (await status()).json();
    assert.equal(body.auth.method, "apiKey");
    assert.equal(body.auth.balance, 5);
    assert.equal(body.auth.region, "global");
  } finally {
    rmSync(join(dir, "api-key-login"));
  }
});

const DAY = 24 * 3600_000;
const now = Date.parse("2026-11-09T12:00:00Z");
const ago = (ms) => new Date(now - ms).toISOString();
const packument = (latest, released) => ({
  "dist-tags": { latest },
  versions: Object.fromEntries(Object.keys(released).map((v) => [v, {}])),
  time: { created: ago(30 * DAY), modified: ago(0), ...released },
});

test("host: a newer release is offered once a reinstall would get it", () => {
  const p = packument("0.4.1", { "0.3.4": ago(5 * DAY), "0.4.0": ago(2 * DAY), "0.4.1": ago(2 * 3600_000) });
  assert.equal(pickUpdate(p, "0.3.4", now), "0.4.0");
  assert.equal(pickUpdate(p, "0.4.0", now), null);
  assert.equal(pickUpdate(p, "0.4.1", now), null);
  assert.equal(pickUpdate(p, "0.3.4", now + DAY), "0.4.1");
  assert.equal(pickUpdate(p, "0.3.10", now), "0.4.0");
});

test("host: prereleases, versions past latest and malformed data are never offered", () => {
  const p = packument("0.4.0", { "0.4.0": ago(3 * DAY), "0.5.0-rc.1": ago(3 * DAY), "0.5.0": ago(3 * DAY), "1.0": ago(3 * DAY) });
  assert.equal(pickUpdate(p, "0.3.0", now), "0.4.0");
  assert.equal(pickUpdate({ ...p, "dist-tags": {} }, "0.3.0", now), null);
  assert.equal(pickUpdate({ ...p, time: {} }, "0.3.0", now), null);
  for (const bad of [null, undefined, "nope", {}]) assert.equal(pickUpdate(bad, "0.3.0", now), null);
});

test("host: the update route reads the registry, and an unreachable one means no notice", async () => {
  const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const [major, minor] = version.split(".").map(Number);
  const next = `${major}.${minor + 1}.0`;
  const real = globalThis.fetch;
  const asked = [];
  try {
    globalThis.fetch = async (url) => { asked.push(String(url)); throw new TypeError("fetch failed"); };
    assert.deepEqual(await (await update()).json(), { version, update: null });
    assert.deepEqual(asked.sort(), ["https://registry.npmjs.org/meshy-dsh", "https://registry.npmmirror.com/meshy-dsh"]);

    globalThis.fetch = async (url) => String(url).includes("npmmirror")
      ? Response.json(packument(next, { [version]: ago(9 * DAY), [next]: new Date(Date.now() - 2 * DAY).toISOString() }))
      : new Response("busy", { status: 503 });
    assert.deepEqual(await (await update()).json(), { version, update: next });
  } finally {
    globalThis.fetch = real;
  }
});

test("host: sign-in starts `auth login` on the host and returns the link and code it prints", async () => {
  writeFileSync(hold, "");
  const res = await loginStart(post({ region: "cn" }));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(Object.keys(body).sort(), ["expires_in", "flow_id", "user_code", "verification_url"]);
  assert.deepEqual([body.verification_url, body.user_code, body.expires_in], ["https://www.meshy.cn/device?user_code=ABCD-1234", "ABCD-1234", 540]);
  assert.match(body.flow_id, /^[A-Za-z0-9_-]{16,64}$/);
  assert.ok(ran("auth login --region cn --format json --no-update-check"));
  // A second start for the same site joins the sign-in already waiting.
  const again = await (await loginStart(post({ region: "cn" }))).json();
  assert.equal(again.flow_id, body.flow_id);
  assert.equal(calls().filter((c) => c.args.startsWith("auth login")).length, 1);
  // A sign-in for the other site in between does not lose this one.
  const other = await (await loginStart(post({ region: "global" }))).json();
  assert.notEqual(other.flow_id, body.flow_id);
  assert.equal((await (await loginStart(post({ region: "cn" }))).json()).flow_id, body.flow_id);
  assert.equal(calls().filter((c) => c.args.startsWith("auth login --region cn")).length, 1);

  // Finishing waits for the approval, then reports the sign-in, and the session is read again.
  const finishing = loginFinish(post({ flow_id: body.flow_id }));
  await new Promise((r) => setTimeout(r, 100));
  const readsBefore = calls().filter((c) => c.args.startsWith("auth status --show-token")).length;
  rmSync(hold);
  const done = await finishing;
  assert.equal(done.status, 200);
  assert.deepEqual(await done.json(), { status: "logged_in" });
  assert.ok(calls().filter((c) => c.args.startsWith("auth status --show-token")).length > readsBefore);
  // Asking again after it ended gives the same answer while it is kept.
  assert.deepEqual(await (await loginFinish(post({ flow_id: body.flow_id }))).json(), { status: "logged_in" });
  assert.equal((await loginFinish(post({ flow_id: other.flow_id }))).status, 200);
});

test("host: the sign-in tool starts the flow on the host and finishes it in the background", async () => {
  const before = calls().filter((c) => c.args.startsWith("auth status --show-token")).length;
  const view = await signIn("global");
  assert.deepEqual(view, { status: "waiting_for_approval", verification_url: "https://www.meshy.ai/device?user_code=ABCD-1234", user_code: "ABCD-1234", expires_in: 540 });
  assert.ok(ran("auth login --region global --format json --no-update-check"));
  for (let i = 0; i < 100 && calls().filter((c) => c.args.startsWith("auth status --show-token")).length === before; i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(calls().filter((c) => c.args.startsWith("auth status --show-token")).length > before, "the session is read once the CLI signed in");
});

test("host: a code that expired comes back as the CLI's error, and an unknown flow is gone", async () => {
  writeFileSync(join(dir, "login-expire"), "");
  try {
    const { flow_id } = await (await loginStart(post({ region: "global" }))).json();
    const res = await loginFinish(post({ flow_id }));
    assert.equal(res.status, 502);
    assert.match((await res.json()).error, /expired/);
  } finally {
    rmSync(join(dir, "login-expire"));
  }
  const before = calls().length;
  const gone = await loginFinish(post({ flow_id: "AbCdEfGhIjKlMnOpQrStUv" }));
  assert.equal(gone.status, 410);
  assert.match((await gone.json()).error, /expired/);
  assert.equal(calls().length, before);
});

test("host: bad input is refused before the CLI runs", async () => {
  const before = calls().length;
  for (const body of [{ region: "eu" }, "not json", "null"]) assert.equal((await loginStart(post(body))).status, 400);
  for (const flow_id of [undefined, "short", "AbCd EfGh IjKl MnOp", "x".repeat(65), "AbCdEfGhIjKlMnOp; rm -rf ~"]) {
    assert.equal((await loginFinish(post({ flow_id }))).status, 400, String(flow_id));
  }
  assert.equal(calls().length, before);
});

test("host: signing out runs `auth logout` and reads the session again", async () => {
  assert.deepEqual(await (await logout()).json(), { status: "logged_out" });
  assert.ok(ran("auth logout --format json --no-update-check"));
});

const libraryOf = (runtime) => async () => (await runtime.routes.find(([p]) => p === "/api/meshy.library")[2](new Request("http://host/api/meshy.library?limit=24"))).json();
const count = (args) => calls().filter((c) => c.args.startsWith(args)).length;
const account = join(dir, "account");
/** Puts a sign-in in the credentials store (A when none is named) and lets the host read it. */
const signedIn = async (who) => {
  if (who) writeFileSync(account, who);
  else rmSync(account, { force: true });
  await refreshSession();
};

test("host: after a sign-out, or a sign-in to another account, site or API key, the library and task reads are that sign-in's", async () => {
  const runtime = createHostRuntime({});
  const library = libraryOf(runtime);
  const task = () => runtime.taskStates.get("text-to-3d", "0190chest99999");
  const node = process.execPath;
  try {
    // A reads; reading the same sign-in again (as after a renewal) keeps what it read.
    await signedIn();
    assert.equal((await library()).items.length, 3);
    assert.equal((await task()).view.status, "SUCCEEDED");
    const lists = count("tasks list");
    await signedIn();
    await library();
    assert.equal(count("tasks list"), lists);

    // The same account on the other site is another sign-in, and A coming back reads afresh.
    await signedIn("a-global");
    assert.deepEqual((await library()).items.map((i) => i.taskId), ["0190aglobal00001"]);
    await signedIn();
    await library();
    assert.equal(count("tasks list"), lists + 2);

    // While the host cannot read the sign-in (the CLI still reads as A) nothing is kept or shared,
    // so the sign-out after it serves none of A's reads.
    await signedIn("unreadable");
    const gets = count("tasks get");
    await Promise.all([task(), task()]);
    assert.equal(count("tasks get"), gets + 2);
    assert.equal((await library()).items.length, 3);
    writeFileSync(account, "out");
    assert.equal((await logout()).status, 200);
    // Signed out, a read refused goes out with no token, so the session is not read again for it.
    const statuses = count("auth status --show-token");
    assert.deepEqual(await library(), { authenticated: false, items: [], retentionDays: 3 });
    assert.equal(count("auth status --show-token"), statuses);
    assert.equal((await task()).failed, "No credentials found.");

    // Another account, then two API keys (which name no account): each gets its own reads.
    for (const next of ["b", "key-1", "key-2"]) {
      await signedIn(next);
      assert.deepEqual((await library()).items.map((i) => i.taskId), [`0190${next.replace("-", "")}00001`], next);
      assert.equal((await task()).notFound, true, next);
    }

    // A signs out, and the host's read of the sign-in cannot even start: the sign-in is unknown.
    await signedIn();
    assert.equal((await library()).items.length, 3);
    writeFileSync(account, "out");
    process.execPath = join(dir, "no-such-node");
    await refreshSession();
    process.execPath = node;
    assert.deepEqual(await library(), { authenticated: false, items: [], retentionDays: 3 });
  } finally {
    process.execPath = node;
    await signedIn();
  }
});

test("host: what was being read while the sign-in changed is answered for the sign-in in place, and reads after it are the new sign-in's", async () => {
  const statusHold = join(dir, "status-hold");
  const taskHold = join(dir, "task-hold");
  const listHold = join(dir, "list-hold");
  const runtime = createHostRuntime({});
  const library = libraryOf(runtime);
  const task = (opts) => runtime.taskStates.get("text-to-3d", "0190chest66666", opts);
  const waitFor = async (done) => {
    for (let i = 0; !done(); i++) {
      if (i > 500) throw new Error("the fake CLI never got there");
      await new Promise((r) => setTimeout(r, 10));
    }
  };
  // Starts a read (of the sign-in, a task, the library) and waits until the fake CLI has taken who is
  // signed in and is held by `hold` (for a task, `only` that one if named). The returned function
  // lets it answer.
  const held = async (hold, start, only = "") => {
    const before = count("held as ");
    writeFileSync(hold, only);
    const read = start();
    await waitFor(() => count("held as ") > before);
    return () => {
      rmSync(hold);
      return read;
    };
  };
  // Resolves once the host's next CLI child running `args` has closed and the host has gone on as
  // far as it can without another process (only promises run between that and the read it awaits).
  const spawn = childProcess.spawn;
  let waiter = null;
  childProcess.spawn = (cmd, argv, opts) => {
    const child = spawn(cmd, argv, opts);
    if (waiter && argv.join(" ").includes(waiter.args)) child.on("close", setImmediate.bind(null, waiter.resolve));
    return child;
  };
  syncBuiltinESMExports();
  const closed = (args) => new Promise((resolve) => { waiter = { args, resolve }; });
  try {
    // A signs out while a read of the sign-in that started as A still runs.
    await signedIn();
    assert.equal((await library()).items.length, 3);
    let release = await held(statusHold, refreshSession);
    writeFileSync(account, "out");
    let ended = closed("auth logout");
    const signingOut = logout();
    await ended;
    await release();
    assert.equal((await signingOut).status, 200);
    assert.deepEqual(await library(), { authenticated: false, items: [], retentionDays: 3 });

    // B signs in the same way.
    await signedIn();
    assert.equal((await library()).items.length, 3);
    release = await held(statusHold, refreshSession);
    writeFileSync(account, "b");
    ended = closed("auth login");
    const { flow_id } = await (await loginStart(post({ region: "global" }))).json();
    await ended;
    await release();
    assert.equal((await loginFinish(post({ flow_id }))).status, 200);
    assert.deepEqual((await library()).items.map((i) => i.taskId), ["0190b00001"]);

    // A task read asked for under A that ends after the host has seen a sign-out is read again,
    // signed out, and does not fall back on A's view.
    await signedIn();
    assert.equal((await task()).view.status, "SUCCEEDED");
    writeFileSync(account, "out");
    release = await held(taskHold, () => task({ fresh: true }));
    assert.equal((await logout()).status, 200);
    assert.equal((await release()).view, undefined);

    // The credentials file holds B while the host has not read it (nothing watches it here): the
    // host's reads still go out as A, the sign-in it read, so what is kept for A is A's.
    await signedIn();
    writeFileSync(account, "b");
    assert.equal((await runtime.library.list({ refresh: true })).items.length, 3);
    assert.equal((await task({ fresh: true })).view.status, "SUCCEEDED");
    await signedIn();
    assert.equal((await library()).items.length, 3);

    // Studio's batch of three tasks, two CLI calls at a time: the third waits for its turn while
    // the host moves from A to B and back to A, goes out as B, and answers once A is back. A came
    // back as a new turn, so the batch, read again, reads it as A rather than keep B's 404.
    const ws4 = join(dir, "workspace-queue");
    mkdirSync(join(ws4, ".meshy", "operations"), { recursive: true });
    const ids = ["0190chest88880", "0190chest88881", "0190chest88882"];
    for (const [i, taskId] of ids.entries()) {
      writeFileSync(join(ws4, ".meshy", "operations", `op-${i}.json`), JSON.stringify({ schema_version: 1, operation_id: `op-${i}`, resource: "text-to-3d", state: "accepted", task_id: taskId, started_at: new Date(Date.now() - i * 1000).toISOString(), api_origin: "https://api.meshy.cn" }));
    }
    const batch = createHostRuntime({ sessions: new Map([["sess-4", { header: { id: "sess-4", cwd: ws4, createdAt: 0 } }]]) }).routes.find(([p]) => p === "/api/meshy.tasks")[2];
    await signedIn();
    const heldAsA = count("held as a");
    release = await held(taskHold, async () => (await batch(new Request("http://host/api/meshy.tasks?session=sess-4"))).json());
    await waitFor(() => count("held as a") >= heldAsA + 2);
    await signedIn("b");
    const heldAsB = count("held as b");
    writeFileSync(taskHold, ids[2]);
    await waitFor(() => count("held as b") > heldAsB);
    await signedIn();
    assert.deepEqual((await release()).tasks.map((t) => t.status), ["SUCCEEDED", "SUCCEEDED", "SUCCEEDED"]);

    // The library page's request that was reading as A when B signed in answers with B's rows.
    release = await held(listHold, () => library());
    await signedIn("b");
    assert.deepEqual((await release()).items.map((i) => i.taskId), ["0190b00001"]);

    // A task read while the sign-in could not be read (the CLI still reads as A), ending after A
    // was seen and signed out, is read again: signed out.
    await signedIn("unreadable");
    release = await held(taskHold, () => task());
    await signedIn();
    writeFileSync(account, "out");
    assert.equal((await logout()).status, 200);
    assert.equal((await release()).view, undefined);

    // A library request made while the sign-in could not be read (the CLI still reads as A) answers
    // signed out once the plugin has signed out, though the host never knew who was signed in.
    await signedIn("unreadable");
    release = await held(listHold, () => library());
    writeFileSync(account, "out");
    assert.equal((await logout()).status, 200);
    assert.deepEqual(await release(), { authenticated: false, items: [], retentionDays: 3 });

    // A sign-out that fails changes nothing: a request made while the sign-in could not be read is
    // answered as it was read, not read again.
    await signedIn("unreadable");
    release = await held(listHold, () => library());
    const before = count("tasks list");
    writeFileSync(join(dir, "logout-fails"), "");
    try {
      assert.notEqual((await logout()).status, 200);
    } finally {
      rmSync(join(dir, "logout-fails"));
    }
    assert.equal((await release()).items.length, 3);
    assert.equal(count("tasks list"), before);

    // A sign-out after which the CLI reads with another profile of the same account and site is
    // the same sign-in: what was kept for it stays.
    await signedIn();
    await library();
    const lists = count("tasks list");
    assert.equal((await logout()).status, 200);
    await library();
    assert.equal(count("tasks list"), lists);

    // Studio's rows of a chat on the cn site, read as A while A signs in on the other site: the
    // whole batch is read again there, where those tasks are not read (nor the held one again).
    const ws3 = join(dir, "workspace-switch");
    mkdirSync(join(ws3, ".meshy", "operations"), { recursive: true });
    for (const [i, taskId] of ["0190chest11111", "0190chest22222"].entries()) {
      writeFileSync(join(ws3, ".meshy", "operations", `op-${i}.json`), JSON.stringify({ schema_version: 1, operation_id: `op-${i}`, resource: "text-to-3d", state: "accepted", task_id: taskId, started_at: new Date(Date.now() - i * 1000).toISOString(), api_origin: "https://api.meshy.cn" }));
    }
    const studio = createHostRuntime({ sessions: new Map([["sess-3", { header: { id: "sess-3", cwd: ws3, createdAt: 0 } }]]) }).routes.find(([p]) => p === "/api/meshy.tasks")[2];
    await signedIn();
    const gets = count("tasks get 0190chest");
    release = await held(taskHold, async () => (await studio(new Request("http://host/api/meshy.tasks?session=sess-3"))).json(), "0190chest22222");
    await signedIn("a-global");
    assert.deepEqual((await release()).tasks.map((t) => [t.id, t.status, t.stale]), [["op-0", null, true], ["op-1", null, true]]);
    assert.equal(count("tasks get 0190chest"), gets + 2);
  } finally {
    childProcess.spawn = spawn;
    syncBuiltinESMExports();
    rmSync(statusHold, { force: true });
    rmSync(taskHold, { force: true });
    rmSync(listHold, { force: true });
    await signedIn();
  }
});

test("host: the routes serve this chat's tasks, the library, local models, image input, env.hdr, and filtered SSE", async () => {
  const startedAt = new Date().toISOString();
  // Earlier plugin versions' 0.8 records name the resource; 1.x records the create command.
  const record = (folder, id, taskId, at) => {
    mkdirSync(join(ws, ...folder), { recursive: true });
    const resource = folder.includes("sessions") ? "text-to-3d.create" : "text-to-3d";
    writeFileSync(join(ws, ...folder, `${id}.json`), JSON.stringify({ schema_version: 1, operation_id: id, resource, state: "accepted", task_id: taskId, started_at: at }));
  };
  // The shared journal of earlier plugin versions counts by time; each chat's own folder counts whole.
  record([".meshy", "operations"], "op-1", "0190chest12345", startedAt);
  record([".meshy", "operations"], "op-before", "0190chest00000", new Date(Date.now() - 3600_000).toISOString());
  record([".meshy", "sessions", "sess-1", "operations"], "op-own", "0190chest55555", new Date(Date.now() - 7200_000).toISOString());
  record([".meshy", "sessions", "sess-other", "operations"], "op-theirs", "0190chest77777", startedAt);

  const ctx = {
    sessions: new Map([["sess-1", { header: { id: "sess-1", cwd: ws, createdAt: Date.now() - 10_000 } }]]),
  };
  const runtime = createHostRuntime(ctx);
  const routeMap = new Map(runtime.routes.map(([p, , h]) => [p, h]));

  // 1. /api/meshy.tasks (light & full)
  const lightRes = await routeMap.get("/api/meshy.tasks")(new Request("http://host/api/meshy.tasks?session=sess-1&light=1"));
  const lightData = await lightRes.json();
  assert.equal(lightData.workspace, ws);
  assert.deepEqual(lightData.tasks.map((t) => t.id), ["op-1", "op-own"]);
  const everything = await (await routeMap.get("/api/meshy.tasks")(new Request("http://host/api/meshy.tasks?session=sess-1&light=1&scope=workspace"))).json();
  assert.deepEqual(everything.tasks.map((t) => t.id).sort(), ["op-1", "op-before", "op-own", "op-theirs"]);

  const fullRes = await routeMap.get("/api/meshy.tasks")(new Request("http://host/api/meshy.tasks?session=sess-1"));
  const fullData = await fullRes.json();
  assert.deepEqual(fullData.tasks.map((t) => t.resource), ["text-to-3d", "text-to-3d"]);
  assert.equal(fullData.tasks[0].status, "SUCCEEDED");
  assert.equal(fullData.tasks[0].kind, "model");
  assert.equal(fullData.tasks[0].title, "Treasure chest");
  assert.equal(fullData.tasks[0].type, "text-to-3d-preview");
  assert.equal(fullData.tasks[0].stale, undefined);
  assert.equal(fullData.tasks[0].model, true);
  assert.deepEqual(fullData.tasks[0].formats, ["glb", "fbx"]);
  assert.equal(fullData.models.length, 1);
  assert.equal(fullData.models[0].file, "meshy_output/chest.glb");

  // 2. /api/meshy.library
  const libRes = await routeMap.get("/api/meshy.library")(new Request("http://host/api/meshy.library?limit=5"));
  const libData = await libRes.json();
  assert.equal(libData.authenticated, true);
  assert.equal(libData.retentionDays, 3);
  // The remesh is not a library row.
  assert.deepEqual(libData.items.map((i) => i.resource), ["text-to-3d", "image-to-3d", "retexture"]);
  assert.ok(ran("tasks list --page-size 100 --format json --no-update-check"));
  assert.equal(libData.items[0].kind, "model");
  assert.equal(typeof libData.items[0].expiresAt, "number");

  // 3. /api/meshy.model (workspace local .glb + traversal refusal)
  const modelRes = await routeMap.get("/api/meshy.model")(new Request("http://host/api/meshy.model?session=sess-1&file=meshy_output/chest.glb"));
  assert.equal(modelRes.status, 200);
  assert.equal(modelRes.headers.get("content-type"), "model/gltf-binary");
  assert.equal(await modelRes.text(), "glTF-fake-binary");

  const badModelRes = await routeMap.get("/api/meshy.model")(new Request("http://host/api/meshy.model?session=sess-1&file=../store/credentials.v2.json"));
  assert.equal(badModelRes.status, 400);

  // 4. /api/meshy.input: a picked image saved as picked under meshy_input/, never over a file
  const input = routeMap.get("/api/meshy.input");
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 7)]);
  const send = (query, bytes) => input(new Request(`http://host/api/meshy.input?${query}`, { method: "POST", body: bytes }));
  const saved = await send("session=sess-1&name=" + encodeURIComponent("My Robot.PNG"), png);
  assert.equal(saved.status, 200);
  assert.deepEqual(await saved.json(), { file: "meshy_input/My-Robot.png" });
  assert.deepEqual(readFileSync(join(ws, "meshy_input", "My-Robot.png")), png);
  assert.deepEqual(await (await send("session=sess-1&name=My%20Robot.png", png)).json(), { file: "meshy_input/My-Robot-2.png" });
  assert.deepEqual(await (await send("session=sess-1&name=" + encodeURIComponent("../../机器人.jpg"), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]))).json(), { file: "meshy_input/image.jpg" });
  assert.equal((await send("session=sess-1&name=x.png", Buffer.from("not an image at all"))).status, 400);
  assert.equal((await send("session=sess-1", Buffer.alloc(0))).status, 400);
  assert.equal((await send("name=x.png", png)).status, 400);
  assert.equal((await send("session=sess-9&name=x.png", png)).status, 404);
  // A video picked in the Studio for a motion (`kind=video`): MP4, MOV or AVI by its bytes, saved the same way.
  const box = (brand) => Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from(`ftyp${brand}`, "latin1"), Buffer.alloc(24, 1)]);
  const mp4 = box("isom");
  assert.deepEqual(await (await send("kind=video&session=sess-1&name=" + encodeURIComponent("Dance Clip.MP4"), mp4)).json(), { file: "meshy_input/Dance-Clip.mp4" });
  assert.deepEqual(readFileSync(join(ws, "meshy_input", "Dance-Clip.mp4")), mp4);
  assert.deepEqual(await (await send("kind=video&session=sess-1&name=take.mov", box("qt  "))).json(), { file: "meshy_input/take.mov" });
  const avi = Buffer.concat([Buffer.from("RIFF", "latin1"), Buffer.alloc(4, 1), Buffer.from("AVI LIST", "latin1"), Buffer.alloc(8, 1)]);
  assert.deepEqual(await (await send("kind=video&session=sess-1&name=" + encodeURIComponent("../跳舞.avi"), avi)).json(), { file: "meshy_input/video.avi" });
  // A still image in the same box layout (HEIF, AVIF) is no video.
  const heic = await send("kind=video&session=sess-1&name=photo.heic", box("heic"));
  assert.equal(heic.status, 400);
  assert.deepEqual(await heic.json(), { error: "the file is not an MP4, MOV or AVI video" });
  // Each entry takes only its own kind: a picture renamed .mp4 is no video, a video is no image,
  // and without `kind` the route takes an image, as it did before videos.
  const pictureAsVideo = await send("kind=video&session=sess-1&name=clip.mp4", png);
  assert.equal(pictureAsVideo.status, 400);
  assert.deepEqual(await pictureAsVideo.json(), { error: "the file is not an MP4, MOV or AVI video" });
  const videoAsImage = await send("kind=image&session=sess-1&name=still.png", mp4);
  assert.equal(videoAsImage.status, 400);
  assert.deepEqual(await videoAsImage.json(), { error: "the file is not a PNG, JPEG or WebP image" });
  const videoWithoutKind = await send("session=sess-1&name=clip.mp4", mp4);
  assert.equal(videoWithoutKind.status, 400);
  assert.deepEqual(await videoWithoutKind.json(), { error: "the file is not a PNG, JPEG or WebP image" });
  assert.deepEqual(await (await send("kind=image&session=sess-1&name=fox.png", png)).json(), { file: "meshy_input/fox.png" });
  for (const kind of ["audio", "toString", "__proto__"]) {
    const res = await send(`kind=${kind}&session=sess-1&name=x.png`, png);
    assert.equal(res.status, 400, kind);
    assert.deepEqual(await res.json(), { error: "kind must be image or video" });
  }
  assert.deepEqual(await (await send("kind=video&session=sess-1", Buffer.alloc(0))).json(), { error: "a video is required" });
  assert.equal(readdirSync(join(ws, "meshy_input")).some((f) => /^(clip|still|x)\./.test(f)), false, "nothing refused is saved");
  // Images keep their 20 MB, though a video may be larger.
  const bigPng = await send("session=sess-1&name=big.png", Buffer.concat([png, Buffer.alloc(20 << 20)]));
  assert.equal(bigPng.status, 413);
  assert.deepEqual(await bigPng.json(), { error: "the image is over 20 MB" });
  const bigMp4 = Buffer.concat([mp4, Buffer.alloc(20 << 20)]);
  assert.deepEqual(await (await send("kind=video&session=sess-1&name=long.mp4", bigMp4)).json(), { file: "meshy_input/long.mp4" });
  // A declared size over the kind's limit is refused before the body is read.
  const declared = (query, length) => input(new Request(`http://host/api/meshy.input?${query}`, { method: "POST", headers: { "content-length": String(length) }, body: png }));
  const overVideo = await declared("kind=video&session=sess-1&name=huge.mp4", 200_000_001);
  assert.equal(overVideo.status, 413);
  assert.deepEqual(await overVideo.json(), { error: "the video is over 200 MB" });
  const overImage = await declared("session=sess-1&name=huge.png", (20 << 20) + 1);
  assert.equal(overImage.status, 413);
  assert.deepEqual(await overImage.json(), { error: "the image is over 20 MB" });

  // 5. /api/meshy.env.hdr
  const hdrRes = await routeMap.get("/api/meshy.env.hdr")(new Request("http://host/api/meshy.env.hdr"));
  assert.equal(hdrRes.status, 200);
  assert.equal(hdrRes.headers.get("content-type"), "application/octet-stream");
  const hdrBuf = await hdrRes.arrayBuffer();
  assert.ok(hdrBuf.byteLength > 1024);

  // 6. /api/meshy.events SSE filtering & zero workspace path leak
  const ac = new AbortController();
  const sseRes = await routeMap.get("/api/meshy.events")(new Request("http://host/api/meshy.events?session=sess-1", { signal: ac.signal }));
  assert.equal(sseRes.headers.get("content-type"), "text/event-stream; charset=utf-8");
  const reader = sseRes.body.getReader();
  const dec = new TextDecoder();
  const first = dec.decode((await reader.read()).value);
  assert.match(first, /retry: 3000/);

  // Emit one event for another session (must be ignored) and one for sess-1 (must be delivered without workspace path).
  runtime.events.emit({ type: "open", sessionId: "other-session", workspace: "/elsewhere", target: { file: "other.glb" } });
  runtime.events.emit({ type: "open", sessionId: "sess-1", workspace: ws, target: { file: "meshy_output/chest.glb" } });

  const chunk = dec.decode((await reader.read()).value);
  assert.ok(chunk.includes("meshy_output/chest.glb"));
  assert.ok(!chunk.includes("other.glb"), "events from other sessions must be filtered out");
  assert.ok(!chunk.includes(ws), "absolute workspace path must never leak over SSE");
  ac.abort();
});

test("host: while the plan is unknown, restricted models keep their thumbnails but cannot be opened by task, variant or saved path, and no plan is named", async () => {
  const ws5 = join(dir, "workspace-free");
  const ops = join(ws5, ".meshy", "sessions", "sess-free", "operations");
  mkdirSync(ops, { recursive: true });
  mkdirSync(join(ws5, "meshy_output"), { recursive: true });
  const record = (id, resource, taskId, startedAt) => writeFileSync(join(ops, `${id}.json`), JSON.stringify({
    schema_version: 1, operation_id: id, resource, state: "accepted", task_id: taskId, started_at: new Date(startedAt).toISOString(),
  }));
  record("op-free-model", "image-to-3d.create", "0190freemodel01", Date.now() - 60_000);
  record("op-free-rig", "rigging.create", "0190freerig0001", Date.now() - 30_000);
  // The agent saved the model (the CLI asked the API for it); the rig is not saved.
  writeFileSync(join(ws5, "meshy_output", "0190freemodel01.glb"), Buffer.from("glTF-saved-copy"));

  // Meshy's userinfo before it says the plan: the account's claims, no `plan`.
  const userinfo = [];
  const runtime = createHostRuntime({ sessions: new Map([["sess-free", { header: { id: "sess-free", cwd: ws5, createdAt: 0 } }]]) }, {
    fetchImpl: async (url, init) => {
      userinfo.push([String(url), init.headers.authorization]);
      return Response.json({ sub: "user-9", name: "Ada Lovelace", email: "ada@example.com" });
    },
  });
  const route = (path) => runtime.routes.find(([p]) => p === path)[2];
  const data = await (await route("/api/meshy.tasks")(new Request("http://host/api/meshy.tasks?session=sess-free"))).json();
  const rows = Object.fromEntries(data.tasks.map((t) => [t.taskId, t]));
  const model = rows["0190freemodel01"];
  const rig = rows["0190freerig0001"];
  assert.deepEqual([model.resource, model.kind, model.withheld, model.model, model.thumbnail, model.localFile], ["image-to-3d", "model", true, false, "https://assets.meshy.ai/free.png", "meshy_output/0190freemodel01.glb"]);
  assert.deepEqual(model.formats, []);
  assert.deepEqual([rig.resource, rig.kind, rig.withheld, rig.localFile], ["rig", "model", true, null]);

  const fetched = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => { fetched.push(String(url)); throw new Error("nothing is fetched for a task without links"); };
  try {
    const saved = await route("/api/meshy.model")(new Request(`http://host/api/meshy.model?session=sess-free&file=${encodeURIComponent(model.localFile)}`));
    assert.equal(saved.status, 403);
    assert.deepEqual(withoutError(await saved.json()), { code: "links_withheld", taskId: "0190freemodel01", plan: null, unmetered: null });
    for (const [query, taskId] of [["resource=rig&task=0190freerig0001", "0190freerig0001"], ["resource=rig&task=0190freerig0001&variant=walking", "0190freerig0001"], ["resource=image-to-3d&task=0190freemodel01", "0190freemodel01"]]) {
      const res = await route("/api/meshy.model")(new Request(`http://host/api/meshy.model?${query}`));
      assert.equal(res.status, 403, query);
      const body = await res.json();
      assert.deepEqual(withoutError(body), { code: "links_withheld", taskId, plan: null, unmetered: null }, query);
      assert.doesNotMatch(body.error, /plan|upgrade/i, query);
    }
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.deepEqual(fetched, []);
  // The plan was asked of the sign-in's userinfo once, on its site (meshy.cn) with its token, and kept.
  assert.deepEqual(userinfo, [["https://api.meshy.cn/openapi/oauth/userinfo", "Bearer eyJhbGci.host-session.sig"]]);
  // Neither the plugin nor its reads asked the API for a file: that counts as a download.
  assert.ok(!calls().some((c) => /(^| )(download|-o)( |$)/.test(c.args ?? "")));
});

// What Meshy's userinfo answers in `planHost`: a body (200), a status, "network" or "timeout" (a
// read that fails), or null (404).
async function userinfoReply(answer) {
  if (answer === null) return new Response('{"error":"not_found"}', { status: 404 });
  if (answer === "network") throw new TypeError("fetch failed");
  if (answer === "timeout") throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
  if (typeof answer === "number") return new Response('{"error":"invalid_token"}', { status: answer });
  return Response.json(answer);
}

// A host whose CLI reads tasks sent without file links (`<id>` a model, an id with "-rig" a rig)
// and answers `download` with `download(args)`, saving the file named by -o when that succeeds, and
// `auth status --show-token --profile=<name>` with `profiles[name]` (signed out without one). Meshy's
// userinfo answers with `plan` (or what `plan(token, url, signal)` returns or resolves to, `signal`
// the request's), as `userinfoReply` takes it; `reads` lists what it was asked: `{ url, token }`.
// Its chat `name` saved a copy of the model, and `meshy(argv, signal)` runs the agent's `meshy` tool
// in it; its cache and the CLI calls it saw are its own.
function planHost(name, { plan = null, download = () => ({ ok: true, result: {} }), links = () => ({}), now, profiles = {} } = {}) {
  const ws = join(dir, `workspace-${name}`);
  const ops = join(ws, ".meshy", "sessions", name, "operations");
  mkdirSync(ops, { recursive: true });
  mkdirSync(join(ws, "meshy_output"), { recursive: true });
  const task = `0190-${name}-model`;
  const rig = `0190-${name}-rig`;
  writeFileSync(join(ops, "op-model.json"), JSON.stringify({
    schema_version: 1, operation_id: `op-${name}`, resource: "image-to-3d.create", state: "accepted", task_id: task, started_at: new Date(Date.now() - 60_000).toISOString(),
  }));
  writeFileSync(join(ws, "meshy_output", `${task}.glb`), Buffer.from("glTF-saved-copy"));
  const cache = join(dir, `cache-${name}`);
  const cli = [];
  const reads = [];
  const runtime = createHostRuntime({ sessions: new Map([[name, { header: { id: name, cwd: ws, createdAt: 0 } }]]) }, {
    modelCache: cache,
    ...(now ? { now } : {}),
    fetchImpl: async (url, init) => {
      const token = init.headers.authorization.replace(/^Bearer /, "");
      reads.push({ url: String(url), token });
      return userinfoReply(await (typeof plan === "function" ? plan(token, String(url), init.signal) : plan));
    },
    cliImpl: async (args, opts) => {
      cli.push({ args, workspace: opts?.workspace ?? null });
      if (args[0] === "auth" && args[1] === "status" && args.includes("--show-token")) {
        const named = args.find((a) => a.startsWith("--profile="))?.slice("--profile=".length);
        const profile = named === undefined ? undefined : profiles[named];
        return profile
          ? { ok: true, command: "auth.status", result: { authenticated: true, source: "file", profile: named, expires_at: null, ...profile } }
          : { ok: false, command: "auth.status", result: { authenticated: false }, error: { code: "auth", message: "No credentials found." } };
      }
      if (args[0] === "tasks") {
        const id = args[2];
        return { ok: true, result: { task: id.includes("-rig")
          ? { id, type: "rig", status: "SUCCEEDED", output: { rigged_character_glb_url: null, basic_animations: { walking_glb_url: null, running_glb_url: null } } }
          : { id, type: "image-to-3d", status: "SUCCEEDED", output: { model_urls: links(), thumbnail_url: "https://assets.meshy.ai/free.png" } } } };
      }
      if (args[0] === "download") {
        const out = await download(args);
        if (out.ok) writeFileSync(args[args.indexOf("-o") + 1], `glTF-${args.includes("--asset") ? args[args.indexOf("--asset") + 1] : "model"}`);
        return out;
      }
      return { ok: false, error: { message: `unexpected ${args.join(" ")}` } };
    },
  });
  const route = (path) => runtime.routes.find(([p]) => p === path)[2];
  return {
    task, rig, cache, cli, reads,
    bind: (taskId, profile) => runtime.taskStates.bind(taskId, profile),
    open: (query) => route("/api/meshy.model")(new Request(`http://host/api/meshy.model?${query}`)),
    access: (query = "") => route("/api/meshy.access")(new Request(`http://host/api/meshy.access${query}`)),
    meshy: (argv, signal) => runtime.tools.find((t) => t.name === "meshy").execute({ args: argv }, { callId: `call-${name}`, signal, agent: { session: { header: { id: name, cwd: ws } } } }),
    count: (verb) => cli.filter((c) => c.args[0] === verb).length,
    saved: `session=${name}&file=meshy_output/${task}.glb`,
  };
}

test("host: on a plan whose downloads are not counted, a model sent without links is downloaded once, kept, and opened by task, clip and saved copy", async () => {
  await signedIn();
  const host = planHost("unmetered", { plan: { sub: "user-9", plan: "pro" } });
  // Two previews at once share one download.
  const both = await Promise.all([host.open(`resource=image-to-3d&task=${host.task}`), host.open(`resource=image-to-3d&task=${host.task}`)]);
  for (const res of both) {
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "model/gltf-binary");
    assert.equal(await res.text(), "glTF-model");
  }
  // The next preview is the kept file.
  const again = await host.open(`resource=image-to-3d&task=${host.task}`);
  assert.equal(again.status, 200);
  assert.equal(await again.text(), "glTF-model");
  assert.equal(host.count("download"), 1);
  const [{ args, workspace }] = host.cli.filter((c) => c.args[0] === "download");
  assert.deepEqual(args, ["download", host.task, "-o", join(workspace, `${host.task}.glb`)]);
  assert.ok(workspace.startsWith(join(host.cache, ".part-")), "saved in a directory of its own, then moved into the cache");

  // A rig's clip is asked for by its key.
  const walking = await host.open(`resource=rig&task=${host.rig}&variant=walking`);
  assert.equal(walking.status, 200);
  assert.equal(await walking.text(), "glTF-basic_animations.walking_glb_url");
  const clip = host.cli.filter((c) => c.args[0] === "download")[1];
  assert.deepEqual(clip.args, ["download", host.rig, "-o", join(clip.workspace, `${host.rig}.walking.glb`), "--asset", "basic_animations.walking_glb_url"]);
  // A name that is no variant is never passed on.
  assert.equal((await host.open(`resource=rig&task=${host.rig}&variant=..%2Fx`)).status, 404);

  // The saved copy opens as it is.
  const saved = await host.open(host.saved);
  assert.equal(saved.status, 200);
  assert.equal(await saved.text(), "glTF-saved-copy");

  // One plan read served all of it, and only whole files are kept.
  assert.equal(host.reads.length, 1);
  assert.equal(host.count("download"), 2);
  assert.deepEqual(readdirSync(host.cache).sort(), [`${host.task}.glb`, `${host.rig}.walking.glb`]);
});

test("host: the cache keeps the newest 40 models and removes what a stopped download left a day ago", async () => {
  await signedIn();
  const host = planHost("cache-limit", { plan: { sub: "user-9", plan: "pro" } });
  mkdirSync(join(host.cache, ".part-left"), { recursive: true });
  utimesSync(join(host.cache, ".part-left"), new Date(Date.now() - 25 * 3600_000), new Date(Date.now() - 25 * 3600_000));
  const ids = Array.from({ length: 41 }, (_, i) => `0190-cache-${String(i).padStart(2, "0")}`);
  for (const id of ids) assert.equal((await host.open(`resource=image-to-3d&task=${id}`)).status, 200, id);
  const left = () => readdirSync(host.cache).sort();
  for (let i = 0; i < 100 && (left().length > 40 || left().includes(".part-left")); i++) await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(left(), ids.slice(1).map((id) => `${id}.glb`));
});

test("host: on a counted plan (free, starter) or an unknown one, a model sent without links is refused with that plan and nothing is downloaded", async () => {
  await signedIn();
  for (const [name, me, plan, unmetered, reads] of [
    ["metered-free", { sub: "user-9", plan: "free" }, "free", false, 1],
    ["metered-starter", { sub: "user-9", plan: "Starter" }, "starter", false, 1],
    // Userinfo before Meshy adds the plan claim: kept as unknown, not asked again on each preview.
    ["plan-unnamed", { sub: "user-9", email: "you@example.com" }, null, null, 1],
    // No such endpoint (404), or a credential it refuses (401 once a renewed token was tried, 403): the same.
    ["plan-missing", null, null, null, 1],
    ["plan-401", 401, null, null, 1],
    ["plan-403", 403, null, null, 1],
    // A read that failed is unknown too, and not kept: the network, a timeout, too many requests,
    // Meshy's own failure.
    ["plan-failed", "network", null, null, 3],
    ["plan-timeout", "timeout", null, null, 3],
    ["plan-429", 429, null, null, 3],
    ["plan-500", 500, null, null, 3],
    ["plan-503", 503, null, null, 3],
  ]) {
    const host = planHost(name, { plan: me });
    for (const [query, taskId] of [[`resource=image-to-3d&task=${host.task}`, host.task], [`resource=rig&task=${host.rig}&variant=walking`, host.rig], [host.saved, host.task]]) {
      const res = await host.open(query);
      assert.equal(res.status, 403, `${name} ${query}`);
      const body = await res.json();
      assert.deepEqual(withoutError(body), { code: "links_withheld", taskId, plan, unmetered }, `${name} ${query}`);
      if (unmetered === null) assert.doesNotMatch(body.error, /plan|upgrade/i);
    }
    assert.equal(host.count("download"), 0, name);
    assert.equal(host.reads.length, reads, name);
    assert.ok(!existsSync(host.cache), name);
  }
});

test("host: a download refused for the plan reads the plan again and is not tried again while it is kept; refused for the sign-in it asks for a new one; any other failure is plain", async () => {
  await signedIn();
  const credit = { ok: false, error: { code: "credit", message: "The account's plan does not download this file.", details: { code: "plan_upgrade_required" } } };
  const open = async (host) => {
    const res = await host.open(`resource=image-to-3d&task=${host.task}`);
    return [res.status, withoutError(await res.json())];
  };

  // The plan kept said downloads are not counted, and the plan read again says otherwise.
  let me = { sub: "user-9", plan: "pro" };
  let lapse = true;
  const lapsed = planHost("refused-lapsed", { plan: () => me, download: () => {
    if (!lapse) return { ok: true, result: {} };
    lapse = false;
    me = { sub: "user-9", plan: "starter" };
    return credit;
  } });
  assert.deepEqual(await open(lapsed), [403, { code: "links_withheld", taskId: lapsed.task, plan: "starter", unmetered: false }]);
  assert.deepEqual(await open(lapsed), [403, { code: "links_withheld", taskId: lapsed.task, plan: "starter", unmetered: false }]);
  assert.deepEqual([lapsed.reads.length, lapsed.count("download")], [2, 1]);
  // An upgrade right after is not held off: the recheck reads the plan anew, and the preview downloads.
  me = { sub: "user-9", plan: "pro" };
  const back = await lapsed.open(`resource=image-to-3d&task=${lapsed.task}&access=1`);
  assert.deepEqual(await back.json(), { available: true, plan: "pro", unmetered: true });
  const upgraded = await lapsed.open(`resource=image-to-3d&task=${lapsed.task}`);
  assert.equal(upgraded.status, 200);
  assert.equal(lapsed.count("download"), 2);
  rmSync(join(lapsed.cache, `${lapsed.task}.glb`));

  // The plan read again still says so: no plan is named, and no download is tried while it is kept.
  let clock = 1_800_000_000_000;
  const stale = planHost("refused-stale", { plan: { sub: "user-9", plan: "pro" }, download: () => credit, now: () => clock });
  const refused = [403, { code: "links_withheld", taskId: stale.task, plan: null, unmetered: false }];
  assert.deepEqual(await open(stale), refused);
  assert.deepEqual(await open(stale), refused);
  const check = await stale.open(`resource=image-to-3d&task=${stale.task}&access=1`);
  assert.deepEqual(await check.json(), { available: false, plan: null, unmetered: false });
  assert.deepEqual([stale.reads.length, stale.count("download")], [3, 1]);
  clock += 5 * 60_000;
  assert.deepEqual(await open(stale), refused);
  assert.equal(stale.count("download"), 2);

  // The sign-in may not download files: sign in again (legacy no-status auth and OAuth 403 login recovery).
  const auth = planHost("refused-auth", { plan: { sub: "user-9", plan: "pro" }, download: () => ({ ok: false, error: { code: "auth", message: "The login the task was read with may not download files; sign in again." } }) });
  assert.deepEqual(await open(auth), [403, { code: "download_auth", taskId: auth.task }]);
  const authScope = planHost("refused-auth-scope", { plan: { sub: "user-9", plan: "pro" }, download: () => ({ ok: false, error: { code: "auth", http_status: 403, message: "Missing asset:file:download", details: { code: "scope_not_granted" }, recovery: { action: "login" } } }) });
  assert.deepEqual(await open(authScope), [403, { code: "download_auth", taskId: authScope.task }]);

  // A 403 auth refusal that signing in again cannot fix (IP allowlist, restricted API key) stays the CLI's error.
  const authIp = planHost("refused-auth-ip", { plan: { sub: "user-9", plan: "pro" }, download: () => ({ ok: false, error: { code: "auth", http_status: 403, message: "IP address not authorized", details: { code: "ip_not_authorized" } } }) });
  const ipRes = await authIp.open(`resource=image-to-3d&task=${authIp.task}`);
  assert.equal(ipRes.status, 502);
  assert.equal((await ipRes.json()).error, "IP address not authorized");

  // A 403 content-moderation refusal (validation) stops immediately without retrying .3mf on a print task.
  const moderated = planHost("refused-moderated", { plan: { sub: "user-9", plan: "pro" }, download: () => ({ ok: false, error: { code: "validation", http_status: 403, message: "Content moderation withholds files", details: { code: "moderation_blocked" } } }) });
  const modRes = await moderated.open(`resource=print-multi-color&task=${moderated.task}`);
  assert.equal(modRes.status, 502);
  assert.equal((await modRes.json()).error, "Content moderation withholds files");
  assert.equal(moderated.count("download"), 1);

  // Anything else is a failure to try again.
  const network = planHost("refused-network", { plan: { sub: "user-9", plan: "pro" }, download: () => ({ ok: false, error: { code: "network", message: "the file host could not be reached" } }) });
  assert.deepEqual(await open(network), [502, {}]);
  const res = await network.open(`resource=image-to-3d&task=${network.task}`);
  assert.equal((await res.json()).error, "the file host could not be reached");
  assert.equal(network.count("download"), 2);

  for (const host of [lapsed, stale, auth, authScope, authIp, moderated, network]) assert.deepEqual(readdirSync(host.cache), [], "nothing is kept of a failed download");
});

test("host: returning from pricing reads the task and the plan anew; the access route answers the kept plan, and a fresh one when asked", async () => {
  await signedIn();
  let links = {};
  let me = null;
  let clock = 1_800_000_000_000;
  const host = planHost("access", { plan: () => me, links: () => links, now: () => clock });
  const check = async () => (await host.open(`resource=image-to-3d&task=${host.task}&access=1`)).json();
  // Userinfo without the plan claim yet: the plan is unknown, kept for hours rather than asked for again.
  me = { sub: "user-9" };
  const unknown = { plan: null, unmetered: null };
  assert.deepEqual(await (await host.access()).json(), unknown);
  clock += 2 * 3600_000;
  assert.deepEqual(await (await host.access()).json(), unknown);
  assert.equal(host.reads.length, 1);
  clock += 2 * 3600_000;
  assert.deepEqual(await (await host.access()).json(), unknown);
  assert.equal(host.reads.length, 2);

  // The recheck asks anew, an unknown plan kept or not.
  me = { sub: "user-9", plan: "free" };
  assert.deepEqual(await check(), { available: false, plan: "free", unmetered: false });
  me = { sub: "user-9", plan: "pro" };
  assert.deepEqual(await check(), { available: true, plan: "pro", unmetered: true });
  links = { glb: "https://assets.meshy.ai/model.glb" };
  assert.deepEqual(await check(), { available: true, plan: "pro", unmetered: true });
  assert.deepEqual([host.count("tasks"), host.reads.length, host.count("download")], [3, 5, 0]);

  me = { sub: "user-9", plan: "free" };
  assert.deepEqual(await (await host.access()).json(), { plan: "pro", unmetered: true });
  assert.equal(host.reads.length, 5);
  assert.deepEqual(await (await host.access("?fresh=1")).json(), { plan: "free", unmetered: false });
  assert.equal(host.reads.length, 6);
});

/** Resolves once `done()` holds, polling every 10ms; throws after about 5 seconds. */
const waitUntil = async (done, what) => {
  for (let i = 0; !done(); i++) {
    if (i > 500) throw new Error(`never: ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
};

test("host: the recheck on return from Meshy takes no plan read started before it, and what that read says is not kept after it", async () => {
  await signedIn();
  const replies = [];
  const host = planHost("plan-recheck", { plan: () => new Promise((resolve) => replies.push(resolve)) });
  // The page asked for the plan before the upgrade, and that read is still running.
  const before = host.access();
  await waitUntil(() => replies.length === 1, "the page's read");
  const recheck = host.open(`resource=image-to-3d&task=${host.task}&access=1`);
  await waitUntil(() => replies.length === 2, "the recheck's own read");
  replies[1]({ sub: "user-9", plan: "pro" });
  assert.deepEqual(await (await recheck).json(), { available: true, plan: "pro", unmetered: true });
  // The earlier read ends with the plan from before the upgrade: its own caller gets it, and the
  // plan kept is the recheck's.
  replies[0]({ sub: "user-9", plan: "free" });
  assert.deepEqual(await (await before).json(), { plan: "free", unmetered: false });
  assert.deepEqual(await (await host.access()).json(), { plan: "pro", unmetered: true });
  assert.equal(host.reads.length, 2);
});

test("host: an agent's download stopped while a preview waits for the same plan read stops that call alone: the read goes on, and the preview opens", async () => {
  await signedIn();
  const replies = [];
  // Userinfo answers when told to, and stops as a real fetch does when its request's signal does.
  const host = planHost("plan-shared", { plan: (_token, _url, signal) => new Promise((resolve, reject) => {
    replies.push(resolve);
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  }) });
  const stop = new AbortController();
  const download = host.meshy(["download", host.task, "-o", "meshy_output/agent.glb"], stop.signal);
  download.catch(() => {});
  await waitUntil(() => host.reads.length === 1, "the agent's plan read");
  // The viewer opens the same task with the same sign-in, so it waits for the same read.
  const preview = host.open(`resource=image-to-3d&task=${host.task}`);
  await waitUntil(() => host.count("tasks") === 2, "the preview's task read");
  await new Promise((r) => setTimeout(r, 20));
  stop.abort();
  await assert.rejects(download, { name: "AbortError" });
  replies[0]({ sub: "user-9", plan: "pro" });
  const res = await preview;
  assert.equal(res.status, 200);
  assert.equal(await res.text(), "glTF-model");
  // One plan read, and the one download is the preview's.
  assert.equal(host.reads.length, 1);
  assert.equal(host.count("download"), 1);
});

test("host: the plan is read from the sign-in's own site with its own token: meshy.cn or meshy.ai, a browser sign-in or an API key", async () => {
  const pro = { sub: "user-9", plan: "pro" };
  try {
    for (const [who, url, token, reply, plan] of [
      // A China-site browser sign-in (base_url https://api.meshy.cn/openapi/v2).
      [undefined, "https://api.meshy.cn/openapi/oauth/userinfo", "eyJhbGci.host-session.sig", pro, { plan: "pro", unmetered: true }],
      // The same account on the global site.
      ["a-global", "https://api.meshy.ai/openapi/oauth/userinfo", "eyJhbGci.host-session.sig", pro, { plan: "pro", unmetered: true }],
      // An API key, which userinfo refuses until Meshy takes one there: unknown, and kept.
      ["key-1", "https://api.meshy.cn/openapi/oauth/userinfo", "msy_key_one", 401, { plan: null, unmetered: null }],
    ]) {
      await signedIn(who);
      const host = planHost(`site-${who ?? "cn"}`, { plan: reply });
      assert.deepEqual(await (await host.access()).json(), plan, who);
      assert.deepEqual(await (await host.access()).json(), plan, who);
      assert.deepEqual(host.reads, [{ url, token }], who);
    }
  } finally {
    await signedIn();
  }
});

test("host: a plan read the API refuses (401) waits for the renewal and is read once more with a renewed token; refused again, it is unknown and kept", async () => {
  await signedIn();
  const renewed = join(dir, "renewed");
  try {
    // The token was replaced meanwhile (a renewal stored a new one): the read is tried once more with it.
    const host = planHost("plan-renewed", { plan: (token) => {
      if (token !== "eyJhbGci.host-session.sig") return { sub: "user-9", plan: "pro" };
      writeFileSync(renewed, "");
      return 401;
    } });
    assert.deepEqual(await (await host.access()).json(), { plan: "pro", unmetered: true });
    assert.deepEqual(host.reads.map((r) => r.token), ["eyJhbGci.host-session.sig", "eyJhbGci.renewed.sig"]);
  } finally {
    rmSync(renewed, { force: true });
    await refreshSession();
  }
  // No other token after the session is read again: the refusal stands, unknown and kept for hours.
  let clock = 1_800_000_000_000;
  const refused = planHost("plan-refused", { plan: 401, now: () => clock });
  const unknown = { plan: null, unmetered: null };
  assert.deepEqual(await (await refused.access()).json(), unknown);
  clock += 2 * 3600_000;
  assert.deepEqual(await (await refused.access()).json(), unknown);
  assert.equal(refused.reads.length, 1);
  clock += 2 * 3600_000;
  assert.deepEqual(await (await refused.access()).json(), unknown);
  assert.equal(refused.reads.length, 2);
  // A 403 is not tried again with another token: one read, kept.
  const forbidden = planHost("plan-forbidden", { plan: 403 });
  assert.deepEqual(await (await forbidden.access()).json(), unknown);
  assert.deepEqual(await (await forbidden.access()).json(), unknown);
  assert.equal(forbidden.reads.length, 1);
});

test("host: with the sign-in's token expired and still so after the renewal, a plan read asks nothing and keeps nothing", async () => {
  const expiresAt = join(dir, "expires-at");
  const refusedRenewal = join(dir, "balance-refused");
  try {
    // The session holds a token past its expiry, and the renewal (the balance read) is refused.
    writeFileSync(expiresAt, String(Date.now() - 1000));
    writeFileSync(refusedRenewal, "");
    await signedIn();
    const host = planHost("plan-expired", { plan: { sub: "user-9", plan: "pro" } });
    const unknown = { plan: null, unmetered: null };
    assert.deepEqual(await (await host.access()).json(), unknown);
    assert.deepEqual(await (await host.access()).json(), unknown);
    // The expired token is never sent, and neither is the credentials file's.
    assert.deepEqual(host.reads, []);
    assert.equal(host.count("auth"), 0);
    // Not kept: once the login is renewed, the next read asks at once.
    rmSync(refusedRenewal);
    rmSync(expiresAt);
    await refreshSession();
    assert.deepEqual(await (await host.access()).json(), { plan: "pro", unmetered: true });
    assert.deepEqual(host.reads, [{ url: "https://api.meshy.cn/openapi/oauth/userinfo", token: "eyJhbGci.host-session.sig" }]);
  } finally {
    for (const f of [expiresAt, refusedRenewal]) rmSync(f, { force: true });
    await refreshSession();
  }
});

test("host: a task bound to a stored profile takes that profile's plan, read with the token and site the credentials file holds for it", async () => {
  await signedIn();
  const host = planHost("plan-profile", {
    profiles: { "print team": { kind: "api_key", token: "msy_print_team", base_url: "https://api.meshy.ai/openapi/v2" } },
    plan: (token) => token === "msy_print_team" ? { sub: "user-p", plan: "studio" } : { sub: "user-9", plan: "free" },
  });
  host.bind(host.task, "print team");
  const access = async (taskId) => (await host.open(`resource=image-to-3d&task=${taskId}&access=1`)).json();
  // The profile's plan, on its own site; the active sign-in's for a task bound to none.
  assert.deepEqual(await access(host.task), { available: true, plan: "studio", unmetered: true });
  assert.deepEqual(await access(host.rig), { available: false, plan: "free", unmetered: false });
  assert.deepEqual(host.reads, [
    { url: "https://api.meshy.ai/openapi/oauth/userinfo", token: "msy_print_team" },
    { url: "https://api.meshy.cn/openapi/oauth/userinfo", token: "eyJhbGci.host-session.sig" },
  ]);
  assert.deepEqual(host.cli.filter((c) => c.args[0] === "auth").map((c) => c.args), [["auth", "status", "--show-token", "--profile=print team"]]);

  // A profile with no credential to read with (signed out, or its token expired): unknown, and read again next time.
  host.bind(`${host.task}-gone`, "gone");
  const opened = async () => {
    const res = await host.open(`resource=image-to-3d&task=${host.task}-gone`);
    return [res.status, withoutError(await res.json())];
  };
  const unknown = [403, { code: "links_withheld", taskId: `${host.task}-gone`, plan: null, unmetered: null }];
  assert.deepEqual(await opened(), unknown);
  assert.deepEqual(await opened(), unknown);
  assert.equal(host.cli.filter((c) => c.args.includes("--profile=gone")).length, 4, "its tasks get and its auth status, twice");
  assert.equal(host.reads.length, 2, "nothing is asked of userinfo without a credential");
  assert.equal(host.count("download"), 0);
});

test("host: rows that cannot be read or never finished are stale, and a 404 is not read again", async () => {
  const ws2 = join(dir, "workspace-stale");
  mkdirSync(join(ws2, ".meshy", "operations"), { recursive: true });
  const record = (id, taskId, startedAt, extra = {}) => writeFileSync(join(ws2, ".meshy", "operations", `${id}.json`), JSON.stringify({
    schema_version: 1, operation_id: id, resource: "text-to-3d", state: "accepted", task_id: taskId, started_at: new Date(startedAt).toISOString(), ...extra,
  }));
  const now = Date.now();
  record("op-ok", "0190chest99999", now - 60_000, { api_origin: "https://api.meshy.ai" });
  record("op-404", "0190missing123", now - 50_000, { api_origin: "https://api.meshy.ai" });
  record("op-elsewhere", "0190remote1234", now - 40_000, { api_origin: "https://api.other.example" });
  record("op-old", "0190running123", now - 30 * 3600_000);

  // The live session's header wins over the stored one.
  const ctx = {
    sessions: { get: (id) => (id === "sess-2" ? { header: { id, cwd: ws2, createdAt: 0 } } : undefined) },
    sessionPersistence: { stat: async () => ({ header: { id: "sess-2", cwd: ws, createdAt: 0 } }) },
  };
  assert.deepEqual(await resolveSession(ctx, "sess-2"), { cwd: ws2, createdAt: 0 });
  const runtime = createHostRuntime(ctx, { currentOrigin: () => "https://api.meshy.ai" });
  const handle = runtime.routes.find(([p]) => p === "/api/meshy.tasks")[2];
  const read = async () => {
    const data = await (await handle(new Request("http://host/api/meshy.tasks?session=sess-2"))).json();
    return Object.fromEntries(data.tasks.map((t) => [t.id, t]));
  };

  const rows = await read();
  assert.equal(rows["op-ok"].status, "SUCCEEDED");
  assert.equal(rows["op-ok"].stale, undefined);
  for (const id of ["op-404", "op-elsewhere", "op-old"]) {
    assert.equal(rows[id].stale, true, id);
    assert.equal(rows[id].status, null, id);
    assert.equal(rows[id].progress, null, id);
  }
  assert.match(rows["op-404"].readError, /404/);
  assert.match(rows["op-elsewhere"].readError, /another Meshy API/);

  const gets = () => calls().filter((c) => c.args.startsWith("tasks get ")).map((c) => c.args.split(" ")[2]);
  assert.ok(!gets().includes("0190remote1234"), "a task from another API origin is never read");
  const missingReads = gets().filter((id) => id === "0190missing123").length;
  assert.equal(missingReads, 1);
  await read();
  assert.equal(gets().filter((id) => id === "0190missing123").length, missingReads, "a 404 is cached like a finished task");
});

test("host: a task the native tool submitted with a stored profile is read with it, on its own site, in the Studio and its first model preview, under a browser sign-in", async () => {
  const ws3 = join(dir, "workspace-profile");
  mkdirSync(join(ws3, ".meshy", "operations"), { recursive: true });
  const FIGURE = "0190figure00001";
  const CHEST = "0190chest77777";
  const CN = "0190cnsite0001";
  const REVOKED = "0190revoked001";
  const CN_REVOKED = "0190cnmissing1";
  const now = Date.now();
  for (const [id, resource, taskId, age, origin] of [
    ["op-figure", "creative-lab.figure.build.create", FIGURE, 20_000],
    ["op-chest", "text-to-3d.create", CHEST, 30_000],
    ["op-cn", "text-to-3d.create", CN, 40_000, "https://api.meshy.cn"],
    ["op-revoked", "text-to-3d.create", REVOKED, 50_000, "https://api.meshy.ai"],
    ["op-cn-revoked", "text-to-3d.create", CN_REVOKED, 60_000, "https://api.meshy.cn"],
  ]) {
    writeFileSync(join(ws3, ".meshy", "operations", `${id}.json`), JSON.stringify({ schema_version: 1, operation_id: id, resource, state: "accepted", task_id: taskId, started_at: new Date(now - age).toISOString(), ...(origin ? { api_origin: origin } : {}) }));
  }
  // A profile written into the workspace's task index chooses nothing: only the host's binding does.
  writeFileSync(join(ws3, ".meshy", "dsh-assets.json"), JSON.stringify({ [CHEST]: { resource: "text-to-3d", kind: "model", title: "chest", files: [], createdAt: now, profile: "print team" } }));
  const ctx = {
    sessions: { get: (id) => (id === "sess-3" ? { header: { id, cwd: ws3, createdAt: 0 } } : undefined) },
    approval: { request: async () => "allowed-once" },
  };
  // Signed in through the browser, so reads are kept.
  await signedIn();
  const runtime = createHostRuntime(ctx, { currentOrigin: () => "https://api.meshy.ai" });
  // What the native tool binds when its create names a profile (see tools.test.mjs).
  for (const [taskId, profile] of [[CN, "cn team"], [REVOKED, "revoked"], [CN_REVOKED, "revoked"]]) runtime.taskStates.bind(taskId, profile);
  const handle = runtime.routes.find(([p]) => p === "/api/meshy.tasks")[2];
  const read = async () => {
    const data = await (await handle(new Request("http://host/api/meshy.tasks?session=sess-3"))).json();
    return Object.fromEntries(data.tasks.map((t) => [t.id, t]));
  };
  const reads = (args) => calls().filter((c) => c.args === `${args} --format json --no-update-check`).length;
  const named = `creative-lab figure build get ${FIGURE} --profile=print team`;

  // Before the native tool submits the figure with its profile, the active (browser) sign-in
  // cannot read it.
  assert.equal((await read())["op-figure"].stale, true);
  const meshyTool = runtime.tools.find((t) => t.name === "meshy");
  const submitted = await meshyTool.execute({ args: ["creative-lab", "figure", "build", "create", "--input-task-id", "0190chest77777", "--profile", "print team"], title: "fox figure" }, { callId: "call-1", agent: { session: { header: { id: "sess-3", cwd: ws3 } } } });
  assert.equal(submitted.envelope?.result?.submission?.task_id, FIGURE);
  assert.equal(runtime.taskStates.profileOf(FIGURE), "print team");
  const rows = await read();
  assert.equal(rows["op-figure"].status, "SUCCEEDED", "a failed read without the profile is not answered for the one with it");
  assert.equal(rows["op-figure"].stale, undefined);
  assert.equal(rows["op-figure"].model, true);
  assert.equal(rows["op-chest"].status, "SUCCEEDED");
  assert.equal(reads(named), 1);
  assert.equal(reads(`tasks get ${CHEST}`), 1, "a task submitted without a profile is read with the active one");
  assert.equal(reads(`tasks get ${CHEST} --profile=print team`), 0, "the index's profile is not used");

  // A profile on another site reads its task there; the active sign-in's site does not stop it.
  // Bound tasks are read again on each of the two Studio reads above.
  assert.equal(rows["op-cn"].status, "SUCCEEDED");
  assert.equal(reads(`tasks get ${CN} --profile=cn team`), 2);
  // A profile that no longer reads its task (a revoked key) gives way to what the active sign-in
  // reads of it; a task on another site is not there (404), so the profile's failure stands.
  assert.equal(rows["op-revoked"].status, "SUCCEEDED");
  assert.equal(reads(`tasks get ${REVOKED}`), 2);
  assert.equal(rows["op-cn-revoked"].stale, true);
  assert.match(rows["op-cn-revoked"].readError, /no longer accepted/);
  assert.equal(reads(`tasks get ${CN_REVOKED}`), 2);

  // A later read without the profile, such as the model route's, reads the figure the same way.
  const state = await runtime.taskStates.get("creative-lab.figure.build", FIGURE, { fresh: true });
  assert.equal(state.view?.glb, "https://assets.meshy.ai/figure.glb");
  assert.equal(reads(named), 2);
  // So does a library preview of a task whose key was revoked: the active sign-in still reads it.
  assert.equal((await runtime.taskStates.get("text-to-3d", REVOKED, { fresh: true })).view?.status, "SUCCEEDED");
  assert.equal(reads(`tasks get ${REVOKED}`), 3);

  // The model route of a fresh host reads a bound figure on its first preview, before any Studio read.
  const fresh = createHostRuntime(ctx, { currentOrigin: () => "https://api.meshy.ai" });
  fresh.taskStates.bind(FIGURE, "print team");
  const model = fresh.routes.find(([p]) => p === "/api/meshy.model")[2];
  const realFetch = globalThis.fetch;
  const fetched = [];
  globalThis.fetch = async (url) => { fetched.push(String(url)); return new Response(new Uint8Array([103, 108, 84, 70]), { headers: { "content-length": "4" } }); };
  try {
    const res = await model(new Request(`http://host/api/meshy.model?resource=creative-lab.figure.build&task=${FIGURE}`));
    assert.equal(res.status, 200);
    assert.deepEqual(fetched, ["https://assets.meshy.ai/figure.glb"]);
    assert.equal(reads(named), 3);
    // With that read warm, the profile stops reading the figure (removed, or signed in elsewhere):
    // the next preview reads it again and serves nothing.
    writeFileSync(join(dir, "print-team-gone"), "");
    const gone = await model(new Request(`http://host/api/meshy.model?resource=creative-lab.figure.build&task=${FIGURE}`));
    assert.equal(gone.status, 404);
    assert.equal(reads(named), 4);
    assert.deepEqual(fetched, ["https://assets.meshy.ai/figure.glb"]);
  } finally {
    globalThis.fetch = realFetch;
    rmSync(join(dir, "print-team-gone"), { force: true });
  }
});

test("host: a create --wait stopped after Meshy took it binds its task from the result the CLI printed on its way out", { skip: process.platform === "win32" }, async () => {
  const ws4 = join(dir, "workspace-stop");
  mkdirSync(ws4, { recursive: true });
  await signedIn();
  const ctx = {
    sessions: { get: (id) => (id === "sess-4" ? { header: { id, cwd: ws4, createdAt: 0 } } : undefined) },
    approval: { request: async () => "allowed-once" },
  };
  const runtime = createHostRuntime(ctx, { currentOrigin: () => "https://api.meshy.ai" });
  const meshyTool = runtime.tools.find((t) => t.name === "meshy");
  const ac = new AbortController();
  const call = meshyTool.execute(
    { args: ["creative-lab", "figure", "build", "create", "--input-task-id", "0190chest77777", "--wait", "--profile", "print team"], title: "fox figure" },
    { callId: "call-stop", signal: ac.signal, meshyWait: true, agent: { session: { header: { id: "sess-4", cwd: ws4 } } } },
  );
  try {
    for (let i = 0; i < 250 && !calls().some((c) => c.args === "wait-ready"); i++) await new Promise((r) => setTimeout(r, 20));
    assert.ok(calls().some((c) => c.args === "wait-ready"), "the fake CLI started waiting");
  } finally {
    // Stopped and waited for whatever happened above, so a failure never leaves the fake CLI
    // running or the call's rejection unhandled.
    ac.abort();
    await call.catch(() => {});
  }
  await assert.rejects(call, { name: "AbortError" });
  assert.equal(runtime.taskStates.profileOf("0190waitfig001"), "print team");
});

test("host: strict Cordis proxy throws on un-injected direct property access and host safely uses ctx.get()", async () => {
  const makeStrictCtx = (services, injected = new Set()) =>
    new Proxy(
      {
        get: (name) => services[name],
      },
      {
        get(target, prop, receiver) {
          if (prop === "get" || typeof prop === "symbol") return Reflect.get(target, prop, receiver);
          if (injected.has(prop)) return services[prop];
          throw new Error(`cannot get property "${String(prop)}" without inject`);
        },
      },
    );

  // 1. registerCompose with inner proxy that only injects systemPrompt (not tools) + root proxy without tools
  let registeredSection = null;
  const spService = { section: (spec) => { registeredSection = spec; } };
  const innerNoTools = makeStrictCtx({ systemPrompt: spService }, new Set(["systemPrompt"]));
  const rootNoTools = makeStrictCtx({});
  registerCompose(innerNoTools, rootNoTools);
  assert.ok(registeredSection);
  const textNoTools = registeredSection.text({});
  assert.match(textNoTools, /## Meshy 3D Creation/);
  assert.ok(!textNoTools.includes("canvas_write"));

  // 2. registerCompose with tools provided on root proxy via ctx.get('tools')
  const toolsService = {
    definitions: () => [{ name: "meshy" }, { name: "canvas_write" }],
  };
  const rootWithTools = makeStrictCtx({ tools: toolsService });
  registerCompose(innerNoTools, rootWithTools);
  const textWithCanvas = registeredSection.text({ scope: "s", toolSet: {} });
  assert.match(textWithCanvas, /canvas_write/);

  // 3. resolveSession with strict proxy: neither sessions nor sessionPersistence present (must not throw)
  assert.equal(await resolveSession(makeStrictCtx({}), "unknown-sess"), null);

  // 4. resolveSession with strict proxy: only sessionPersistence.stat present
  const persistOnly = makeStrictCtx({
    sessionPersistence: {
      stat: async (id) => (id === "persisted-1" ? { header: { id, cwd: ws, createdAt: 1700000000000 } } : null),
    },
  });
  const resolved = await resolveSession(persistOnly, "persisted-1");
  assert.deepEqual(resolved, { cwd: ws, createdAt: 1700000000000 });

  // 5. Paid tool with strict proxy missing approval service fails closed cleanly instead of throwing Proxy error
  const runtime = createHostRuntime(makeStrictCtx({}));
  const meshyTool = runtime.tools.find((t) => t.name === "meshy");
  await assert.rejects(
    () => meshyTool.execute({ args: ["make", "a wooden chair"] }, execution),
    /Approval is unavailable/,
  );
});

test("host: releasing the connection closes open event responses before the browser disconnects", async () => {
  const cleanups = [];
  let stream;
  const ctx = {
    // Only activate connection effects. No session refresh for this route test.
    effect: (fn, label) => { if (label !== "meshy-dsh: session refresh") cleanups.push(fn()); },
    inject: ([key], fn) => { if (key === "connection") fn(ctx); },
    connection: { fetch: { register(route) {
      if (route.path === "/api/meshy.events") stream = route.fetch;
      return () => {};
    } } },
  };
  apply(ctx);
  const request = new Request("http://host/api/meshy.events?session=s");
  const reader = (await stream(request)).body.getReader();
  await reader.read();
  for (const cleanup of cleanups.reverse()) cleanup();
  const end = await Promise.race([reader.read(), new Promise(resolve => setTimeout(resolve, 200))]);
  await reader.cancel();
  assert.equal(end?.done, true);
});

test("host: unloading the plugin stops its session read and its sign-in, and nothing starts one afterwards", async () => {
  const cleanups = [];
  const ctx = { effect: (execute) => { cleanups.push(execute()); }, provide: () => {}, inject: () => {} };
  const statusReads = () => calls().filter((c) => c.args.startsWith("auth status --show-token")).length;
  const logins = () => calls().filter((c) => c.args.startsWith("auth login --region global")).length;
  writeFileSync(join(dir, "slow-status"), "");
  writeFileSync(hold, "");
  try {
    const before = statusReads();
    apply(ctx);
    for (let i = 0; i < 50 && statusReads() === before; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(statusReads(), before + 1, "the load starts a read");
    await signIn("global");
    const loginsBefore = logins();
    cleanups[0]();
    await new Promise((r) => setTimeout(r, 1200));
    assert.ok(!calls().some((c) => c.args === "status-replied"), "the read in flight is stopped");
    await refreshSession();
    assert.equal(statusReads(), before + 1, "no read after unload");
    // Loaded again, a sign-in starts afresh: the one that was waiting ended with the unload.
    apply(ctx);
    void signIn("global").catch(() => {});
    for (let i = 0; i < 100 && logins() === loginsBefore; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(logins(), loginsBefore + 1);
  } finally {
    // Unload the second load too, which ends its sign-in, before the fixture goes.
    cleanups[1]?.();
    rmSync(join(dir, "slow-status"), { force: true });
    rmSync(hold, { force: true });
    // Leave the module loaded for any test after this one.
    apply({ effect: (execute) => { execute(); }, provide: () => {}, inject: () => {} });
  }
});

test("host: unloading the plugin stops a status-page read in flight, and no balance read follows", async () => {
  const cleanups = [];
  const ctx = { effect: (execute) => { cleanups.push(execute()); }, provide: () => {}, inject: () => {} };
  const reads = (prefix) => calls().filter((c) => c.args.startsWith(prefix)).length;
  writeFileSync(join(dir, "slow-auth-status"), "");
  try {
    apply(ctx);
    const balances = reads("balance get");
    const statusReads = reads("auth status --format");
    const page = status().catch((err) => err);
    for (let i = 0; i < 100 && reads("auth status --format") === statusReads; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(reads("auth status --format"), statusReads + 1, "the status page started its read");
    cleanups[0]();
    await page;
    await new Promise((r) => setTimeout(r, 1000));
    assert.ok(!calls().some((c) => c.args === "auth-status-replied"), "the read in flight is stopped");
    assert.equal(reads("balance get"), balances, "no balance read after unload");
  } finally {
    rmSync(join(dir, "slow-auth-status"), { force: true });
    apply({ effect: (execute) => { execute(); }, provide: () => {}, inject: () => {} });
  }
});

test("host: unloading the plugin stops the status page's version check and the service's balance read in flight", async () => {
  const reads = (prefix) => calls().filter((c) => c.args.startsWith(prefix)).length;
  const until = async (cond) => { for (let i = 0; i < 100 && !cond(); i++) await new Promise((r) => setTimeout(r, 10)); };
  // The version check: unloaded while it runs, it stops and no `auth status` follows.
  {
    const cleanups = [];
    apply({ effect: (execute) => { cleanups.push(execute()); }, provide: () => {}, inject: () => {} });
    writeFileSync(join(dir, "slow-version"), "");
    try {
      const versions = reads("--version");
      const statusReads = reads("auth status --format");
      const page = status().catch((err) => err);
      await until(() => reads("--version") > versions);
      assert.equal(reads("--version"), versions + 1, "the version check started");
      cleanups[0]();
      await page;
      await new Promise((r) => setTimeout(r, 1000));
      assert.ok(!calls().some((c) => c.args === "version-replied"), "the version check in flight is stopped");
      assert.equal(reads("auth status --format"), statusReads, "nothing follows it");
    } finally {
      rmSync(join(dir, "slow-version"), { force: true });
    }
  }
  // The Cordis service's status read takes the plugin's signal by default: its balance read stops.
  {
    const cleanups = [];
    const provided = {};
    apply({ effect: (execute) => { cleanups.push(execute()); }, provide: (key, value) => { provided[key] = value; }, inject: () => {} });
    writeFileSync(join(dir, "slow-balance"), "");
    try {
      const balances = reads("balance get");
      const read = provided.meshy.status().catch((err) => err);
      await until(() => reads("balance get") > balances);
      assert.equal(reads("balance get"), balances + 1, "the balance read started");
      cleanups[0]();
      await read;
      await new Promise((r) => setTimeout(r, 1000));
      assert.ok(!calls().some((c) => c.args === "balance-replied"), "the balance read in flight is stopped");
    } finally {
      rmSync(join(dir, "slow-balance"), { force: true });
      apply({ effect: (execute) => { execute(); }, provide: () => {}, inject: () => {} });
    }
  }
});

test("host: a Showcase model is asked by its work and model ids, one not listed is refused, and switching cancels the download under way", async () => {
  const model = createHostRuntime({}).routes.find(([p]) => p === "/api/meshy.model")[2];
  const realFetch = globalThis.fetch;
  const asked = [];
  // The CDN answers with a body that keeps coming, as a 140 MB model would.
  globalThis.fetch = async (url, init) => {
    asked.push({ url: String(url), signal: init.signal });
    return new Response(new ReadableStream({ pull: () => new Promise(() => {}) }), { headers: { "content-length": "142078460" } });
  };
  try {
    const ask = (query, signal) => model(new Request(`http://host/api/meshy.model?${query}`, { signal }));
    for (const query of ["work=oldWoman&variant=sad", "work=oldWoman&variant=__proto__", "work=oldWoman&variant=", "work=gildedOwl&variant=nu", "work=iceQueen&variant=full"]) {
      assert.equal((await ask(query)).status, 404, query);
    }
    assert.deepEqual(asked, [], "nothing is fetched for a model not listed");

    const first = new AbortController();
    const nu = await ask("work=oldWoman&variant=nu&site=global", first.signal);
    assert.equal(nu.status, 200);
    assert.equal(nu.headers.get("x-model-size"), "142078460");
    // The page switches to another mood: it lets go of the first request, and the host stops that download.
    first.abort();
    const ai = await ask("work=oldWoman&variant=ai&site=cn", new AbortController().signal);
    assert.equal(ai.status, 200);
    assert.deepEqual(asked.map((a) => a.url), [
      "https://cdn.meshy.ai/meshy-connectors/dsh/works/old-woman/model-nu.glb",
      "https://cdn.meshy.cn/meshy-connectors/dsh/works/old-woman/model-ai.glb",
    ]);
    assert.equal(asked[0].signal.aborted, true, "the first mood's download is cancelled");
    assert.equal(asked[1].signal.aborted, false, "the one switched to goes on");
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("uploads: sniffVideo tells MP4, MOV and AVI by their bytes, and nothing else", async () => {
  const { sniffVideo, sniffImage } = await import("../lib/uploads.js");
  const box = (type, rest = "") => Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from(type + rest, "latin1"), Buffer.alloc(24, 1)]);
  assert.equal(sniffVideo(box("ftyp", "isom")), "mp4");
  assert.equal(sniffVideo(box("ftyp", "mp42")), "mp4");
  assert.equal(sniffVideo(box("ftyp", "qt  ")), "mov");
  // A QuickTime movie written without a file type box starts with another atom.
  for (const atom of ["moov", "mdat", "wide", "free", "skip"]) assert.equal(sniffVideo(box(atom)), "mov", atom);
  assert.equal(sniffVideo(Buffer.concat([Buffer.from("RIFF", "latin1"), Buffer.alloc(4, 1), Buffer.from("AVI LIST", "latin1"), Buffer.alloc(8, 1)])), "avi");
  // HEIF and AVIF stills share the box layout but are pictures.
  for (const brand of ["heic", "heix", "mif1", "msf1", "avif", "avis"]) assert.equal(sniffVideo(box("ftyp", brand)), null, brand);
  // Any other file type brand passes as MP4 (M4A audio, 3GP and the like): Meshy measures the file
  // at create and refuses one it cannot read before charging.
  assert.equal(sniffVideo(box("ftyp", "M4A ")), "mp4");
  assert.equal(sniffVideo(box("ftyp", "3gp4")), "mp4");
  // Pictures, a WebP's RIFF among them, text and a buffer too short to tell are not videos.
  const webp = Buffer.concat([Buffer.from("RIFF", "latin1"), Buffer.alloc(4, 1), Buffer.from("WEBPVP8 ", "latin1"), Buffer.alloc(8, 1)]);
  assert.equal(sniffImage(webp), "webp");
  assert.equal(sniffVideo(webp), null);
  assert.equal(sniffVideo(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 7)])), null);
  assert.equal(sniffVideo(Buffer.from("not a video at all")), null);
  assert.equal(sniffVideo(Buffer.from([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70])), null);
});

test("host: run() keeps stdout envelope clean while forwarding stderr JSON progress lines", async () => {
  const { run } = await import("../lib/index.js");
  const stderrLines = [];
  const script = [
    'process.stderr.write(\'{"event":"accepted","task_id":"0190test0001"}\\n\');',
    'process.stderr.write(\'{"event":"status","task_id":"0190test0001","status":"SUCCEEDED"}\\n\');',
    'process.stdout.write(JSON.stringify({ schema_version: "meshy.cli/v2", ok: true, result: { task_id: "0190test0001" } }) + "\\n");',
  ].join("");
  const out = await run(process.execPath, ["-e", script], 15_000, process.env, undefined, {
    onStderrLine: (line) => stderrLines.push(line),
  });
  assert.equal(out.code, 0);
  assert.equal(out.timedOut, false);
  assert.deepEqual(JSON.parse(out.stdout), { schema_version: "meshy.cli/v2", ok: true, result: { task_id: "0190test0001" } });
  assert.deepEqual(stderrLines, [
    '{"event":"accepted","task_id":"0190test0001"}',
    '{"event":"status","task_id":"0190test0001","status":"SUCCEEDED"}',
  ]);
});

test("host: readCli does not retry or refresh session on a 403 classified as auth", async () => {
  await signedIn();
  const beforeCalls = calls().length;
  let listCalls = 0;
  const runtime = createHostRuntime({ sessions: new Map() }, {
    cliImpl: async (args) => {
      if (args[0] === "tasks" && args[1] === "list") {
        listCalls++;
        return { ok: false, error: { code: "auth", http_status: 403, message: "Missing task:task:read", details: { code: "scope_not_granted" } } };
      }
      return { ok: true, result: {} };
    },
  });
  await assert.rejects(() => runtime.library.list({ limit: 5, refresh: true }), (err) => err.statusCode === 502 && /Missing task:task:read/.test(err.message));
  assert.equal(listCalls, 1, "403 auth is not retried as an expired token");
  assert.equal(calls().length, beforeCalls, "403 auth does not trigger refreshSession");
});
