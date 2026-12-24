// Adaptive system-prompt section (`meshy:compose`): run Meshy through the native `meshy` tool
// (the Meshy CLI's own arguments, which the Meshy skills teach), and take advantage of canvas or
// genui tools only when they are already installed in the current session.

const GENUI_PATTERNS = [/^genui/, /^dsh_genui/, /^render_ui$/, /^show_widget$/]

function getService(ctx, name) {
  if (!ctx || typeof ctx !== 'object') return undefined
  if (typeof ctx.get === 'function') return ctx.get(name)
  return ctx[name]
}

function visibleToolNames(ctx, fallbackCtx, scope, toolSet) {
  const tools = getService(ctx, 'tools') ?? getService(fallbackCtx, 'tools')
  if (!tools) return null
  if (typeof tools.definitions === 'function') {
    try {
      const defs = tools.definitions(scope, toolSet)
      if (Array.isArray(defs)) return new Set(defs.map((d) => d?.name).filter(Boolean))
    } catch {
      // Fall through to schemas/get inspection.
    }
  }
  if (typeof tools.schemas === 'function') {
    try {
      const schemas = tools.schemas(scope, toolSet)
      if (Array.isArray(schemas)) return new Set(schemas.map((s) => s?.name).filter(Boolean))
    } catch {
      // Fall through to per-name lookup.
    }
  }
  if (typeof tools.get === 'function') {
    const probes = [
      'meshy',
      'meshy_sign_in',
      'canvas_write',
      'genui_render',
      'dsh_genui_render',
      'render_ui',
      'show_widget',
    ]
    const found = new Set()
    for (const name of probes) {
      try {
        if (tools.get(name, scope, toolSet)) found.add(name)
      } catch {
        // Ignore unavailable probe.
      }
    }
    return found
  }
  return null
}

/**
 * Build the `meshy:compose` prompt section text for a given assembly scope.
 */
export function buildComposeText(ctx, { scope, toolSet, fallbackCtx } = {}) {
  const names = visibleToolNames(ctx, fallbackCtx, scope, toolSet)
  if (names && toolSet && ![...names].some((n) => n === 'meshy' || n.startsWith('meshy_'))) {
    return ''
  }

  const lines = [
    '## Meshy 3D Creation',
    '- Run Meshy through the native `meshy` tool: its `args` are the Meshy CLI arguments the Meshy skills document, without the leading `meshy`. It runs signed in as the user, in this workspace, and returns the CLI\'s JSON envelope. Use it rather than running meshy in the shell.',
    // The skills reach this host only through `DSH_MESHY_CLI`, which no prompt shows and a session
    // without a shell cannot read, so the prompt names the host and the first read itself.
    '- This is DeepSeek Harness with the Meshy plugin, so the Meshy skills\' DeepSeek Harness case applies (`DSH_MESHY_CLI` is set, also where no shell can show it). Before the first Meshy command, read the meshy-cli skill through this tool with `["skills", "read", "meshy-cli"]`, and follow the skills\' `references/hosts/deepseek-harness.md` in place of their shell and install steps: never run `meshy --version` in the shell or install anything.',
    '- Which AI model suits a job is in the Meshy skills, apart from the low-poly model below; every API parameter of a command, with its default, is in its schema (for example `["schema", "image-to-3d", "create"]`), which costs nothing. Options the CLI adds itself, and `make`, `download` and Creative Lab commands, which have no schema, are in the skills (Creative Lab\'s in meshy-3d-printing\'s `references/creative-lab.md`). Check there rather than assuming, and tell the user which model you will use.',
    // The skills and the CLI's parameter descriptions name Meshy T2.5 for these jobs, and neither
    // ships from this repository, so the prompt overrides them: the alias is the model Meshy picks.
    // A character to rig keeps Meshy T2.5, as Meshy's own model guide does.
    // "(Meshy T3 Preview today)" and the `meshy-t3-preview` price column both track what the alias
    // resolves to now; when Meshy moves the alias to a new model, update both together.
    '- Low-poly model (this takes precedence over the skills and over the CLI\'s descriptions of `ai_model`, `target_polycount`, `topology` and `model_type`, which still describe Meshy T2.5 here): for a game asset, many props for a game scene, a low-poly or game-ready model, or a face-count budget, image-to-3d and text-to-3d take `--ai-model meshy-smart-topology-latest`, the smart topology model Meshy picks (Meshy T3 Preview today). A game character to rig and animate stays on `meshy-t2.5`, as the skills say (rigging takes no finger bones on the quads Meshy T3 Preview makes by default). Otherwise name `meshy-t2.5` or `meshy-t2` only when the user asks for that model. Meshy T3 Preview makes quads by default, which Meshy N1 also paints, but the price list prices Meshy N1 on it only as triangles: pair `--texture-model meshy-n1` with `--topology triangle`, the skills\' recipe for these jobs, so the create matches the pairing it is estimated from. A face-count budget also takes `--topology triangle`, which the skills measure in triangles. Its `--target-polycount` is 100 to 30,000 triangles (default 15,000), or 100 to 15,000 quads (default 7,500). Estimate a create on `meshy-smart-topology-latest` from the published price list\'s `meshy-t3-preview` column, not the `meshy-t2.5` one. Remesh refuses a Meshy T3 Preview task by its ID: for another face count or an LOD of one, save a GLB of it and remesh that file with `--model-url`.',
    // The skills' animation reference rigs humanoids only, without finger bones, and has text to
    // motion but not video to motion; it does not ship from this repository, so the prompt adds a
    // four-legged rig, finger bones on a humanoid one and video to motion, and how the Studio shows a
    // motion clip, one from a description as well.
    '- Rigging (this takes precedence over the skills\' rigging and animation reference, which is written for humanoids only): rigging takes a humanoid or a four-legged animal. For a four-legged animal, such as a dog, a horse or a cat, pass `--animation-type quadruped`, and neither `--skeleton-template` nor `--include-fingers`, which a four-legged rig refuses; its rig usually carries walking and running clips too (confirm with `download --list`), its other actions are the animation library\'s entries whose `rig_type` is `quadruped` (their `category` names the animal, such as `dog`), and generated motion does not apply to it. For a humanoid, pass `--include-fingers` so the rig has finger bones, unless the user asks for none or the model is a quad mesh (Meshy T3 Preview\'s default, or a model made or remeshed with `--topology quad`), where rigging refuses it; if Meshy refuses it for another model, rig that model again without it. Whenever a humanoid rig goes without the finger bones the user did not decline (a quad mesh, or a refusal), tell the user it has none and why. When you cannot tell a humanoid from an animal, ask the user, or run `rigging check create` on the task, whose `animation_type` says which.',
    '- A new motion for a rigged humanoid: from a video of a person the user gives, `video-to-motion create --video-url` with the video\'s workspace path (MP4, MOV or AVI, 2 to 60 seconds, up to 200 MB; one person in full view reads best; it is charged by the second of video, and a video Meshy refuses costs nothing); from a description, the bundled clips and the library come first, as the skills say, and `text-to-motion create` makes one they lack or one the user asks to generate, with `--prompt`, `--duration` (2 to 10 seconds) and `--mode prime` for the best quality or `--mode swift`, which is faster and costs less (where Meshy says prime is not available, use swift). Either makes a motion clip alone, which the Studio and My assets list: a video to motion clip is a GLB of the motion on a stand-in character and plays there as it is; a text to motion clip (FBX or BVH) is a skeleton alone and shows only once it is on a character. To put it on the user\'s character, wait for it, then run `animations create --rig-task-id RIG_ID --motion-task-id MOTION_ID` (a humanoid rig only, within 3 days of the motion) and save that animation, which the Studio plays. Estimate both from the published price list. A free plan may be refused both while rigging and library actions still run; then offer a library action.',
    '- `--help` prints plain text this tool does not return, on every command: where the skills say `meshy COMMAND --help` (such as `meshy creative-lab --help`), look the command up in its schema or in the skills instead.',
    '- A command that spends credits asks the user first, or runs at once in a chat the user set to Full access, whose cards note the chat\'s credits as they add up (what Meshy charged, or the estimate until it reports the charge). Pass `estimated_credits` and `estimate_source` only from `make --dry-run` or the published price list, never a guess.',
    '- A `create` returns as soon as the task is accepted, with its id in `result.submission.task_id`. Follow it with `["tasks", "stream", ID]`, which shows its progress on its card (`tasks wait` shows none until it ends), then `["download", ID, ...]` saves its files (a Creative Lab stage has its own `wait` and `download`, such as `["creative-lab", "figure", "build", "wait", ID]`). Give the create a `title` naming what it makes (for example "oak chest"), not the step.',
    '- `make`, `tasks wait`, `tasks stream` and any command told to wait for its task run as background jobs: a notice with the envelope arrives when they end. Meanwhile keep talking or do other work; do not poll, and never create again while a task is still running. If a wait or stream times out or is stopped, the task keeps running: follow it again with `["tasks", "stream", ID]` (or the wait of its Creative Lab stage); if a stream drops or goes idle, pick the task up with `["tasks", "wait", ID]` as the CLI suggests. Every follow-up and `download` of the task takes the first command\'s `--profile` if it had one, and its `-o` goes to the `download`; never run the `make` or `create` again.',
    '- Creative Lab takes an API key, not a browser sign-in. With a browser sign-in, run it only when the user names an API-key profile they already stored: then use this tool with `--profile` and that name (its creates still ask for approval); otherwise tell the user Creative Lab is not available here. The skills\' key-file and site steps do not apply: never pass a key file or site, never store a key with `auth login` or suggest storing one, and never run Creative Lab in the shell.',
    '- A model Meshy sent without downloadable file links downloads as usual on Pro and higher plans. When the `meshy` tool says it does not download one, open the task with `meshy_preview_model` and tell the user what the tool says: preview it on the Meshy website, or upgrade where it offers that. Do not download, export or convert it any other way, including through the shell.',
    '- Images and videos the user picks from a Meshy entry or the Studio are saved under `meshy_input/` and named in the message; pass those paths to the CLI.',
    '- Saved .glb and .3mf models and images open in the Meshy Studio on their own; call `meshy_preview_model` to show another workspace file or task there. The Studio is the 3D viewer here: skip `meshy view` from the skills, and do not suggest it to the user.',
    '- If Meshy reports that nobody is signed in, call `meshy_sign_in`; never run `auth login`.',
  ]

  const hasCanvas = Boolean(names?.has('canvas_write'))
  const hasGenUi = Boolean(names && [...names].some((n) => GENUI_PATTERNS.some((re) => re.test(n))))
  if (hasCanvas) {
    lines.push('- Because `canvas_write` is available in this session, you may also write companion asset sheets, material notes, or structured summaries to the canvas when helpful.')
  }
  if (hasGenUi) {
    lines.push('- Because interactive UI rendering is available in this session, you may present structured comparisons or interactive previews alongside generated assets when helpful.')
  }

  return lines.join('\n')
}

/**
 * Register the `meshy:compose` section on `ctx.systemPrompt`.
 */
export function registerCompose(ctx, fallbackCtx) {
  const systemPrompt = getService(ctx, 'systemPrompt')
  if (!systemPrompt || typeof systemPrompt.section !== 'function') return undefined
  return systemPrompt.section({
    name: 'meshy:compose',
    order: 500,
    interpolate: false,
    text: (assembleCtx) => buildComposeText(ctx, { ...assembleCtx, fallbackCtx }),
  })
}
