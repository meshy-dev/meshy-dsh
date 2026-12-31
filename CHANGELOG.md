# Changelog

## [Unreleased]

### Changed

- Low-poly models are made with Meshy T3, which replaces Meshy T3 Preview as the model
  `meshy-smart-topology-latest` picks. The agent now knows its ranges (100 to 50,000 triangles, or
  100 to 25,000 quads; the preview stopped at 30,000 and 15,000) and estimates it from the price
  list's Meshy T3 column. The price is the same.

## [0.7.5] - 2026-12-31

### Fixed

- Deleting a Meshy task asks for your approval first. `tasks delete` and a Creative Lab `delete` ran
  at once, since only commands that may spend credits asked, and the approval of an `api DELETE`
  spoke of credits. The approval now names the task, by its ID and the name it has here, and says
  that a delete cannot be undone and that a finished task is not refunded; for Creative Lab, whose
  `delete` cancels, that a task that has started is not. As with paid commands, a chat you set to
  Full access does not ask, and a session that never asks for any other reason (a sub-agent, an
  unattended run) deletes nothing.
- A paid create that could not save its files is refused before it asks or spends. With `-o` but no
  `--wait` it was charged and nothing was saved, without a word; the agent now gets the Meshy CLI's
  own message (`-o needs --wait: …`). With `--wait`, and for `make`, the `-o` path is checked first,
  as the CLI does: inside the workspace, not through a symbolic link, not where the file or its
  `meta.json` already exists, and for `make` in a directory that takes a new file. Before, such a
  path failed only once the task was paid for. Running a create again with its `--operation-id`
  still picks up the task it recorded.
- In a workspace opened through a symbolic link, a relative `-o` saves even when dsh was started from
  that link; the CLI took the link for the directory it ran in and refused to write through it.
- A 403 that Meshy CLI classifies as `auth` (such as a missing permission, IP allowlist or team
  denial) is no longer treated as a signed-out session or retried as an expired token; non-relogin
  403 download refusals keep the CLI's own message instead of asking to sign in again, and a 403
  moderation refusal stops preview download retries immediately.
- The README says how long Meshy keeps files for every plan, not 3 days for all.

### Changed

- The girl knight is gone from the Showcase: its model had a torn seam at the back of the neck.
- The interface reads more naturally in English and in Chinese. Showcase works have titles that read
  as titles: "Zen Area" is "Zen Workbench" (禅意工作台), "Old woman, four moods" is "Old Woman in
  Four Moods" (老奶奶的喜怒哀乐). One thing has one name throughout: what DeepSeek Harness calls a
  session is a session (会话) and no longer also a chat, a model without textures is untextured (白模), and a picture is an image. Errors say what
  went wrong in plain words ("Couldn't download the model. Check your connection and try again.").
  The Chinese uses the Meshy website's own terms (重拓扑, 重新贴图, 添加贴图, 骨骼绑定, 创意工坊) and
  drops phrases that read as translations (须知, 探索你能创作的作品, 批准). No behavior changes.
- On the Free plan, the approval of a command that makes a model says, before anything is spent, that
  models cannot be previewed or downloaded here. For a new model (`make`, Text to 3D, Image to 3D) it
  adds that the model can be previewed for free on the Meshy website, or here after an upgrade. What
  each plan can do has not changed.

## [0.7.4] - 2026-12-24

### Added

- Four-legged animals rig too. The agent rigs a dog, a horse or a cat as one (`rigging create
  --animation-type quadruped`), without a skeleton template or finger bones, which a four-legged
  rig does not take. Its rig usually comes with walking and running clips, as a humanoid's does, and
  its other actions come from the four-legged entries of Meshy's animation library.
- A humanoid rig has finger bones. The agent passes `--include-fingers` unless you ask for none or
  the model is a quad mesh (Meshy T3 Preview's default, or a model made or remeshed with quad
  topology), where Meshy refuses them; if Meshy refuses them for another model, it rigs that model
  again without them. Either way, it tells you when a humanoid rig has no finger bones, and why.
- Motions made from words or a video. For a rigged humanoid, the agent makes a motion with Meshy's
  text to motion (`--mode prime` for the best quality, `swift` faster and cheaper, 2 to 10
  seconds) when the bundled clips and the library have none that fits, or with video to motion
  from a video of a person (MP4, MOV or AVI, 2 to 60 seconds, up to 200 MB), then puts it on the
  character (`animations create --motion-task-id`), which the Studio plays. A motion on its own is
  a clip without a character: the Studio and My assets list it, a clip from a video (a GLB of the
  motion on a stand-in character) plays there as it is, and a clip from words (FBX or BVH, a
  skeleton alone) shows only once it is on a character. Both are estimated from the published price
  list. A free plan may be refused them while rigging and library actions still work; the agent
  then offers a library action. The skills come from meshy-3d-agent and already cover text to
  motion, but not four-legged rigs, finger bones or video to motion, so those are in the plugin's
  system prompt (`lib/compose.js`), as the low-poly model is, with how the Studio shows a motion
  clip.

### Changed

- The Studio's rig step is a menu of the skeleton to rig: **Humanoid, with fingers** or
  **Four-legged animal** (**人形角色（带手指）** / **四足动物**). It no longer asks for a walking
  animation: the rig carries its walking and running clips anyway.
- A rigged character's lead step, **New animation**, is a menu for a humanoid: **Describe a motion**
  puts a request to finish in the message box, and **Motion from a video** asks for one MP4, MOV or
  AVI video, saves it under `meshy_input/` like a picked image, and puts a request naming the video
  and the character in the message box. A rig known to be four-legged keeps the single request for
  another animation, since Meshy puts a generated motion on a humanoid only. The skeleton is read
  from the rig task's own request (biped when it names none), and an animation takes its rig's; a
  rig this chat did not make, or a rigged file, shows the menu, and the agent decides.
- Motions made from words or a video show up. My assets lists text to motion and video to motion
  tasks with the models, under **Animation**, each card with its type and length (**Text to motion ·
  3 s** / **文生动作 · 3 秒**). A video to motion clip is a GLB of the motion on a stand-in character
  and opens in the viewer; a text to motion clip (FBX or BVH, a skeleton alone) opens to a note that
  it shows once it is on a character. Either one's action, **Put on a character** (**套到角色上**),
  opens a new session with "Put the motion … on a rigged humanoid character: " in the message box.
  In the Studio, such a task no longer leaves the grid when it ends: it stays with the models, with
  the same note or viewer, its type and length under the title, **Put on a character** as its lead
  step, and its own file (FBX, BVH or GLB) to export; a text to motion FBX saved to the workspace
  and opened as a file shows the same note and button instead of an empty viewer. Before, a
  finished motion task counted as having made nothing, so the Studio dropped it and My assets never
  listed it. Like every row there, these are the account's API tasks: motions made on the Meshy
  website are not listed (nor could they be put on a character through the API).
- Picked files saved under `meshy_input/` may be videos as well as images: MP4, MOV or AVI, told by
  their bytes, up to the 200 MB video to motion takes. Each entry names the kind it asked for, and
  the host takes only that kind: a picture renamed `.mp4` is not taken as a video, nor a video as an
  image. A request that names no kind takes an image, as before. Images keep their 20 MB limit,
  checked against the declared size before the file is read, as a video's 200 MB is.
- A large video has time to upload: a `video-to-motion create` lets its request run for nine minutes
  (`MESHY_READ_TIMEOUT_MS`), where the CLI's own two could cut it off on a slow network and leave
  unknown whether the task was made.
- Before paying for a motion for a character whose skeleton it does not know, the agent reads the
  rig task, since a four-legged rig takes no generated motion.
- A video to motion clip whose link is gone plays from its GLB in the workspace, when it was saved.
- The notice for a picked image or video over its size limit is in the page's language throughout.

## [0.7.3] - 2026-12-24

### Changed

- While a model is made from the user's own picture, the Studio shows that picture behind its
  progress, as it shows the thumbnail of any other model in the making: the picture fills the
  preview, lightly blurred and faded (more in the dark theme, where the text over it is light),
  under the Meshy logo, "Generating · x%", the bar and "Runs in the background. You can keep
  chatting.", all centred. That note is drawn in the primary label colour there, so it stays
  readable over a dark picture. Since 0.7.0 the picture had stood sharp above the progress, which
  sat on a card at the bottom without the logo.

## [0.7.2] - 2026-12-20

### Changed

- A model Meshy returns with no file links (one made in a Meshy connector, or before an upgrade),
  or with only a web preview, follows the account's plan as Meshy names it in its OIDC userinfo
  (the `plan` claim of `GET /openapi/oauth/userinfo`, which the plugin asks itself with the
  sign-in's own token, on its site: meshy.ai or meshy.cn), instead of being taken for a Free plan's.
  Meshy counts the downloads of Free and Starter only. On any other plan (Pro and above), the
  Studio, My assets and in-chat previews fetch it with the Meshy CLI and keep the file, and the
  agent's `download` and `-o` save it as usual. On Free, the viewer says the Free plan does not
  preview or download models here; on Starter, that its downloads count toward the monthly limit,
  so models are not downloaded here. Both offer **Upgrade** (the account's Meshy pricing page) and
  a link to preview the model for free on the Meshy website (the owner's task on meshy.ai or
  meshy.cn, keeping `utm_source=dsh`). While the plan is unknown (a userinfo reply that names no
  plan yet, or one that refuses the credential, as it does an API key until Meshy takes one there,
  both asked again after a few hours; or a read that failed), nothing names a plan or downloads the
  model: the viewer says it is previewed and downloaded on the Meshy website and links there. It no
  longer offers to save such a model to the workspace. Returning from the Meshy site rechecks the
  selected task and the plan, and the preview loads once they allow it.
- The welcome's **Text / image to 3D** card opens a new session with "Use Meshy to make a 3D model
  for me" ("用 Meshy 帮我生成一个 3D 模型" in Chinese) in the message box, ready to send or
  change. Before, it opened an example in the Examples tab.
- Every link out to a Meshy site carries `utm_source=dsh`, so Meshy can tell the visits and
  subscriptions DeepSeek Harness brings: the website, pricing, profile settings and integrations
  pages, the docs, and the sign-in link and its QR code (which keep their code). They go, as
  before, to the site the account signed in on (meshy.cn for a China-site account, meshy.ai
  otherwise), or before sign-in to the one guessed from the time zone; all of them now go through
  one helper, `siteUrl` / `tagged` in `src/client/sites.ts`, and a test fails on a link that does
  not.
- After a sign-in started here is approved in the browser, Meshy's page says to return to
  DeepSeek Harness instead of to Meshy CLI. The plugin's own calls of the Meshy CLI (the sign-in
  among them) now name DeepSeek Harness in their User-Agent, as the CLI already did for the calls
  the agent makes from a shell. The page changes once Meshy's sign-in service reads that name;
  until then it reads as before.
- Showcase holds one model at a time, with its textures at most 2048 pixels on a side. A work with
  several models (the old woman's four moods) still downloads their files one at a time while it
  is open, the shown one first, but keeps them as files and prepares only the one shown: a switch
  lets the drawn model go before the next is prepared, which takes a second or two. Its 8K and 4K
  textures are brought down to 2048 before they are drawn (a browser that cannot resize a picture
  draws it full size, as before); the Studio and My assets still draw a model's textures at full
  size. With the four moods open in DeepSeek Harness, the browser took
  about 2.2 GB after switching between them three times, and 10 seconds after the work closed it
  was back to what it took before it opened. Before, all of a work's models were prepared and held
  at once at full texture size, so a switch was instant but the four moods took about 6.3 GB.
  Each model's button now tells screen readers whether its file is waiting, downloading,
  downloaded or could not download.
- Opening a GLB no longer leaves a copy of its pictures in the browser's main process, in the
  Studio and My assets as well as the Showcase, nor do the GLBs a model's animations come in.
  GLTFLoader decoded each embedded picture (plain, WebP or AVIF) through an object URL, and Chrome
  kept what was fetched from it for as long as it ran: about 65 MB each time the jade disc opened,
  freed only when the app quit. The pictures are now decoded straight from the file's bytes, the
  same way, with the rest of the texture set up by GLTFLoader as before. A closed preview also
  closes the decoded pictures at once instead of leaving them to the garbage collector.
- A low-poly model is made with the smart topology model Meshy picks, Meshy T3 Preview today.
  When you ask for a game asset, props for a game scene, a low-poly or game-ready model, or a face
  count, the agent sends `meshy-smart-topology-latest`, and Meshy T2.5 or T2 only when you name
  it. A game character to rig and animate stays on Meshy T2.5, since a Meshy T3 Preview quad mesh
  rigs without finger bones. Meshy T3 Preview makes quads by default; the agent asks for
  triangles when you give a face count, which it counts in triangles. Its price list column is
  the estimate the agent shows: 10 credits for the mesh, 20 with a 2K texture (Meshy T2.5 costs 5
  and 15). Meshy does not yet remesh a Meshy T3 Preview task by its ID, so for another face count
  or an LOD the agent remeshes a saved GLB of the model instead. Before, the agent followed the
  skills and the CLI's model notes, which name Meshy T2.5 or T2 for these jobs.

## [0.7.1] - 2026-12-19

### Changed

- Meshy CLI 1.2.0 (was 1.1.1). When a task comes without links to its files, a signed-in account
  now asks Meshy's download API for them, one file per call: the model (the GLB, or the format a
  path or `--asset` names) and a rigged character or its animations. Each link counts as a
  download on the account's plan, as one from the Meshy website does. When the plan does not
  download that file, the save ends with exit 9 (`plan_upgrade_required`) and the task stays.
  Before, saving such a task failed with "no link to the files", which an API key still gets. A
  create answered 408 or 499 now has an unknown outcome (exit 10, `submission_unknown`), as a 5xx
  does, so it is never sent again. Command schemas are unchanged; the `meshy-cli` skill's setup
  and troubleshooting notes follow the new behavior.
- A model whose files Meshy sends without download links now shows in My assets and the Studio,
  with its preview picture. Opening it shows the copy saved in the workspace. With none saved, it
  says that Meshy hands out the files only as a download, which the plan counts and may not allow
  for a newer model, and offers to ask the agent to save it, instead of an error. Nothing is
  downloaded until you ask.
- The Full access spend notice counts what Meshy charged each command, and its estimate (50
  without one) only until the charge is known, so a low or missing estimate can no longer hide
  the spend. Before, it counted the estimates alone.

## [0.7.0] - 2026-12-18

### Changed

- The Meshy page is now a plugin home, like the Meshy app in ChatGPT. Its header has the Meshy
  name, four tabs (Explore, Examples, Showcase, My assets), a credits pill and an avatar menu.
  The credits pill opens pricing on your own Meshy site (meshy.ai or meshy.cn). The avatar menu
  holds your profile, plugin info, a GitHub star, About us and sign out. The labelled account
  card stays in Settings → Meshy.
- Showcase shows Meshy's best work in two groups: Meshy models, which open as 3D, and model
  renders, which play as video. A work with several models opens on its first and loads the rest
  one at a time, so switching between them is instant once they are in. Closing frees them all. A
  card plays the work's turntable while the pointer is on it. Opening a work plays the turntable
  in the background and loads the full 3D model, with the same progress as the Studio preview. A
  work without a model plays an HD video instead. The pictures and videos come from Meshy's CDN.
  The plugin host fetches the models and HD videos, so the page only names a work and a closed
  preview stops its download.
- Loading placeholders cover only the part that is still unknown, at its final size. The last
  account status and asset list show at once while they are read again, so the page no longer
  shifts as it loads.
- In a chat set to Full access, paid commands run without asking, and their card says "Full
  access, not asked". Each time the chat's estimated spend passes another 100 credits, that
  command's card says so instead (a command with no estimate counts as 50). It is a notice, not
  a question. A session that never asks for any other reason (a sub-agent, an unattended run)
  still spends nothing.
- Round controls and placeholders stay round under DeepSeek Harness's superellipse corners.
- Links to Meshy's site (footer, welcome dialog, credits, avatar menu) follow the signed-in
  account's site, and the time zone only when signed out.
- A status or asset read that started before a sign-in or sign-out is dropped, so the previous
  account's credits or assets no longer come back.
- An opened Showcase model is freed when its preview closes, instead of filling the Studio's
  model cache.

### Added

- A one-line notice above the header when a newer plugin is out, with Update plugin (opens the
  plugin's page) and a close button that hides it until the next version.
- A welcome dialog the first time the Meshy page shows. You can open it again from the page
  footer.

## [0.6.1] - 2026-12-17

### Fixed

- Meshy no longer keeps a browser event stream open in idle or busy chats. This lets Desktop
  finish waiting for plugin requests during an update. The Studio and cards share short checks
  for progress and saved files. An open request from another plugin in an idle chat can take
  up to one check interval (five seconds) to appear.
- Switching chats stops the previous chat's checks. Unloading the plugin closes any event
  streams still open from an older client.

## [0.6.0] - 2026-12-14

### Changed

- Meshy CLI 1.1.1 (was 1.0.1). It carries the `meshy-cli` skill, which teaches an agent to run the
  CLI: installing or finding it, signing in, reading its results, credits, waiting for tasks and
  recovering from a failure, written for that CLI version. The skills read it through the `meshy`
  tool (`["skills", "list"]`, `["skills", "read", "meshy-cli"]`), so it always matches the CLI the
  plugin ships. A skill file comes back whole, as a command's schema does (up to 64,000
  characters); other results are still cut at 16,000. The CLI's new `install` and `skills install`
  do not run through the tool: they install with npm and npx into your home directory, outside
  the workspace.
- The skills come from meshy-3d-agent 1.1.0 (were 1.0.2). They now build on the `meshy-cli` skill
  and read it before the first Meshy command, and keep only what a 3D job adds. What they do
  differently in DeepSeek Harness is in a page of its own (`references/hosts/deepseek-harness.md`):
  every Meshy command goes through the plugin's `meshy` tool, paid commands wait for your
  approval, and Creative Lab runs under an API-key profile you already stored and name. A copy of
  the 3D skills from 1.1.0 on in a project's `.dsh/skills` or `.agents/skills`, which takes
  precedence over the plugin's, works here too: it reads the `meshy-cli` skill through the same
  tool, and stops, asking you to remove it, only with a plugin that cannot return the whole skill.
  The [1.1.0](https://github.com/meshy-dev/meshy-3d-agent/releases/tag/v1.1.0) release notes list
  the rest.
- The plugin tells the agent that it runs in DeepSeek Harness, so the skills' page for it applies
  from the start, also in a chat with no shell: before the first Meshy command the agent reads the
  `meshy-cli` skill through the `meshy` tool. It also says that `--help` prints text the tool does
  not return, on every command, and that Creative Lab's commands are in meshy-3d-printing's
  `references/creative-lab.md`.

## [0.5.5] - 2026-12-11

### Changed

- The skills come from meshy-3d-agent 1.0.2 (were 1.0.0). Here they now run every Meshy command
  through the plugin's `meshy` tool instead of the shell, as the plugin asks, after checking that
  the plugin's CLI is 1.x with `["auth", "status"]`, or with `["slicer", "detect"]` for local-only
  work, which needs no sign-in. A missing sign-in for cloud work goes to `meshy_sign_in`; a wait is
  followed with `tasks stream` as a background job, and a notice too long to carry the result is
  read with `job_output`. With a browser sign-in, Creative Lab runs under an API-key profile the
  user already stored and names, as 0.5.2 allows; in an unattended run, where nobody can approve a
  paid command, the hand-over lists the paid steps that did not run. They also repair a print for
  the printer and size that were checked, size a multicolor 3MF as requested where the recipe can
  (a model the user brought keeps its own size unless they ask for another) and otherwise say in
  the hand-over that the size was not set or not checked, with the size to set in the slicer, and
  no longer remesh a model for a web page, product page or AR by default. The
  [1.0.1](https://github.com/meshy-dev/meshy-3d-agent/releases/tag/v1.0.1) and
  [1.0.2](https://github.com/meshy-dev/meshy-3d-agent/releases/tag/v1.0.2) release notes list the
  rest.

## [0.5.4] - 2026-12-11

### Fixed

- The Studio reads a task the agent created with `--profile` through the plugin's tool with that
  profile, on that profile's site, so a Creative Lab task, or one from another account or site,
  stays in its grid and previews its model. Only the call's own result showing Meshy accepted the
  create binds the profile, even if a later step failed; a result the CLI replays or quotes for a
  repeated `--operation-id` does not. The tool asks the agent to write `--profile` right after the
  command words; one after another option, which may take it as its value, binds nothing. The
  plugin keeps the profile's name in memory, never its credential, so after a restart such a task
  is read with the active sign-in again. A stopped wait binds the task too when the CLI printed on
  its way out that Meshy took the create; stopped before that, it binds nothing. Such a task is
  read with its profile each time the Studio or a model preview asks for it, finished or not. When
  the profile no longer reads the task (a revoked key, a removed profile), the Studio shows what
  the active sign-in reads of it, if it can; if neither can, it no longer shows or serves what the
  profile read before. A model the page already loaded can still be shown there until the page is
  reloaded.
- A task the Meshy API no longer knows leaves each GLB or 3MF it saved that is still in the
  workspace in the Studio as a file it opens, also when the Studio showed it finished earlier
  while the plugin was running. Its chat card opens the task's best saved model (the newest of equals) while
  that file is still there; once it is deleted the card no longer opens, and the task's other
  saved models stay in the grid.

## [0.5.3] - 2026-12-11

### Fixed

- The plugin's own reads of recent generations and task states go out with the sign-in it read,
  handed over the same way as to its shell calls. What it keeps for a sign-in is now that
  sign-in's even when the credentials changed elsewhere before the plugin noticed. While the token
  has expired they wait for its renewal, and if it cannot be renewed they answer signed out
  instead of reading whichever login is stored by then.
- A read refused because a renewal had just replaced the token is tried again with the new one.
  A refused read answers that read alone: recent generations are no longer kept as signed out
  for a minute, and a task read no longer keeps the failure.
- A sign-in or sign-out in the plugin that fails no longer makes reads in flight run again.

## [0.5.2] - 2026-12-10

### Fixed

- Unloading the plugin also stops a status-page read in flight (the version check, `auth status`
  and `balance get`), and no balance read follows the unload. The version check runs through the
  host's own runner, so on Windows a stop ends the CLI rather than only its launcher.
- `tasks.library({ resource })` asks for the exact type: `text-to-3d-preview` and
  `text-to-3d-refine` come back on their own (`text-to-3d` still takes all three), and the 0.8
  print names (`multi-color-print`, `analyze-printability`, `repair-printability`, `auto-split`)
  work again. A query for one type also keeps its finished tasks with nothing to preview, such as
  a printability report (`kind: "none"`); the library without a type still leaves them out.
- A wait or a stream stopped before its first frame names its task in the stop notice, which says
  to follow it again with the same arguments; otherwise the notice's command keeps the call's
  `--profile`. Commands in the notice are argument arrays, so a profile name with a space stays one
  argument. A dropped or idle stream is picked up with `tasks wait`, and every follow-up and
  `download` of a task keeps the first command's `--profile`.
- The agent looks up API parameters with `meshy schema`; options the CLI adds itself, and `make`,
  `download` and Creative Lab, take their usage from the skills.
- With a browser sign-in, a user who names an API-key profile they already stored can run
  Creative Lab with it; its creates still ask for approval. The agent never stores a key. The
  Studio reads tasks with the browser sign-in, so it shows such a task once its files are
  downloaded.

## [0.5.1] - 2026-12-10

### Fixed

- After you sign out, or sign in to another account, the other site or with another API key, the
  plugin no longer answers the Meshy page's recent generations or the Studio's task reads from what
  it kept for the previous sign-in. It keeps those reads (for one minute and up to ten minutes) per
  sign-in and keeps none while it cannot tell which sign-in is in place. Recent generations or
  task states that were being read when the sign-in changed are read again for the new sign-in
  before the plugin returns them.

## [0.5.0] - 2026-12-10

### Changed

- Meshy CLI 1.0.1 (was 0.8.9), the native CLI for Meshy's v2 API. It ships as a binary for macOS,
  Linux and Windows on x64 and arm64, so the plugin installs on those. `"$DSH_MESHY_NODE"
  "$DSH_MESHY_CLI"` runs it in the agent's shell as before. You stay signed in: 1.x reads the
  sign-in that 0.8 saved.
- The skills come from meshy-3d-agent 1.0.0 and teach the 1.x commands. A `create` returns as soon
  as Meshy accepts the task, `tasks wait` follows it and `download` saves its files. Command lines
  written for 0.8 no longer run.
- A `create` now runs inside the tool call. `make`, `tasks wait`, `tasks stream` and a command run
  with `--wait` run as background jobs.
- Which commands ask for approval comes from the CLI's own listing (`meshy schema`): those that may
  spend credits ask, and a print check, which costs nothing, does not. Such a command skips
  approval only as `meshy help` or as help or a dry run written the way the skills write them:
  `--dry-run`, `--help` or `-h` as the last argument, with no `--` before it and after an argument
  that cannot take it as its value (a word, a switch, `--name=value` or `-o<dir>`). Written any
  other way it asks, since the CLI may not read the option as on.
- Signing in runs `auth login` on the host, which shows the link and code and waits for your
  approval. What you see does not change.
- On Windows the plugin runs the CLI's commands with its binary itself rather than through its
  npm launcher, so stopping a job or a timeout ends the CLI. Shell calls still use the launcher.
- The sign-in handed to shell calls is renewed five minutes before its token expires: the plugin
  runs a free `balance get` then, which 1.x takes as its cue to refresh a sign-in that close to
  expiry (`auth status` never refreshes). If the token did not change, it tries again just after
  expiry. A command still holding the old token retries once with the renewed one.
- The Meshy page reads your recent generations in one request: 3D models, retextures, rigs,
  animations and images, as before. `tasks.library({ resource })` takes any task type the API
  lists, `remesh` included, and asks the API for that type alone (`rig` now, `rigging` still
  works). Studio rows name 1.x task types (rigging, print repair, print split and others).
- The agent follows a task with `tasks stream`, which shows its progress on the card; `tasks wait`
  shows none until it ends. Parameters come from `meshy schema`, which reaches the agent whole.
- Creative Lab takes an API key, not a browser sign-in, so with a browser sign-in it is not
  available yet: the agent says so instead of passing a key file or running it in the shell, where
  no approval would be asked.
- Unloading the plugin stops its sign-in, session reads and renewals.

## [0.4.3] - 2026-11-30

### Changed

- Meshy CLI 0.8.9 (was 0.8.8). It recognizes the API's access tokens, which now come in another
  form, as a browser sign-in again. The Meshy page and Settings → Meshy show the signed-in account
  again, and a command still running when the plugin refreshes the sign-in, such as a generation
  the agent is waiting on, retries once with the refreshed sign-in instead of failing as if the
  sign-in had been revoked.

## [0.4.2] - 2026-11-30

### Added

- The 3D preview opens `.fbx`, `.obj` and `.stl` files as well as `.glb` and `.3mf`, from the
  workspace or a chat's file card. An OBJ shows the materials and textures its MTL names; an FBX
  its embedded textures and animations; an STL is shown in clay. The Studio shows a task's model
  in these formats too.
- **Z axis up** in the viewer's display settings. STL and 3MF stand Z-up, as 3D printing has them,
  the other formats Y-up; the switch turns a model the other way (an OBJ exported for printing,
  say) and is remembered for that file.

### Changed

- A `.glb` or `.3mf` preview shows **Edit** (in Meshy Studio) at the bottom once the model has
  loaded, where the Studio keeps its toolbar. It opens the model in the chat's Studio with its next
  steps. It replaces the small Meshy menu in the preview's header, whose steps the Studio's toolbar
  already offers. An FBX, OBJ or STL gets it when a Meshy task in the chat saved the file, since
  Meshy takes those formats through their task rather than as a local upload.

### Fixed

- Opening a rig's walking or running GLB in the Studio selects the rig. Before, only the GLB the
  Studio shows for the rig did.
- The Meshy page and Settings → Meshy showed every browser sign-in as an API key, since the API now
  issues access tokens in another form. The sign-in method is read from whether the credential
  expires, as only a browser sign-in does.

## [0.4.1] - 2026-11-27

### Changed

- Meshy CLI 0.8.8 (was 0.8.5). It adds `meshy relief`, a bas-relief model and a 16-bit depth map
  from one photo. The plugin reads from the CLI which commands spend credits, so `relief create`
  asks for your approval like any other generation without a plugin change. Running out of
  credits now links to the subscription settings page.
- Meshy skills 0.9.8 (was 0.9.6). On the reference-image route the agent shows the image and
  waits for your approval before it builds the model.
- The `meshy` tool does not run `meshy view`, the CLI's browser viewer that the skills now
  mention: in dsh the Meshy Studio is the viewer, and `meshy_preview_model` opens a model there.

## [0.4.0] - 2026-11-27

### Added

- Three native tools. `meshy` runs the bundled Meshy CLI with the arguments the skills document,
  signed in as you and limited to the chat's workspace. A command that spends credits asks for
  your approval first, with the agent's estimate, where it comes from and your balance ("price
  unknown" when there is none). Generations run as dsh background jobs: several can run at once,
  the conversation goes on, and the agent is told when each ends. `meshy_sign_in` signs in from
  the chat, and `meshy_preview_model` opens a result in the Studio. Each run gets a chat card with
  its command, live progress, thumbnails and the credits actually charged.
- Which commands are tasks, and so which ones spend credits, is read from the CLI
  (`meshy resources`), so a CLI with new commands works without a plugin update.
- A **Meshy Studio** tab in the right sidebar (Web and Desktop), one per chat. Models and images
  are kept apart by what each task produced, each with a large stage (the 3D viewer below, or a
  zoomable image) over a grid of what the chat made, running ones with their progress; a result
  that is neither, such as a printability report, stays in the chat. Next steps sit in a toolbar
  over the stage and fit the asset (refine, retexture, remesh or UV-unwrap a model; prepare it for
  3D printing, or one step of that: check printability, repair, a multi-color 3MF, split into
  parts, set its real-world size, open it in a slicer; rig it; download a format it has or convert
  it to another; a new animation for a rigged one; the slicer for a 3MF print file; turn an image
  into 3D or edit it); each goes into the message box as a request. **View** on a chat card opens
  its result in the Studio.
- A task keeps the name it was submitted with in the Studio, the chat card and the job list; a
  later `wait` or `get` on it no longer renames it after that step. Every file saved for a task is
  kept with it, and the Studio opens the one that previews best (a GLB, then a 3MF, then an image).
- Ways to start a request without writing it from scratch: the Studio's **New** menu and the
  `/meshy` command offer Image to 3D (one image, or two to four views), Text to 3D, Generate an
  image and Edit an image; `/meshy` also offers Creative Lab, where the agent asks what to make of
  a photo. Picked images are saved under `meshy_input/` and referenced in the
  request, which goes into the message box in the interface's language for you to finish and send.
- A 3D viewer toolbar like Meshy's web app: Solid, Unlit and Lit render modes, the model's texture
  channels (base color, roughness, metallic, normal, emission, ambient occlusion) as thumbnails, a
  wireframe overlay, a skeleton view for rigged models, lighting strength and rotation, and display
  settings (grid, statistics, auto-rotate, reset view). Face, vertex and size statistics sit in the
  corner.
- 3MF in the viewer, in the Studio and as a workspace preview, read the way Meshy's web viewer
  reads it (build placement, components, material and vertex colours, flat shading, Z up), plus
  the filament painting Bambu Studio and Orca Slicer write, in the project's filament colours: a
  multi-color print shows its colours. A print painted finer than about 1.5 million pieces shows
  each triangle in the filament covering most of it. Negative volumes, modifiers and support
  blockers or enforcers of a slicer project are left out, as they are not printed.
- Animation playback for rigged and animated models: play / pause, a timeline, playback speed, and
  a pick of clips. A rigging result offers both its walking and running animations.
- Recent generations on the Meshy page: the models and images on your Meshy account that are still
  available (Meshy keeps generated files for 3 days), with a preview (animated ones play) and a way
  to continue in a new session.
- Services other plugins can use: `ctx.inject(['meshy'])` on the host (`version`, `status`,
  `tasks`, `models`, `ui`, `run`, `subscribe`) and `ctx.inject(['meshyUi'])` in the browser
  (`version`, `openTab`, `openStudioPage`). `run` takes CLI arguments and goes through the same
  approval as the `meshy` tool.
- A CC0 studio environment map (`assets/viewer-env.hdr`) for lighting 3D previews.

### Changed

- Each chat keeps its own CLI operation journal (`.meshy/sessions/<chat>/` in the workspace,
  handed to shell calls as `DSH_MESHY_STATE_DIR`), so chats sharing a workspace no longer show
  each other's tasks. Tasks in the earlier shared journal still appear in the chats of that
  workspace that already existed when they ran.
- `.glb` previews use the new viewer and studio lighting (neutral tone mapping, a single shadow
  light, sharper textures), frame the whole model, and are still read in 2 MB windows for models up
  to 256 MB. A failed load says why and offers a retry.
- Models without a thumbnail (saved files, rigging results) get one from the viewer the first time
  they are shown.
- Plugin Manager metadata and the documentation in English and Chinese describe the new surfaces
  and how to build on them.

## [0.3.7] - 2026-11-16

### Changed

- A shorter plugin description in Plugin Manager, in English and Chinese.
- The README shows the plugin in DeepSeek Harness: a model delivered in a chat with its 3D
  preview, and the Meshy page.

## [0.3.6] - 2026-11-11

### Changed

- Meshy skills 0.9.6. A model from a description now starts with a recommended reference image,
  shown for approval before the model is built from it; text-to-3d stays as the quicker
  alternative. The skill text is shorter and sticks to Meshy.
- Meshy CLI 0.8.5, the minimum the skills ask for since 0.9.5. It honors `HTTPS_PROXY`,
  `HTTP_PROXY` and `NO_PROXY`.

## [0.3.5] - 2026-11-09

### Added

- The plugin says when a newer version is out. dsh never updates a plugin it installed, so the
  Meshy page and Settings → Meshy now show a newer release with how to update (uninstall Meshy
  under Plugins, then add `meshy-dsh` again; the sign-in is kept) and a link to its notes, and a
  dot appears on the sidebar entry. A release is offered once it is a day old, when dsh's
  installer would actually pick it. The plugin checks npm (or npmmirror) at most every six hours,
  and only while Web or Desktop is open.
- Settings → Meshy shows the plugin version next to the CLI version.

## [0.3.4] - 2026-11-09

### Changed

- Meshy CLI 0.8.4: requests name the agent running the CLI in the User-Agent (`agent dsh` here).
- Published to npm through trusted publishing, with provenance; no npm token is stored anywhere.

## [0.3.3] - 2026-11-06

### Added

- Choose the models by project: Meshy CLI 0.8.3 adds `--texture-model` on image-to-3d and
  multi-image-to-3d, and the skills (meshy-3d-agent 0.9.4) pair geometry and texture models for
  each kind of project, with Meshy T2.5 or T2 and N1 for game assets and Meshy 6 Lite for drafts.
- Before the first paid create, the skills ask what the model is for when the request doesn't say.

### Changed

- The skills never read or edit the CLI's credential files, and read a 402
  `plan_upgrade_required` as a plan refusal rather than an empty balance.

## [0.3.2] - 2026-11-03

### Added

- Retexture with Meshy N1: Meshy CLI 0.8.2 adds `retexture create --ai-model meshy-n1`, a 2K base
  color texture from a style image or 1–4 views, with no text prompt and no PBR maps. The skills
  (meshy-3d-agent 0.9.1) say when to use it and which recipe flags to drop.

## [0.3.1] - 2026-11-03

### Fixed

- A sign-in refreshed elsewhere no longer leaves the agent's shell with a rejected token. The API
  ends the previous access token as soon as any process (a terminal, another agent) refreshes the
  login, and the plugin used to notice only on its next five-minute read; it now re-reads the
  session as soon as the credentials file changes.
- Meshy CLI 0.8.1: commands that need a refresh at the same time refresh once, a refresh that has
  started is always saved, a command whose token was replaced retries with the new one, and on
  Windows the key store waits for PowerShell to start.

## [0.3.0] - 2026-11-03

### Fixed

- Signing in once is enough. dsh runs the agent's shell in a sandbox that cannot write the Meshy
  CLI's credential store; when the access token expired (hourly), the CLI refreshed it there, could
  not save the result, and the API then ended the login, so a new session usually asked to sign in
  again. Agents also worked around the read-only store by moving the CLI's config into the
  workspace, which left a token copy there and a login no other session saw. The plugin now keeps
  the sign-in on the host: it refreshes the session on its side every few minutes and hands each
  shell call a current credential (`DSH_MESHY_CREDENTIAL`, `DSH_MESHY_REGION`,
  `DSH_MESHY_SUBJECT`); the refresh token never reaches the shell. The CLI's operation journal goes
  to `.meshy` in the session's workspace (`DSH_MESHY_STATE_DIR`), the one place the shell may write.

### Added

- The plugin ships the Meshy CLI (`meshy-cli` 0.8.0, a dependency) and gives every shell call its
  path and a Node.js to run it (`DSH_MESHY_CLI`, `DSH_MESHY_NODE`): no session installs the CLI or
  runs it through `npm exec`, and nothing is downloaded per session.
- `meshy_sign_in`, a tool the agent calls to sign the user in from a chat (QQ and other bridges):
  it starts the browser sign-in on the host, returns the link and code, and finishes on its own
  once the user approves.
- Settings → Meshy shows the signed-in account (name and email) for logins made with this
  version; the China site does not report it yet.

### Changed

- Skills from meshy-3d-agent 0.9.0 (Meshy CLI 0.8; in dsh they use the plugin's CLI and sign-in).
- The host no longer looks for `meshy` on PATH or falls back to `npm exec`, and does not pass an
  exported `MESHY_API_KEY` on to the CLI, matching what dsh does for the agent's shell.

## [0.2.1] - 2026-10-30

### Fixed

- The GLB preview opens models up to 256 MB. It read the whole file in one request, which dsh refuses
  above 32 MB; it now reads 2 MB windows, shows progress while loading, starts over if the file
  changes mid-read, and says when a model is over the limit.
- The account card shows how you signed in (browser or API key) instead of the masked access
  token, which was not an account name; the host no longer sends any part of the credential to
  the page.

## [0.2.0] - 2026-10-30

### Added

- A **Meshy** entry in the left sidebar (the official mono mark) opens a Meshy page: the account
  card and four example requests; picking one opens a new session with the request filled in.
- **Settings → Meshy** in Web and Desktop (also the plugin's page under Plugins): CLI version,
  sign-in state, site and credits with a top-up link; sign in with a link, a QR code and a
  copyable code, polled until approved or cancelled (two-step device flow, which needs Meshy CLI
  0.7.3 or later); sign out after a confirmation. Built from dsh's own UI components and theme
  tokens, so it follows the light and dark themes.
- Links follow the site: a signed-in account's, else the viewer's choice, else the China site for a
  mainland China time zone. China-site links go to meshy.cn, docs.meshy.cn and meshy.cn/pricing.
- An interactive 3D preview for `.glb` files in the right sidebar, with three.js loaded on first use:
  reset view, auto-rotate, file size and triangle count.
- The package now carries code: a host half (`lib/index.js`, four authenticated routes running the
  CLI with fixed arguments, inactive in tui and headless) and a browser half built from
  `src/client/` with tsdown and committed under `lib/`; CI checks the build is current.

## [0.1.1] - 2026-10-30

### Changed

- Skills from meshy-3d-agent 0.8.1 (Meshy CLI 0.7.3 or later). A user chatting with dsh from a
  phone through a chat bot can now sign in: the agent sends the sign-in link as its answer and
  finishes the login on the user's reply, instead of waiting in a turn the bot never delivers.
  The CLI is installed at most once, and the delivered model is also handed over with dsh's
  `present` tool.

## [0.1.0] - 2026-10-30

### Added

- First release: a configuration-only DeepSeek Harness bundle. Its patch mounts dsh's filesystem
  skill provider over `meshy-3d-generation` and `meshy-3d-printing`, vendored from
  meshy-3d-agent 0.8.0 (Meshy CLI 0.7, 0.7.1 or later). Plugin Manager metadata in English and Chinese, and
  the Meshy icon.
