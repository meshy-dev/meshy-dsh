window.__ModuleLoader__.load({ id: "meshy-dsh", factory: (require) => {

var module = { exports: {} }; var exports = module.exports;
Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });
let react = require("react");
let _deepseek_ai_dsh_client_ui_primitives = require("@deepseek-ai/dsh-client-ui-primitives");
let react_jsx_runtime = require("react/jsx-runtime");

// src/client/workbench.ts
const MESHY_CARD_PREFIX = "MESHY_CARD:";
/**
* What a task shows as: what it produced once it has finished (`kind`, read by the host from its
* output; `none` for a report such as a print check, which the Studio leaves out), and while it
* runs a guess from its name: a resource ending in "image" makes pictures, any other a model.
*/
function kindOf(row) {
	if (row.kind === "model" || row.kind === "image") return row.kind;
	if (row.kind === "none") return null;
	const resource = (row.resource ?? "").toLowerCase();
	if (!resource) return null;
	return /(?:^|-)image$/.test(resource) ? "image" : "model";
}
/** Classify a task into its UI lifecycle phase. */
function phaseOf(task) {
	if (task.submitError || task.journal === "failed") return "failed";
	const status = (task.status ?? "").toUpperCase();
	if (status === "SUCCEEDED" || status === "DONE" || status === "COMPLETED" || status === "OK") return "done";
	if (status === "FAILED" || status === "ERROR" || status === "EXPIRED") return "failed";
	if (status === "CANCELED" || status === "CANCELLED" || status === "INTERRUPTED") return "canceled";
	if (task.stale) return "canceled";
	return "active";
}
const RESOURCE_LABELS = {
	"text-to-3d": ["Text to 3D", "文生 3D"],
	"image-to-3d": ["Image to 3D", "图生 3D"],
	"multi-image-to-3d": ["Multi-image to 3D", "多图生 3D"],
	"text-to-image": ["Text to image", "文生图"],
	"image-to-image": ["Image edit", "图片编辑"],
	retexture: ["Retexture", "重新贴图"],
	remesh: ["Remesh", "重拓扑"],
	"uv-unwrap": ["UV unwrap", "UV 展开"],
	convert: ["Format conversion", "格式转换"],
	resize: ["Resize", "调整尺寸"],
	"model-edit": ["Model edit", "模型编辑"],
	"print-multi-color": ["Multi-color print", "多色打印"],
	"print-repair": ["Print repair", "打印修复"],
	"print-analyze": ["Print check", "打印检查"],
	"print-split": ["Split into parts", "拆分部件"],
	relief: ["Relief", "浮雕"],
	rig: ["Rigging", "骨骼绑定"],
	"rig-check": ["Rigging check", "骨骼绑定检查"],
	animate: ["Animation", "动画"],
	"text-to-motion": ["Text to motion", "文生动作"],
	"video-to-motion": ["Video to motion", "视频生动作"],
	"multi-color-print": ["Multi-color print", "多色打印"],
	"repair-printability": ["Print repair", "打印修复"],
	"auto-split": ["Split into parts", "拆分部件"],
	rigging: ["Rigging", "骨骼绑定"],
	animation: ["Animation", "动画"]
};
/**
* What a motion clip is, for its card: its type and length (`Text to motion · 3 s`, `文生动作 · 3 秒`),
* or the type alone while the length is unknown.
*/
function motionLabel(item, locale = "en") {
	const label = resourceLabel(item.resource, locale);
	const length = motionLength(item.motion, locale);
	return length ? `${label} · ${length}` : label;
}
/**
* Whether a task's motion clip has nothing for the 3D viewer to play: a text to motion clip (FBX or
* BVH, a skeleton alone), or a motion whose GLB is not known yet. The Studio, My assets and a file's
* preview show a note and the step to put it on a character instead. A video to motion clip has a
* `motion` GLB (the motion on a stand-in character) and plays; so does one whose link is gone but
* whose GLB (`file`) is in the workspace.
*/
function motionWithoutModel(item) {
	return (Boolean(item.motion) || MOTION_RESOURCES.has((item.resource ?? "").toLowerCase())) && !(item.variants ?? []).includes("motion") && !/\.glb$/i.test(item.file ?? "");
}
/** A motion clip's length to a tenth of a second (`4.5 s`, `4.5 秒`), or null while unknown. */
function motionLength(motion, locale = "en") {
	const ms = motion?.durationMs;
	if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return null;
	return `${Math.round(ms / 100) / 10} ${locale === "zh" ? "秒" : "s"}`;
}
/** A short, localized name for a task resource. */
function resourceLabel(resource, locale = "en", stage) {
	if (!resource) return "";
	const pair = RESOURCE_LABELS[resource.toLowerCase()];
	const base = pair ? pair[locale === "zh" ? 1 : 0] : resource;
	if (resource === "text-to-3d" && stage === "preview") return locale === "zh" ? "文生 3D · 白模" : "Text to 3D · Preview";
	if (resource === "text-to-3d" && stage === "refine") return locale === "zh" ? "文生 3D · 贴图" : "Text to 3D · Refine";
	return base;
}
function clip(text, maxLen) {
	const clean = text.trim().replace(/\s+/g, " ");
	return clean.length > maxLen ? `${clean.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…` : clean;
}
/** The file name without directories or extension. */
function baseName(file) {
	if (!file) return "";
	return (file.replace(/\\/g, "/").split("/").filter(Boolean).pop() ?? "").replace(/\.[^.]+$/, "");
}
/** A concise display title: the given title, a saved file's name, the prompt, then the resource. */
function titleOf(task, maxLen = 56, locale = "en") {
	const explicit = task.title ?? task.name;
	if (explicit && explicit.trim()) return clip(explicit, maxLen);
	const fromFile = baseName(task.localFile ?? task.file);
	if (fromFile) return clip(fromFile, maxLen);
	if (task.prompt && task.prompt.trim()) return clip(task.prompt, maxLen);
	if (task.resource) return resourceLabel(task.resource, locale);
	if (task.type) return task.type;
	if (task.taskId) return task.taskId.slice(0, 12);
	return "Meshy";
}
/** Format a compact relative timestamp in English or Chinese. */
function agoText(ts, now = Date.now(), locale = "en") {
	if (typeof ts !== "number" || !Number.isFinite(ts) || ts <= 0) return "";
	const diffSec = Math.max(0, Math.floor((now - ts) / 1e3));
	if (diffSec < 45) return locale === "zh" ? "刚刚" : "just now";
	const diffMin = Math.floor(diffSec / 60);
	if (diffMin < 60) return locale === "zh" ? `${diffMin} 分钟前` : `${diffMin}m ago`;
	const diffHr = Math.floor(diffMin / 60);
	if (diffHr < 24) return locale === "zh" ? `${diffHr} 小时前` : `${diffHr}h ago`;
	const diffDay = Math.floor(diffHr / 24);
	if (diffDay < 30) return locale === "zh" ? `${diffDay} 天前` : `${diffDay}d ago`;
	const diffMo = Math.floor(diffDay / 30);
	return locale === "zh" ? `${diffMo} 个月前` : `${diffMo}mo ago`;
}
/**
* Extract the `MESHY_CARD: {...}` trailer that tool results carried before 0.4.0 and strip it
* from the text. Returns `{ card: null, body }` when it is missing or malformed.
*/
function parseMeshyCard(text) {
	if (!text) return {
		card: null,
		body: ""
	};
	const lines = text.split(/\r?\n/);
	for (let i = lines.length - 1; i >= 0; i--) {
		const trimmed = lines[i].trim();
		if (!trimmed.startsWith("MESHY_CARD:")) continue;
		const jsonPart = trimmed.slice(11).trim();
		if (!jsonPart.startsWith("{")) continue;
		try {
			const value = JSON.parse(jsonPart);
			if (typeof value === "object" && value !== null && !Array.isArray(value)) return {
				card: value,
				body: lines.filter((_, idx) => idx !== i).join("\n").trim()
			};
		} catch {}
	}
	return {
		card: null,
		body: text.trim()
	};
}
/** The card of a settled tool result: `result.meta` first, the legacy trailer otherwise. */
function cardOf(meta, text) {
	if (meta && typeof meta === "object" && !Array.isArray(meta)) {
		const value = meta;
		if (typeof value.tool === "string" || typeof value.taskId === "string" || typeof value.status === "string") return {
			card: value,
			body: parseMeshyCard(text).body
		};
	}
	return parseMeshyCard(text);
}
function targetRef(target, locale) {
	if (target.file && target.taskId) return `${target.file} (${locale === "zh" ? "任务" : "task"} ${target.taskId})`;
	if (target.file) return target.file;
	if (target.taskId) return locale === "zh" ? `任务 ${target.taskId}` : `task ${target.taskId}`;
	if (target.title) return `"${target.title}"`;
	return locale === "zh" ? "当前模型" : "this model";
}
/** A ready-to-edit prompt for a follow-up Meshy action on one asset. */
function actionPrompt(kind, target, locale = "en") {
	const ref = targetRef(target, locale);
	const zh = locale === "zh";
	switch (kind) {
		case "refine": return zh ? `给白模 ${ref} 生成 PBR 贴图（Refine）。` : `Refine the preview model ${ref} with PBR textures.`;
		case "retexture": return zh ? `给 ${ref} 重新生成贴图，风格：` : `Retexture ${ref} in this style: `;
		case "remesh": return zh ? `给 ${ref} 重拓扑，要布线干净、能直接用于游戏。` : `Remesh ${ref} to clean, game-ready topology.`;
		case "uvUnwrap": return zh ? `给 ${ref} 重新展开 UV，输出一个可以拿到别的软件里做贴图的白模。` : `Unwrap new UVs for ${ref} and give me an untextured model, ready to texture in another app.`;
		case "rigBiped": return zh ? `给人形角色 ${ref} 绑定骨骼，带手指。` : `Rig the humanoid character ${ref}, with finger bones.`;
		case "rigQuadruped": return zh ? `给四足动物 ${ref} 绑定骨骼。` : `Rig the four-legged animal ${ref}.`;
		case "animate": return zh ? `给绑好骨骼的 ${ref} 换一个动画：` : `Give the rigged ${ref} another animation: `;
		case "motionText": return zh ? `给绑好骨骼的 ${ref} 做一个动作：` : `Make the rigged ${ref} do this motion: `;
		case "applyMotion": return zh ? `把动作 ${ref} 套到绑好骨骼的人形角色上：` : `Apply the motion ${ref} to a rigged humanoid character: `;
		case "print": return zh ? `把 ${ref} 处理成可以直接 3D 打印的模型。` : `Prepare ${ref} for 3D printing.`;
		case "printCheck": return zh ? `检查 ${ref} 能不能直接 3D 打印。` : `Check whether ${ref} is ready to 3D print.`;
		case "printRepair": return zh ? `修复 ${ref} 的打印问题（破洞、非流形边等）。` : `Repair ${ref} for 3D printing (holes, non-manifold edges).`;
		case "multiColor": return zh ? `把 ${ref} 做成多色打印的 3MF，颜色数：` : `Make a multi-color 3MF of ${ref} for printing, with this many colors: `;
		case "splitParts": return zh ? `把 ${ref} 拆成可以分别打印的部件：` : `Split ${ref} into separately printable parts: `;
		case "resize": return zh ? `把 ${ref} 调整到实际尺寸，高度：` : `Resize ${ref} to real-world size, height: `;
		case "slicer": return zh ? `在我的切片软件里打开 ${ref}。` : `Open ${ref} in my slicer.`;
		case "imageTo3d": return zh ? `用图片 ${ref} 生成带贴图的 3D 模型。` : `Turn the image ${ref} into a textured 3D model.`;
		case "editImage": return zh ? `修改图片 ${ref}：` : `Edit the image ${ref}: `;
		case "export": {
			const format = target.format ? target.format.toUpperCase() : "";
			if (!format) return actionPrompt("convert", target, locale);
			return zh ? `把 ${ref} 导出为 ${format} 格式，保存到工作区。` : `Export ${ref} as ${format} and save it to the workspace.`;
		}
		case "convert": return zh ? `把 ${ref} 转换为其他格式：` : `Convert ${ref} to `;
		case "useInSession": {
			const namePart = target.title ? zh ? `「${target.title}」` : `"${target.title}" ` : "";
			const resPart = target.resource ? ` (${target.resource})` : "";
			return zh ? `继续处理我的 Meshy 模型 ${namePart}${ref}${resPart}：` : `Continue working with my Meshy model ${namePart}${ref}${resPart}: `;
		}
	}
}
/**
* A rigged humanoid's motion menu in the Studio: a motion described in words, or taken from a
* video of a person (`motionVideo`, which picks the video first).
*/
const MOTION_STEPS = ["motionText", "motionVideo"];
/**
* A rigged character's lead step in the Studio. A rig known to be four-legged asks for another
* animation, which the agent answers from the animation library, since Meshy puts a generated
* motion on a humanoid only; a humanoid, or a rig of unknown kind, gets the motion menu.
*/
function motionLead(rigType) {
	return rigType === "quadruped" ? "animate" : MOTION_STEPS;
}
/**
* Put a prompt in the session composer: replace a draft known to be empty, otherwise insert it
* at the caret (on a new line after existing text), so a draft is never overwritten. Without a
* composer, copy it to the clipboard.
*/
async function putInComposer(bridge, prompt) {
	const actions = bridge.inputActions;
	if (actions) try {
		if (bridge.draftEmpty === true && typeof actions.setDraft === "function") {
			actions.setDraft(prompt);
			return "composer";
		}
		if (typeof actions.captureInsertion === "function" && typeof actions.insertText === "function") {
			const text = bridge.draftEmpty === false ? `\n${prompt}` : prompt;
			if (actions.insertText(text, actions.captureInsertion()) !== false) return "composer";
		}
	} catch {}
	if (bridge.copy) try {
		if (await bridge.copy(prompt)) return "copied";
	} catch {}
	return "none";
}
/** Parse a preview tab's `dsh-resource://file/session/<id>/<path>` address. */
function sessionFileOf(address) {
	const m = /^dsh-resource:\/\/file\/session\/([^/?#]+)\/([^?#]+)/.exec(address);
	if (!m) return void 0;
	try {
		return {
			sessionId: decodeURIComponent(m[1]),
			path: m[2].split("/").map(decodeURIComponent).join("/")
		};
	} catch {
		return;
	}
}
/** The `dsh-resource://` address of a workspace-relative file in a session. */
function fileAddress(sessionId, path) {
	const rel = path.replace(/\\/g, "/").replace(/^\.\//, "");
	return `dsh-resource://file/session/${encodeURIComponent(sessionId)}/${rel.split("/").map(encodeURIComponent).join("/")}`;
}
/** Format a workspace-relative path for compact display. */
function displayPath(filePath, cwd) {
	const norm = filePath.replace(/\\/g, "/").trim();
	if (!norm) return "";
	let rel = norm;
	if (cwd) {
		const normCwd = cwd.replace(/\\/g, "/").replace(/\/+$/, "");
		if (normCwd && rel.startsWith(`${normCwd}/`)) rel = rel.slice(normCwd.length + 1);
	}
	return rel.replace(/^\.\//, "");
}
/**
* The asset a Studio target names: by task (and file, for multi-image tasks), else by file, the
* one it shows first and then any other file a task saved (a rig's walking GLB is the rig's). A
* task with no asset of its own (the API answered 404 and its saved model shows as a file) is
* found by its file.
*/
function findAsset(assets, target) {
	if (!target) return void 0;
	const file = target.file ? displayPath(target.file) : null;
	if (target.taskId) {
		const own = assets.filter((a) => a.taskId === target.taskId);
		const hit = file && own.find((a) => a.file && displayPath(a.file) === file) || own[0];
		if (hit || !file) return hit;
	}
	if (!file) return void 0;
	return assets.find((a) => a.file && displayPath(a.file) === file) ?? assets.find((a) => a.files.includes(file));
}
/** Resources whose output is a rigged or animated character. */
const ANIMATED_RESOURCES = /* @__PURE__ */ new Set([
	"rig",
	"animate",
	"rigging",
	"animation"
]);
/** GLB variants that carry an animation clip. */
const ANIMATED_VARIANTS = /* @__PURE__ */ new Set([
	"animation",
	"walking",
	"running",
	"motion"
]);
/** Tasks that make a motion clip without a character. */
const MOTION_RESOURCES = /* @__PURE__ */ new Set(["text-to-motion", "video-to-motion"]);
/** Workspace files that by their name hold a rig or an animation. */
const ANIMATED_FILE = /(?:^|[-_/])(rigged|walking|running|animation|animated|anim)(?:[-_.]|$)/i;
const rigTypeOf = (value) => value === "biped" || value === "quadruped" ? value : null;
/** A submit that never got a task id after this long is dead (its process ended). */
const DEAD_SUBMIT_MS = 9e5;
const hiddenPath = (rel) => rel.startsWith(".") || rel.includes("/.");
/**
* The Studio's assets, running first, then newest first: task outputs (models and images;
* analyses and print checks are left out) plus workspace `.glb` files no task saved. A
* workspace can be shared by many sessions, so a file only counts as this session's when it
* changed after the session's first Meshy task, or when it was opened explicitly (`include`);
* files under hidden directories never count on their own.
*/
function assetsOf(tasks, models, locale = "en", options = {}) {
	const now = options.now ?? Date.now();
	const out = [];
	const claimed = /* @__PURE__ */ new Set();
	const claims = /* @__PURE__ */ new Map();
	for (const row of tasks) if (row.localFile) claims.set(displayPath(row.localFile), (claims.get(displayPath(row.localFile)) ?? 0) + 1);
	const byTask = new Map(tasks.filter((r) => r.taskId).map((r) => [r.taskId, r]));
	let since = Infinity;
	const orphaned = /* @__PURE__ */ new Set();
	for (const row of tasks) {
		const kind = kindOf(row);
		if (!kind) continue;
		const phase = phaseOf(row);
		const file = row.localFile ?? null;
		if (row.stale && !file && phase !== "done") continue;
		if (!row.taskId && phase === "active" && now - (row.startedAt ?? 0) > DEAD_SUBMIT_MS) continue;
		if (!row.status && row.readError && /\b404\b|not found/i.test(row.readError)) {
			for (const f of [file, ...row.files ?? []]) if (f) orphaned.add(displayPath(f));
			continue;
		}
		since = Math.min(since, row.startedAt || row.createdAt || Infinity);
		const files = [...new Set([file, ...row.files ?? []].filter((f) => Boolean(f)).map((f) => displayPath(f)))];
		for (const f of files) claimed.add(f);
		const stage = row.stage === "preview" || row.type === "text-to-3d-preview" ? "preview" : row.stage === "refine" || row.type === "text-to-3d-refine" ? "refine" : null;
		const parent = row.parentTaskId ? byTask.get(row.parentTaskId) : void 0;
		const derived = ANIMATED_RESOURCES.has((row.resource ?? "").toLowerCase());
		const title = !(row.title ?? row.name ?? row.prompt) && parent && derived ? `${titleOf(parent, 48, locale)} · ${resourceLabel(row.resource, locale)}` : titleOf(row, 64, locale);
		const variants = row.variants ?? [];
		const rigType = rigTypeOf(row.rigType) ?? (derived ? rigTypeOf(parent?.rigType) : null);
		const base = {
			key: row.taskId ? `task:${row.taskId}` : `op:${row.id}`,
			kind,
			phase,
			title,
			resource: row.resource,
			taskId: row.taskId,
			stage,
			file,
			files,
			thumbnail: row.thumbnail ?? (derived ? parent?.thumbnail ?? null : null),
			input: row.input ?? null,
			progress: typeof row.progress === "number" ? Math.max(0, Math.min(100, Math.round(row.progress))) : null,
			credits: typeof row.credits === "number" ? row.credits : null,
			at: row.createdAt ?? row.startedAt ?? 0,
			formats: row.formats ?? [],
			parentTaskId: row.parentTaskId ?? null,
			error: row.error ?? row.submitError ?? null,
			shared: Boolean(file && (claims.get(displayPath(file)) ?? 0) > 1),
			variants,
			animated: derived || variants.some((v) => ANIMATED_VARIANTS.has(v)),
			rigType,
			motion: row.motion ?? (MOTION_RESOURCES.has((row.resource ?? "").toLowerCase()) ? {
				format: null,
				durationMs: null
			} : null),
			withheld: Boolean(row.withheld),
			region: row.region
		};
		const images = kind === "image" ? [...new Set([file, ...row.files ?? []].filter((f) => Boolean(f)))] : [];
		if (images.length > 1) images.forEach((f, i) => {
			out.push({
				...base,
				key: i === 0 ? base.key : `${base.key}#${i}`,
				file: f,
				title: i === 0 ? base.title : `${base.title} (${i + 1})`,
				thumbnail: i === 0 ? base.thumbnail : null,
				credits: i === 0 ? base.credits : null
			});
		});
		else out.push(base);
	}
	for (const m of models) {
		const rel = displayPath(m.file);
		if (claimed.has(rel)) continue;
		if (!(options.include?.has(rel) || orphaned.has(rel) || !hiddenPath(rel) && m.mtimeMs >= since - 6e4)) continue;
		out.push({
			key: `file:${rel}`,
			kind: "model",
			phase: "done",
			title: baseName(rel) || rel,
			resource: null,
			taskId: null,
			stage: null,
			file: rel,
			files: [rel],
			thumbnail: null,
			input: null,
			progress: null,
			credits: null,
			at: m.mtimeMs,
			formats: [/\.3mf$/i.test(rel) ? "3mf" : "glb"],
			parentTaskId: null,
			error: null,
			shared: false,
			variants: [],
			animated: ANIMATED_FILE.test(rel),
			rigType: null,
			motion: null,
			withheld: false
		});
	}
	const rank = (a) => a.phase === "active" ? 0 : 1;
	out.sort((a, b) => rank(a) - rank(b) || b.at - a.at);
	return out;
}
/** The Studio's four entries, in menu order. Image entries ask for images first. */
const ENTRIES = [
	{
		id: "imageTo3d",
		images: { max: 4 }
	},
	{ id: "textTo3d" },
	{ id: "textToImage" },
	{
		id: "editImage",
		images: { max: 5 }
	}
];
/**
* The `/meshy` command's entries: the Studio's, plus Creative Lab (a photo made into a printable
* keepsake), which the agent walks through product by product, so it has no place in the Studio.
*/
const COMMAND_ENTRIES = [...ENTRIES, {
	id: "creativeLab",
	images: { max: 1 }
}];
/**
* A rigged character's motion taken from a video of a person: the Studio's own step for a rigged
* humanoid, never a menu entry, since its request names the character it is for.
*/
const MOTION_VIDEO = {
	id: "motionVideo",
	video: true
};
/** dsh's file mention for a workspace path: `@path`, quoted when the path has whitespace. */
function mention(path) {
	return /\s/.test(path) ? `@"${path}"` : `@${path}`;
}
/**
* The request an entry puts in the composer, with the saved images named first. A video is named
* as its path, not as a file mention: the agent hands the path to the CLI, which reads the file.
*/
function entryPrompt(id, files, locale, target = {}) {
	const zh = locale === "zh";
	const lead = files.length > 0 ? `${files.map(mention).join(" ")} ` : "";
	switch (id) {
		case "imageTo3d": return lead + (files.length > 1 ? zh ? "用这几张图片生成 3D 模型，它们是同一个物体的不同角度。" : "Make a 3D model from these images. They show the same object from different angles." : zh ? "用这张图片生成 3D 模型。" : "Make a 3D model from this image.");
		case "textTo3d": return zh ? "生成一个 3D 模型：" : "Make a 3D model of ";
		case "textToImage": return zh ? "生成一张图片：" : "Make an image of ";
		case "editImage": return lead + (zh ? "修改这张图片：" : "Edit this image: ");
		case "creativeLab": return lead + (zh ? "用这张照片在 Meshy 创意工坊做一个可以打印的小物件：先列出可以做哪些，再问我选哪个。" : "Make a printable keepsake from this photo with Meshy Creative Lab: list what it can make first, then ask me which one.");
		case "motionVideo": {
			const ref = targetRef(target, locale);
			const video = files[0] ?? "";
			return zh ? `照着视频 ${video} 里人物的动作，给绑好骨骼的 ${ref} 做一个动作。` : `Make the rigged ${ref} move like the person in the video ${video}.`;
		}
	}
}
/**
* One entry, start to finish: pick and save its images or its video (when it takes any), then put
* its request in the composer. Nothing is sent: the user reads the request, adds to it, and sends
* it. `target` is the model a Studio step's request names.
*/
async function runEntry(entry, locale, io, target) {
	let files = [];
	const max = entry.video ? 1 : entry.images?.max ?? 0;
	if (max > 0) {
		const picked = await io.pick(max > 1, entry.video ? "video" : "image");
		if (picked.length === 0) return { status: "cancelled" };
		if (picked.length > max) return {
			status: "tooMany",
			max
		};
		io.onSaving?.();
		try {
			files = await Promise.all(picked.map((f) => io.save(f)));
		} catch (err) {
			return {
				status: "failed",
				message: String(err?.message ?? err)
			};
		}
	}
	return { status: await io.put(entryPrompt(entry.id, files, locale, target)) };
}

// src/client/sites.ts
const SITES = {
	global: {
		web: "https://www.meshy.ai",
		docs: "https://docs.meshy.ai",
		host: "meshy.ai"
	},
	cn: {
		web: "https://meshy.cn",
		docs: "https://docs.meshy.cn",
		host: "meshy.cn"
	}
};
/** What every link from DeepSeek Harness to a Meshy site carries, so Meshy can tell its visits and subscriptions apart. */
const UTM_SOURCE = "dsh";
/** meshy.ai, meshy.cn or one of their subdomains (www, docs, the sign-in page's). */
function isMeshyHost(host) {
	return ["meshy.ai", "meshy.cn"].some((domain) => host === domain || host.endsWith(`.${domain}`));
}
/**
* A link out to a Meshy site, with `utm_source=dsh` added to what it already asks for (a sign-in
* link keeps its code). Any other link, or one that does not parse, is returned as it is.
*/
function tagged(url) {
	let parsed;
	try {
		parsed = new URL(url);
	} catch {
		return url;
	}
	if (!/^https?:$/.test(parsed.protocol) || !isMeshyHost(parsed.hostname)) return url;
	parsed.searchParams.set("utm_source", "dsh");
	return parsed.toString();
}
/** A page of the account's own Meshy website (meshy.ai or meshy.cn), tagged: `siteUrl('cn', '/pricing')`. */
function siteUrl(site, path = "") {
	return tagged(SITES[site].web + path);
}
/** Open the owner's task, even when the model hasn't been published. */
function modelPreviewUrl(site, taskId) {
	return siteUrl(site, `/workspace?select_task=${encodeURIComponent(taskId)}`);
}

// src/client/model-access.ts
const UNKNOWN_PLAN = {
	plan: null,
	unmetered: null
};
/** The plan in a host answer: `/api/meshy.access`, an `access=1` recheck, a `links_withheld` 403. */
function planFrom(data) {
	const d = data;
	return {
		plan: typeof d?.plan === "string" && d.plan ? d.plan : null,
		unmetered: typeof d?.unmetered === "boolean" ? d.unmetered : null
	};
}
function modelAccess(withheld, plan) {
	if (!withheld) return "open";
	if (!plan) return "pending";
	return plan.unmetered === true ? "open" : "restricted";
}
function withheldCase(plan) {
	if (plan.unmetered !== false) return "unknown";
	return plan.plan === "free" || plan.plan === "starter" ? plan.plan : "other";
}

// src/client/sign-in-reads.ts
/**
* What `read` gives, or undefined when the sign-in changed while it was read: that answer, or that
* failure, is the previous account's (its balance, its assets), and is neither shown nor kept.
* `revision` counts the sign-ins and sign-outs (common.tsx notifyAuthChanged).
*/
async function readForSignIn(revision, read) {
	const signIn = revision();
	try {
		const value = await read();
		return revision() === signIn ? value : void 0;
	} catch (err) {
		if (revision() !== signIn) return void 0;
		throw err;
	}
}

// src/client/common.tsx
const GLB_ID = "meshy-dsh/glb";
const PAGE_ID = "meshy";
const TASKS_ID = "meshy-dsh/tasks";
const TASKS_KIND = "meshy";
const PACKAGE = "meshy-dsh";
const REPO = "https://github.com/meshy-dev/meshy-dsh";
const RELEASES = `${REPO}/releases/tag`;
const UPDATE_POLL_MS = 216e5;
/** Read workspace files in 2 MiB windows up to 256 MiB. */
const WINDOW = 2 << 20;
const MAX_GLB = 256 << 20;
const CN_ZONES = /* @__PURE__ */ new Set([
	"Asia/Shanghai",
	"Asia/Chongqing",
	"Asia/Chungking",
	"Asia/Harbin",
	"Asia/Urumqi",
	"Asia/Kashgar",
	"PRC"
]);
function guessSite() {
	try {
		return CN_ZONES.has(Intl.DateTimeFormat().resolvedOptions().timeZone) ? "cn" : "global";
	} catch {
		return "global";
	}
}
/** A tiny observable value for module-level state shared by components. */
function observable(initial) {
	let value = initial;
	const listeners = /* @__PURE__ */ new Set();
	return {
		get: () => value,
		set(next) {
			if (Object.is(next, value)) return;
			value = next;
			for (const notify of listeners) notify();
		},
		subscribe(notify) {
			listeners.add(notify);
			return () => {
				listeners.delete(notify);
			};
		}
	};
}
const site = observable(guessSite());
const setSite = (next) => site.set(next);
const useSite = () => (0, react.useSyncExternalStore)(site.subscribe, site.get);
function docsUrl(s) {
	return tagged(s === "global" && /^zh/i.test(globalThis.navigator?.language ?? "") ? `${SITES.global.docs}/zh` : SITES[s].docs);
}
const plugin = observable(void 0);
async function readPlugin() {
	try {
		const { status, data } = await api("meshy.update");
		if (status === 200 && typeof data?.version === "string") plugin.set({
			version: data.version,
			update: typeof data.update === "string" ? data.update : null
		});
	} catch {}
}
const usePlugin = () => (0, react.useSyncExternalStore)(plugin.subscribe, plugin.get);
const authRevision = observable(0);
const notifyAuthChanged = () => authRevision.set(authRevision.get() + 1);
const useAuthRevision = () => (0, react.useSyncExternalStore)(authRevision.subscribe, authRevision.get);
/** The sign-in revision now, outside rendering: what a read checks when it lands (sign-in-reads.ts). */
const authRevisionNow = () => authRevision.get();
const PLAN_KEPT_MS = 3e5;
const UNKNOWN_PLAN_KEPT_MS = 3e4;
const planState = observable({ revision: -1 });
/** The last read of the plan: under which sign-in, and until when it stands. */
let planRead;
/**
* Read the signed-in account's plan from the host, unless it was read under this sign-in in the
* last few minutes; `again` reads it now. Only this read sets it: a task's own answer (the plan of
* the profile it was made with, or a download Meshy refused for that task) stays with its stage.
*/
function readPlan(again = false) {
	const revision = authRevisionNow();
	if (!again && planRead?.revision === revision && Date.now() < planRead.until) return;
	const read = {
		revision,
		until: Date.now() + PLAN_KEPT_MS
	};
	planRead = read;
	const settle = (plan) => {
		if (plan.unmetered === null) read.until = Date.now() + UNKNOWN_PLAN_KEPT_MS;
		notePlan(revision, plan);
	};
	readForSignIn(authRevisionNow, () => api("meshy.access")).then((answer) => {
		if (answer) settle(answer.status === 200 ? planFrom(answer.data) : UNKNOWN_PLAN);
	}).catch(() => settle(UNKNOWN_PLAN));
}
function notePlan(revision, plan) {
	if (revision !== authRevisionNow()) return;
	const was = planState.get();
	if (was.revision === revision && was.plan?.plan === plan.plan && was.plan?.unmetered === plan.unmetered) return;
	planState.set({
		revision,
		plan
	});
}
/** The plan of the account signed in, undefined until read. Read only while `wanted` (a withheld model is in view). */
function usePlan(wanted = true) {
	const revision = useAuthRevision();
	const state = (0, react.useSyncExternalStore)(planState.subscribe, planState.get);
	(0, react.useEffect)(() => {
		if (wanted) readPlan();
	});
	return state.revision === revision ? state.plan : void 0;
}
let workspaceFilesRef;
let startSessionRef;
let openBundleRef;
let sidebarRightRef;
let selectPanelRef;
const setWorkspaceFiles = (wf) => {
	workspaceFilesRef = wf;
};
const setStartSession = (fn) => {
	startSessionRef = fn;
};
const getStartSession = () => startSessionRef;
const setOpenBundle = (fn) => {
	openBundleRef = fn;
};
const getOpenBundle = () => openBundleRef;
const setSidebarRight = (s) => {
	sidebarRightRef = s;
};
const setSelectPanel = (fn) => {
	selectPanelRef = fn;
};
/** The Session the right sidebar currently shows. */
const mountedSession = () => sidebarRightRef?.mounted?.getSnapshot();
/** Open the left-sidebar Meshy page. */
function openMeshyPage() {
	try {
		selectPanelRef?.(PAGE_ID);
	} catch {}
}
/** A sign-in asked for from a stage, which the Meshy page opens its settings for (studio-page.tsx MeshyPage). */
const signInAsked = observable(false);
function askSignIn() {
	signInAsked.set(true);
	openMeshyPage();
}
const useSignInAsked = () => (0, react.useSyncExternalStore)(signInAsked.subscribe, signInAsked.get);
const signInShown = () => signInAsked.set(false);
/** The pane each chat's Studio tab sits in, as the tab reports it (dsh reuses a tab only within its pane). */
const studioPanes = /* @__PURE__ */ new Map();
/** Record where a chat's Studio tab is, until the tab closes (its signal aborts). */
function rememberStudioPane(sessionId, paneId, signal) {
	if (!sessionId || !paneId || signal?.aborted) return;
	const entry = {
		paneId,
		signal
	};
	studioPanes.set(sessionId, entry);
	signal?.addEventListener("abort", () => {
		if (studioPanes.get(sessionId) === entry) studioPanes.delete(sessionId);
	}, { once: true });
}
/**
* Open (or reveal) the right-sidebar Meshy Studio for the mounted Session, optionally selecting
* one asset through the tab's navigation params, without taking focus from the composer. A Studio
* already open in another pane is revealed there rather than opened a second time.
*/
function openStudio(sessionId, target) {
	const sidebar = sidebarRightRef;
	if (!sidebar) return false;
	const mounted = sidebar.mounted?.getSnapshot();
	if (sessionId && mounted && mounted !== sessionId) return false;
	const active = typeof document !== "undefined" ? document.activeElement : null;
	const editable = Boolean(active && (active.isContentEditable || active.tagName === "TEXTAREA" || active.tagName === "INPUT"));
	const known = studioPanes.get(sessionId ?? mounted ?? "");
	const paneId = known && !known.signal?.aborted ? known.paneId : void 0;
	const params = target ? { params: { target } } : {};
	try {
		sidebar.openTab(TASKS_KIND, paneId ? {
			...params,
			paneId
		} : params);
	} catch {
		if (!paneId) return false;
		try {
			sidebar.openTab(TASKS_KIND, params);
		} catch {
			return false;
		}
	}
	if (editable && active && typeof requestAnimationFrame === "function") requestAnimationFrame(() => {
		if (document.activeElement !== active && active.isConnected) try {
			active.focus({ preventScroll: true });
		} catch {}
	});
	return true;
}
/** Open a workspace file in its own dsh document tab (images use dsh's image preview). */
function openFileTab(sessionId, file, open) {
	const fn = open ?? sidebarRightRef?.openResource?.bind(sidebarRightRef);
	if (!fn) return false;
	try {
		fn(fileAddress(sessionId, file), { preferNewPane: true });
		return true;
	} catch {
		return false;
	}
}
function insertPrompt(prompt, composer) {
	return putInComposer({
		inputActions: composer.inputActions,
		draftEmpty: composer.draftEmpty,
		copy: _deepseek_ai_dsh_client_ui_primitives.writeClipboard
	}, prompt);
}
async function api(path, body, signal) {
	const res = await fetch(`api/${path}`, body === void 0 ? {
		cache: "no-store",
		signal
	} : {
		method: "POST",
		cache: "no-store",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(body)
	});
	return {
		status: res.status,
		data: await res.json().catch(() => ({}))
	};
}
var TooLarge = class extends Error {
	size;
	constructor(size) {
		super("too large");
		this.size = size;
	}
};
/** A task model the host does not download on this plan (model-access.ts): the website shows it. */
var LinksWithheld = class extends Error {
	taskId;
	plan;
	constructor(taskId, message, plan = UNKNOWN_PLAN) {
		super(message);
		this.taskId = taskId;
		this.plan = plan;
	}
};
/** A task model the sign-in has no access to download; signing in again gives it. */
var DownloadAuth = class extends Error {};
/** Read a workspace file window by window through dsh's `workspaceFiles` Remote. */
async function readWindows(address, signal, progress) {
	const file = sessionFileOf(address);
	if (!file || !workspaceFilesRef) throw new Error(`cannot read ${address}`);
	let chunks = [];
	let offset = 0;
	let version;
	let length = WINDOW;
	for (;;) {
		const res = await workspaceFilesRef.readBytes(file.sessionId, file.path, { range: {
			offset,
			length
		} }, signal);
		signal.throwIfAborted();
		if (!res.ok) {
			const limit = res.error.details?.limit;
			if (res.error.code === "workspace-file/too-large" && limit && limit < length) {
				length = limit;
				continue;
			}
			throw new Error(res.error.message ?? res.error.code);
		}
		const w = res.value;
		if (version !== void 0 && w.version !== version) {
			chunks = [];
			offset = 0;
			version = void 0;
			continue;
		}
		version = w.version;
		if ((w.bytes ?? 0) > 268435456) throw new TooLarge(w.bytes);
		chunks.push(w.data);
		offset += w.data.byteLength;
		if (offset > 268435456) throw new TooLarge(offset);
		progress?.(offset, w.bytes ?? offset);
		if (w.eof || w.data.byteLength === 0) break;
	}
	const data = new Uint8Array(offset);
	let at = 0;
	for (const c of chunks) {
		data.set(c, at);
		at += c.byteLength;
	}
	return {
		data,
		version
	};
}
/** The last few remote models, so switching between them in the Studio does not download again. */
const remoteModels = /* @__PURE__ */ new Map();
const REMOTE_MODELS_KEPT = 3;
/** GLB bytes: workspace files through dsh's reader, remote tasks and Showcase works through `/api/meshy.model`, Showcase films through `/api/meshy.film`. */
async function fetchModelBytes(source, signal, progress) {
	if (source.kind === "address") return readWindows(source.address, signal, progress);
	if (source.kind === "file" && workspaceFilesRef) return readWindows(fileAddress(source.sessionId, source.file), signal, progress);
	const revision = authRevisionNow();
	const cacheKey = source.kind === "task" ? `${revision}:${source.resource}:${source.taskId}:${source.variant ?? ""}` : null;
	const cached = cacheKey ? remoteModels.get(cacheKey) : void 0;
	if (cacheKey && cached) {
		remoteModels.delete(cacheKey);
		remoteModels.set(cacheKey, cached);
		return { data: cached };
	}
	const remember = (data) => {
		if (!cacheKey) return;
		remoteModels.set(cacheKey, data);
		while (remoteModels.size > REMOTE_MODELS_KEPT) remoteModels.delete(remoteModels.keys().next().value);
	};
	const query = source.kind === "file" ? `session=${encodeURIComponent(source.sessionId)}&file=${encodeURIComponent(source.file)}` : source.kind === "work" ? `work=${encodeURIComponent(source.work)}&variant=${encodeURIComponent(source.model)}&site=${source.site}` : source.kind === "film" ? `work=${encodeURIComponent(source.work)}&site=${source.site}` : `resource=${encodeURIComponent(source.resource)}&task=${encodeURIComponent(source.taskId)}${source.variant ? `&variant=${encodeURIComponent(source.variant)}` : ""}`;
	const res = await fetch(`api/${source.kind === "film" ? "meshy.film" : "meshy.model"}?${query}`, {
		cache: "no-store",
		signal
	});
	if (!res.ok) {
		const err = await res.json().catch(() => null);
		if (err?.code === "links_withheld") {
			readPlan(true);
			throw new LinksWithheld(err.taskId, err.error, planFrom(err));
		}
		if (err?.code === "download_auth") throw new DownloadAuth(err.error);
		throw new Error(err?.error ?? `HTTP ${res.status}`);
	}
	const total = Number(res.headers.get("content-length") || res.headers.get("x-model-size") || "0");
	if (total > 268435456) throw new TooLarge(total);
	if (!res.body) {
		const buf = new Uint8Array(await res.arrayBuffer());
		if (buf.byteLength > 268435456) throw new TooLarge(buf.byteLength);
		remember(buf);
		return { data: buf };
	}
	const reader = res.body.getReader();
	const chunks = [];
	let received = 0;
	for (;;) {
		const { done, value } = await reader.read();
		signal.throwIfAborted();
		if (done) break;
		received += value.byteLength;
		if (received > 268435456) {
			await reader.cancel().catch(() => {});
			throw new TooLarge(received);
		}
		chunks.push(value);
		progress?.(received, total);
	}
	const data = new Uint8Array(received);
	let at = 0;
	for (const chunk of chunks) {
		data.set(chunk, at);
		at += chunk.byteLength;
	}
	remember(data);
	return { data };
}
const IMAGE_TYPES = {
	png: "image/png",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	webp: "image/webp",
	gif: "image/gif"
};
/** An object URL for a workspace image (durable), falling back to a remote URL while it loads or fails. */
function useWorkspaceImage(sessionId, file, fallback) {
	const [url, setUrl] = (0, react.useState)();
	(0, react.useEffect)(() => {
		setUrl(void 0);
		if (!sessionId || !file || !workspaceFilesRef) return;
		const abort = new AbortController();
		let objectUrl;
		const ext = (file.split(".").pop() ?? "").toLowerCase();
		readWindows(fileAddress(sessionId, file), abort.signal).then(({ data }) => {
			if (abort.signal.aborted) return;
			objectUrl = URL.createObjectURL(new Blob([data], { type: IMAGE_TYPES[ext] ?? "image/png" }));
			setUrl(objectUrl);
		}).catch(() => {});
		return () => {
			abort.abort();
			if (objectUrl) URL.revokeObjectURL(objectUrl);
		};
	}, [sessionId, file]);
	return url ?? fallback ?? void 0;
}
let viewerModule;
/** Load the self-contained three.js viewer chunk once. */
function loadViewer() {
	return viewerModule ??= require.async("./client.viewer.js").catch((err) => {
		viewerModule = void 0;
		throw err;
	});
}
const TERMINAL = /* @__PURE__ */ new Set([
	"SUCCEEDED",
	"FAILED",
	"CANCELED",
	"CANCELLED",
	"EXPIRED"
]);
const channels = /* @__PURE__ */ new Map();
function emitData(ch, patch) {
	ch.data = {
		...ch.data,
		...patch
	};
	for (const fn of ch.dataListeners) fn();
}
function mergeLive(rows, ev) {
	let idx = ev.taskId ? rows.findIndex((r) => r.taskId === ev.taskId) : -1;
	if (idx < 0 && ev.callId) idx = rows.findIndex((r) => r.callId === ev.callId && (!ev.taskId || !r.taskId));
	const patch = {
		taskId: ev.taskId,
		status: ev.status,
		progress: ev.progress,
		stale: false
	};
	if (idx < 0 || !rows[idx].callId) {
		patch.callId = ev.callId;
		patch.jobId = ev.jobId ?? void 0;
	}
	if (ev.resource) patch.resource = ev.resource;
	if (ev.kind) patch.kind = ev.kind;
	if (ev.withheld) patch.withheld = true;
	if (ev.stage) patch.stage = ev.stage;
	if (ev.thumbnail) patch.thumbnail = ev.thumbnail;
	if (ev.title ?? ev.name) patch.title = ev.title ?? ev.name;
	if (ev.localFile) patch.localFile = ev.localFile;
	if (ev.files?.length) patch.files = ev.files;
	if (ev.input) patch.input = ev.input;
	if (typeof ev.credits === "number") patch.credits = ev.credits;
	if (ev.error) patch.error = ev.error;
	if (idx >= 0) {
		const next = [...rows];
		next[idx] = {
			...rows[idx],
			...patch
		};
		return next;
	}
	return [{
		id: ev.taskId || ev.callId || `live-${Date.now()}`,
		startedAt: Date.now(),
		createdAt: Date.now(),
		...patch
	}, ...rows];
}
function refreshData(ch) {
	const signal = ch.signal;
	ch.fetching ??= (async () => {
		emitData(ch, { loading: true });
		try {
			const { status, data } = await api(`meshy.tasks?session=${encodeURIComponent(ch.sessionId)}`, void 0, signal);
			if (signal?.aborted) return;
			if (status === 200 && data) {
				let tasks = Array.isArray(data.tasks) ? data.tasks : [];
				for (const ev of ch.live.values()) {
					const row = tasks.find((r) => r.taskId === ev.taskId);
					if (!row || phaseOf(row) === "active" && TERMINAL.has(ev.status.toUpperCase())) tasks = mergeLive(tasks, ev);
				}
				emitData(ch, {
					tasks,
					models: Array.isArray(data.models) ? data.models : [],
					loaded: true,
					failed: false
				});
			} else emitData(ch, {
				loaded: true,
				failed: true
			});
		} catch {
			if (signal?.aborted) return;
			emitData(ch, {
				loaded: true,
				failed: true
			});
		} finally {
			emitData(ch, { loading: false });
			ch.fetching = null;
			schedulePoll(ch);
		}
	})();
	return ch.fetching;
}
function schedulePoll(ch) {
	const running = ch.data.tasks.some((r) => r.journal && phaseOf(r) === "active");
	if (running && !ch.poll && ch.wake) ch.poll = setInterval(() => {
		refreshData(ch);
	}, 5e3);
	else if ((!running || !ch.wake) && ch.poll) {
		clearInterval(ch.poll);
		ch.poll = null;
	}
}
function channel(sessionId) {
	let ch = channels.get(sessionId);
	if (!ch) {
		ch = {
			sessionId,
			live: /* @__PURE__ */ new Map(),
			dataListeners: /* @__PURE__ */ new Set(),
			data: {
				tasks: [],
				models: [],
				loaded: false,
				loading: false
			},
			fetching: null,
			poll: null,
			opened: false
		};
		channels.set(sessionId, ch);
	}
	return ch;
}
function receive(ch, event, allowOpen) {
	if (event.type === "task") {
		const key = event.taskId ?? event.callId;
		if (key) ch.live.set(key, event);
		if (event.callId) ch.live.set(`call:${event.callId}`, event);
		emitData(ch, { tasks: mergeLive(ch.data.tasks, event) });
		schedulePoll(ch);
		if (allowOpen && !ch.opened) {
			ch.opened = true;
			openStudio(ch.sessionId, event.taskId ? {
				taskId: event.taskId,
				resource: event.resource
			} : null);
		}
	} else if (allowOpen && event.type === "open") {
		ch.opened = true;
		openStudio(ch.sessionId, event.target);
	}
}
function checkSession(sessionId) {
	if (sessionId) channels.get(sessionId)?.wake?.();
}
function followSession(sessionId) {
	const ch = channel(sessionId);
	const lifetime = new AbortController();
	const { signal } = lifetime;
	ch.signal = signal;
	let initial = true;
	let active = false;
	let checking = false;
	let pending = false;
	let timer;
	const refresh = async () => {
		if (ch.fetching) await ch.fetching;
		if (!signal.aborted) refreshData(ch);
	};
	async function check() {
		if (signal.aborted) return;
		clearTimeout(timer);
		if (checking) {
			pending = true;
			return;
		}
		checking = true;
		try {
			const { status, data } = await api(`meshy.tasks?session=${encodeURIComponent(sessionId)}&changes=${encodeURIComponent(ch.cursor ?? "")}`, void 0, AbortSignal.any([signal, AbortSignal.timeout(3e3)]));
			if (signal.aborted || status !== 200 || !data?.cursor || !Array.isArray(data.events)) return;
			const ended = active && !data.active;
			active = data.active;
			const allowOpen = !initial && !data.reset;
			ch.cursor = data.cursor;
			let dirty = ended || data.reset || initial && active;
			initial = false;
			if (data.reset) {
				for (const [key, ev] of ch.live) if (phaseOf(ev) === "active") ch.live.delete(key);
				emitData(ch, { tasks: ch.data.tasks.filter((row) => row.journal || phaseOf(row) !== "active") });
			}
			for (const event of data.events) {
				receive(ch, event, allowOpen);
				if (event.type === "asset" || event.type === "model") dirty = true;
				if (event.type === "task" && (TERMINAL.has(event.status.toUpperCase()) || !active)) dirty = true;
			}
			if (dirty) refresh();
		} catch {} finally {
			checking = false;
			if (!signal.aborted) timer = setTimeout(check, pending ? 0 : active ? 750 : 5e3);
			pending = false;
		}
	}
	ch.wake = check;
	check();
	if (ch.data.loaded || ch.fetching) refresh();
	return () => {
		lifetime.abort();
		clearTimeout(timer);
		ch.wake = void 0;
		ch.signal = void 0;
		schedulePoll(ch);
	};
}
const EMPTY_DATA = {
	tasks: [],
	models: [],
	loaded: false,
	loading: false
};
/** The session's Meshy tasks and workspace models, shared by the Studio and its cards. */
function useSessionData(sessionId) {
	(0, react.useEffect)(() => {
		if (!sessionId) return;
		const ch = channel(sessionId);
		if (!ch.data.loaded && !ch.fetching) refreshData(ch);
		else schedulePoll(ch);
	}, [sessionId]);
	return {
		...(0, react.useSyncExternalStore)((notify) => {
			const ch = sessionId ? channels.get(sessionId) : void 0;
			if (!ch) return () => {};
			ch.dataListeners.add(notify);
			return () => {
				ch.dataListeners.delete(notify);
			};
		}, () => (sessionId ? channels.get(sessionId)?.data : void 0) ?? EMPTY_DATA),
		refresh: () => {
			const ch = sessionId ? channels.get(sessionId) : void 0;
			if (ch) refreshData(ch);
		}
	};
}
/** The latest state of one task (by call id or task id) from live events and the snapshot. */
function useTask(sessionId, callId, taskId) {
	const { tasks } = useSessionData(sessionId);
	const running = !taskId && callId && sessionId ? channels.get(sessionId)?.live.get(`call:${callId}`)?.taskId : null;
	const id = taskId || running;
	return (id ? tasks.find((r) => r.taskId === id) : void 0) ?? tasks.find((r) => Boolean(callId) && r.callId === callId);
}
/** Whether any Meshy task in this session is still running. */
const SNAPSHOT_STORE = "meshy-dsh:snapshots";
const SNAPSHOTS_KEPT = 40;
let snapshots;
const snapshotListeners = /* @__PURE__ */ new Set();
function snapshotMap() {
	if (snapshots) return snapshots;
	snapshots = /* @__PURE__ */ new Map();
	try {
		const saved = JSON.parse(localStorage.getItem(SNAPSHOT_STORE) ?? "[]");
		for (const [key, url] of saved) if (typeof key === "string" && typeof url === "string") snapshots.set(key, url);
	} catch {}
	return snapshots;
}
/** Snapshot key of a model: its task when it has one, else its workspace file. */
function snapshotKey(ref) {
	if (ref.taskId && ref.resource) return `task:${ref.resource}:${ref.taskId}`;
	if (ref.file && ref.sessionId) return `file:${ref.sessionId}:${ref.file}`;
}
function saveSnapshot(keys, url) {
	const map = snapshotMap();
	for (const key of keys) {
		if (!key) continue;
		map.delete(key);
		map.set(key, url);
	}
	while (map.size > SNAPSHOTS_KEPT) map.delete(map.keys().next().value);
	try {
		localStorage.setItem(SNAPSHOT_STORE, JSON.stringify([...map]));
	} catch {}
	for (const fn of snapshotListeners) fn();
}
/** The stored still for the first key that has one. */
function useSnapshot(...keys) {
	const [, bump] = (0, react.useState)(0);
	(0, react.useEffect)(() => {
		const listener = () => bump((n) => n + 1);
		snapshotListeners.add(listener);
		return () => {
			snapshotListeners.delete(listener);
		};
	}, []);
	const map = snapshotMap();
	for (const key of keys) if (key && map.has(key)) return map.get(key);
}
function useHasActiveTask(sessionId) {
	const { tasks } = useSessionData(sessionId);
	return tasks.some((r) => phaseOf(r) === "active");
}
function Logo({ size }) {
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("img", {
		className: "meshy-logo",
		src: "data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMTI4IiBoZWlnaHQ9IjEyOCIgdmlld0JveD0iMCAwIDEyOCAxMjgiIGZpbGw9Im5vbmUiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+CjxwYXRoIGZpbGwtcnVsZT0iZXZlbm9kZCIgY2xpcC1ydWxlPSJldmVub2RkIiBkPSJNMjguNTkzNCA0NC44NTA0QzI5Ljg1ODYgNDEuODgxNyAzMS40MzggMzguOTU4OSAzMy4zMTI0IDM2LjE2MDJMMzMuMzQ0MSAzNi4xMTIyTDMzLjM0NDMgMzYuMTExOUMzMy41NDgzIDM1LjgwMjggMzMuNzU0NSAzNS40OTcgMzMuOTYyNiAzNS4xOTQ1QzQ2LjI4MjQgMTYuMDg1NSA3Mi43MzI0IDQuNjM0NzQgOTUuMDk1NyAxNC43Nzg3QzExMi43NyAyMi4zNDM2IDEyMS4yNCAzNy43OTEzIDEyMC45OTYgNTEuNTQ0N0MxMjAuODczIDU4LjQwMjggMTE4LjU1NSA2NS4wOTMzIDExMy43NjkgNjkuOTI5N0MxMTIuOTQ5IDcwLjc1NzUgMTEyLjA3MiA3MS41MTY0IDExMS4xNCA3Mi4yMDI1QzExNS40NTkgNzUuNjMxNyAxMTguMjg0IDc5LjgwMjEgMTE5LjAxOCA4NC42NzUxQzEyMC4xMTUgOTEuOTY3MyAxMTYuMTgxIDk4LjQ4NDYgMTEwLjY0MyAxMDMuMjkzQzk5LjU2MiAxMTIuOTEzIDc4Ljc5NzMgMTE4Ljk0MiA1NS4xNDQ2IDExNi40MjhDNTEuMjE1IDExNi4wNzEgMzcuMDE5MiAxMTMuMjggMzMuNzg3MSAxMDguMDkzQzMyLjA3NzMgMTA3LjI2OCAzMC41MTYzIDEwNi4yOSAyOS4xNjc3IDEwNS4xNDJDMjYuOTU3MiAxMDMuMjU5IDI1LjEzMTQgMTAwLjc0NiAyNC40NTg1IDk3LjU3NjVDMjMuNDc5MiA5Mi45NjUgMjYuMDExNSA4NS4xMzA3IDMxLjI2OTMgODIuODg5N0MzMy4xNjAzIDkyLjE3NTYgMzkuOTAyNyA5Mi43Mzg5IDQ0LjkwOTIgOTMuMjYyQzQ2Ljk1OTYgOTEuNTQwNCA0Ny45NDc1IDkwLjU2NTYgNTAuMDExMiA4Ny45ODM0QzQ2LjAwNTkgODguMzA2NSA0MC45MjE2IDg3LjIxNDMgMzcuMDE5MiA4NS4xMzA3QzI5Ljg2MSA4MS4zMDg1IDI1LjU0ODggNzQuMjg4NyAyNS4wNzk0IDY0LjI2MDdDMjQuNjE0NCA1Ny42OTEzIDI2LjAyNTggNTAuODc0OCAyOC41OTM0IDQ0Ljg1MDRaTTM4LjY1MDggMzguMzAwNEMzOC40NDY5IDM4LjU5NTkgMzguMjQ0OCAzOC44OTUxIDM4LjA0NDkgMzkuMTk4MUMzOC4wMzEzIDM5LjIxODYgMzguMDE3OCAzOS4yMzkyIDM4LjAwNDMgMzkuMjU5N0MzNi4zMTc2IDQxLjc3NTUgMzQuOTAyIDQ0LjM5NiAzMy43NzI2IDQ3LjA0NkMzMy43NzcyIDQ3LjA4NzIgMzMuNzgyIDQ3LjEyODEgMzMuNzg3MSA0Ny4xNjg5QzMxLjQ2MDQgNTIuNzQwMSAzMC4zNzE3IDU4LjQyNTkgMzAuNjcxOCA2My41MzY1QzMwLjY4MDcgNjMuNjg3NiAzMC42OTA3IDYzLjgzODMgMzAuNzAyMSA2My45ODgzTDMwLjcwMyA2NC4wMDA3TDMwLjcwMDQgNjMuOTg4N0wzMC43MDEgNjQuMDAxMUMzMC43MDY5IDY0LjEyNTcgMzAuNzEzNCA2NC4yNDk2IDMwLjcyMDYgNjQuMzcyN0MzMS41NDUgNzguNTA1MiA0MS4xOTI0IDgzLjAzMDcgNTMuMDQ2OSA4Mi44ODk3QzU0Ljk2NjkgODIuODY2OCA1Ni45NDQ5IDgyLjcyMTYgNTguOTUyNiA4Mi40NzQ5QzU4LjQzNTUgODQuNzAwNiA1Ny44NTU1IDg2LjYyNzYgNTcuMTIwNiA4OC4zMDY1QzU2LjA2NzIgOTAuNzEyNyA1NC42OTU2IDkyLjYwOTEgNTIuNzM0NiA5NC4xNDQxQzU5LjgwMTEgOTQuNjc4NyA2Ny40NTE3IDkzLjYzNjMgNzQuMjk5OCA5MS41NDA0QzgzLjc2MDYgOTAuODQ3OCA5OC40NDE2IDg1LjQyMzMgOTUuNDYxMyA3NC45NjczTDk1LjQ2MTYgNzQuOTY3MUM5NS40MTI4IDc0Ljc5NTkgOTUuMzU5MyA3NC42MjM0IDk1LjMwMSA3NC40NDk1Qzk0Ljk4MTEgNzMuMjYyOCA5NC41OTczIDcyLjEwODEgOTQuMjA1NiA3MS4wMTU3TDk0LjE3NjEgNzAuOTMzNkw5NC4yMTA0IDcwLjk2NzJDOTYuMzE4NSA3MS4xNzQ1IDk4LjI4MDEgNzEuMTE4NSAxMDAuMDkgNzAuODMyN0MxMDAuMjM4IDcwLjgwOTMgMTAwLjM4NSA3MC43ODQ1IDEwMC41MyA3MC43NTgxQzEwMC44NTIgNzAuNjk5OSAxMDEuMTY5IDcwLjYzNDMgMTAxLjQ4MSA3MC41NjE1QzEwMS44MDQgNzAuNDg2IDEwMi4xMjIgNzAuNDAyOCAxMDIuNDM1IDcwLjMxMjFDMTAzLjUyIDY5Ljk5NzQgMTA0LjU0IDY5LjU5MjQgMTA1LjQ5NCA2OS4xMDYyQzEwNS41MDUgNjkuMTAxMSAxMDUuNTE1IDY5LjA5NTkgMTA1LjUyNSA2OS4wOTA4QzEwNS41MzQgNjkuMDg1OCAxMDUuNTQ0IDY5LjA4MDkgMTA1LjU1NCA2OS4wNzU5TDEwNS41NTUgNjkuMDc1MkMxMDUuNzA3IDY4Ljk5NyAxMDUuODU4IDY4LjkxNjYgMTA2LjAwNiA2OC44MzQyQzEyMS4xNTggNjAuNDQyMiAxMTguNzI5IDMwLjk2MDggOTIuODIwNCAxOS45MTI2QzczLjUwMjUgMTEuMTEyIDQ5Ljc5MyAyMC45NDM1IDM4LjY1MDggMzguMzAwNFpNMTAxLjI5MSA3Mi43Mzg3QzExMi44MTYgODYuMDgzNiAxMDEuNDQ2IDk4LjIwMjMgODMuNDg4OSAxMDQuODYzQzkwLjE2NTUgMTAwLjU0OSA5NS42NDY5IDkzLjc5NCA5OC45NDg1IDg0LjAwMjVDNzguOTcwOCAxMDIuOTAyIDMzLjEzMTYgMTA0Ljg1OCAzMC45OTQ2IDkyLjE3NTZDMzAuOTU0NCA5MS43MzA2IDMwLjkzMzkgOTEuMjY5OSAzMC45MzM2IDkwLjc5MzFMMzAuOTM0MiA5MC43ODQzQzI2LjMzNjUgOTkuODIwNCAzNi41MTg2IDEwNS40MTQgNTAuNDYxMiAxMDYuMjI0QzUwLjUyMTEgMTA2LjIyNyA1MC41ODExIDEwNi4yMzEgNTAuNjQxMSAxMDYuMjM0QzUwLjkzMDYgMTA2LjI1IDUxLjIyMTggMTA2LjI2NCA1MS41MTQ0IDEwNi4yNzVDNTMuMDExNiAxMDYuMzM2IDU0LjU0NzkgMTA2LjM0MiA1Ni4xMTAyIDEwNi4yOTNDNTYuMTM1NSAxMDYuMjkyIDU2LjE2MDcgMTA2LjI5MSA1Ni4xODYgMTA2LjI5QzU4LjQwNjkgMTA2LjIxNyA2MC42Nzk5IDEwNi4wMzIgNjIuOTY3MyAxMDUuNzI5QzcxLjE5MDggMTA0LjY0MiA3OS42MDE1IDEwMi4wNDEgODYuNDUwNCA5Ny43MTMxQzgyLjYwMzggMTAxLjA1NyA3OC44NDM2IDEwMy40OTQgNzUuMDEzMyAxMDUuMjgyQzY4Ljk4NTkgMTA4LjA5NSA2Mi43ODUgMTA5LjI5NyA1NS44MDA2IDEwOS44ODJMNTUuNzg0NSAxMDkuODg0QzU0LjE3NzggMTEwLjAxOCA1Mi41Mjk2IDExMC4xMiA1MC44MzI1IDExMC4yMDJDNTIuNDQ5IDExMC40ODEgNTQuMDczMyAxMTAuNjk2IDU1LjY5NzYgMTEwLjg0M0M1OC4yNjI2IDExMS4xMTYgNjAuNzgxOSAxMTEuMjgzIDYzLjI0NjggMTExLjM1MkM2Ny44OTQgMTExLjQ4MiA3Mi4zNDc3IDExMS4yNjMgNzYuNTUwMSAxMTAuNzUyQzEwNi4zMjYgMTA3LjEzMyAxMjMuNDgzIDg4Ljg3NjEgMTA3LjQwOSA3Ni40MTA3QzEwNi44NjIgNzUuOTg2NCAxMDYuMjc2IDc1LjU2ODcgMTA1LjY1MSA3NS4xNTg2QzEwNC4zNjggNzQuMzE2NCAxMDIuOTE5IDczLjUwNTkgMTAxLjI5NyA3Mi43MzQxTDEwMS4yODEgNzIuNzI2OEwxMDEuMjkxIDcyLjczODZMMTAxLjI5MSA3Mi43Mzg3WiIgZmlsbD0iI0M1Rjk1NSIvPgo8cGF0aCBkPSJNMzguMDQ0NyAzOS4xOTgyQzI0Ljc2MDQgNTkuMzI2MyAyOC4yOTY0IDg1Ljk1MTggNTYuOTIyNCA4MS4yMzM1TDg1LjMwMiA3MS44OTE3QzExMS44ODEgNjMuMDQ2NyAxMTMuMTUxIDM1Ljk0MjQgOTYuMzgyMSAyMy45OTQ5QzgzLjY3NTIgMTQuOTQxMSA1NC4yMjgxIDE0LjY3OTcgMzguMDQ0NyAzOS4xOTgyWiIgZmlsbD0iI0ZGM0U4RiIvPgo8cGF0aCBmaWxsLXJ1bGU9ImV2ZW5vZGQiIGNsaXAtcnVsZT0iZXZlbm9kZCIgZD0iTTUyLjg3NjUgNTUuMDM4MUM2NS40ODI3IDUxLjYyNzMgNzguODI3NyAzNy4xMzE2IDgwLjg3OTkgMTguNTQ5MkM3Ni41MTQ3IDE4LjE0NTYgNzEuNjU5MiAxOC40NDIxIDY2LjM0ODkgMTkuNjEzMkM1MC4zNjQ3IDIzLjEzODkgMzkuMDAwMyAzNC43Nzc0IDMzLjc3MTUgNDcuMDQ2QzM0LjgzMjYgNTYuNTUxOSA0OS41NjUxIDU1LjkzNTYgNTIuODc2NSA1NS4wMzgxWiIgZmlsbD0iI0M1Rjk1NSIvPgo8cGF0aCBmaWxsLXJ1bGU9ImV2ZW5vZGQiIGNsaXAtcnVsZT0iZXZlbm9kZCIgZD0iTTUyLjg3NzUgNTUuMDM4QzY1LjQ4MzYgNTEuNjI3MiA3Ny4yODQgMzcuNjY2NCA3OS4zMzYyIDE5LjA4NDFMNzUuNzE3MyAxOS45NDk3QzY5Ljg3NDggNDAuOTQ2IDUzLjQxNzQgNTUuNjgxNCAzOC42Mzg5IDUxLjU3NzhDNDAuODIyIDU1LjYyNDIgNTEuMTcxOCA1NS41MDAzIDUyLjg3NzUgNTUuMDM4WiIgZmlsbD0iIzY3QjgwMCIvPgo8cGF0aCBmaWxsLXJ1bGU9ImV2ZW5vZGQiIGNsaXAtcnVsZT0iZXZlbm9kZCIgZD0iTTc1Ljg1MTggMjIuOTY3MUM1OS4xNzM0IDE5LjYyNTcgMzkuNTA4OSAzMC4xNTgzIDM0Ljg0MjggNDguMzI3NkM0MS42MjIgMzUuMzE2NCA2MC4zMjk5IDIzLjU4OCA3NS44NTE4IDIyLjk2NzFaIiBmaWxsPSIjRTlGRkNFIi8+CjxwYXRoIGQ9Ik0xMDkuNDc0IDM5LjY2MDdMODMuOTEyOSA3NC43ODgzTDU3Ljg2OTEgODAuMjg3MUM1Ny41OTA1IDgwLjQ4OTcgNTcuMzQwNSA4MC40MDIxIDU3LjMzNDYgODAuNDAwMUw1Ny4zMzQ0IDgwLjRMNTcuODY5MSA4MC4yODcxQzU4LjI5MjEgNzkuOTc5NiA1OC43ODA4IDc5LjAwMzEgNTguNTgwMSA3Ni4wNDI4QzU4LjAzOTYgNzQuNTA5IDU3LjY3NiA3MC44OTMyIDU0LjAwMjIgNjguNDMzOEM1Mi4yMzgyIDY3LjI1MjkgNTAuNTY4MiA2NS42ODI2IDUwLjg2MDkgNjMuNThDNTEuMTQ5NiA2MS41MDUyIDUzLjAyMTQgNjAuMjc1MyA1NS4wNTgyIDU5Ljc4NThDNzIuNjYgNTUuNTU1NCA4MC43OTUgMzcuNTMzNSA4Mi42MDI1IDIwLjUwNDhMOTguMDE3NSAyNy4xNzk0TDEwOS40NzQgMzkuNjYwN1oiIGZpbGw9IiNDOTFDNjUiLz4KPHBhdGggZD0iTTkzLjQyMTUgNjIuMDMxNUM4Mi43NzI0IDU3LjQ1MTQgODcuOTk4MiAzNy40NjY4IDEwMC4zMTEgMzIuNzUyQzEwMC4zMTUgMzIuNzU4IDEwMC4zMTkgMzIuNzY0MSAxMDAuMzI0IDMyLjc3MDFDOTIuODE1NCAzOC44NjYxIDkxLjUwNTUgNTIuMDcxOCA5Ny40NDMyIDU4LjM3ODZDOTYuNjA3MSA1OS4yODQ0IDk1LjY4NTMgNjAuMTc5MiA5NC42NzUzIDYxLjA1OTFDOTQuMjc1MiA2MS4zODExIDkzLjg1NjkgNjEuNzA1NSA5My40MjE1IDYyLjAzMTVaIiBmaWxsPSIjNEM4NzAwIi8+CjxwYXRoIGZpbGwtcnVsZT0iZXZlbm9kZCIgY2xpcC1ydWxlPSJldmVub2RkIiBkPSJNMzIuMjg4NiA2OS42NzY4QzQxLjIzMjkgNjguNDE4MyA1NS44MDgzIDcyLjE3NDIgNTYuMjkyMiA4MC4yNzMyQzQ2LjI3ODQgODAuODUxIDM1LjQ4MTYgNzUuNjQ3NiAzMi4yODg2IDY5LjY3NjhaIiBmaWxsPSIjNjdCODAwIi8+CjxwYXRoIGQ9Ik0zMy43MTM0IDcxLjczOTJDMzUuMDM4OSA3Mi42NjE0IDM2Ljk5NTcgNzMuNTA2MiAzOS43OTYzIDc0LjEwODNDNDMuOTExNiA3NC45OTMyIDQ4LjUwMjggNzQuNDI0NiA1MS43NDYgNzMuNTgzNUM0Ni42MTIzIDcwLjIxMDMgMzguMjE0NSA2OC44NDMgMzIuMjg4NiA2OS42NzY4QzMyLjY2MzMgNzAuMzc3NiAzMy4xNDI4IDcxLjA2NzcgMzMuNzEzNCA3MS43MzkyWiIgZmlsbD0iI0M1Rjk1NSIvPgo8cGF0aCBkPSJNNjIuMzQ0NSA3NC42Mzg5QzYzLjgyNjYgNTguNDA0MSA4Ni43NDkyIDU1Ljk3OTMgOTAuNDcxNCA2Ni4yMjcxQzkwLjc3NTQgNjcuMTQ2MyA5MS4xNTY3IDY4LjE0NzggOTEuNTU5NyA2OS4yMDYxQzkyLjY1OTEgNzIuMDkzMiA5My45MTk3IDc1LjQwMzcgOTQuMjExMSA3OC42MjQxQzg5Ljc2NjcgODYuNzY3IDc0LjE3MDMgOTMuNDUyOCA1OS4yNjMyIDk0LjIxMDlDNjMuNzg5MSA4NC42OTI4IDYyLjM0NDUgNzQuNjM4OSA2Mi4zNDQ1IDc0LjYzODlaIiBmaWxsPSJ3aGl0ZSIvPgo8cGF0aCBkPSJNODkuMzA2NSA4NS4wMTY1TDc0LjI0ODIgOTEuNTQyOUM4NC4zNzY4IDg2LjIzODYgODQuODk4NyA2My44NTk0IDc0LjA0OTYgNjYuMDk0Mkw4My4wNTQ5IDYyLjI1ODlMOTEuNDk0NSA2OS41ODVMODkuMzA2NSA4NS4wMTY1WiIgZmlsbD0iI0ZGOTdDMiIvPgo8cGF0aCBmaWxsLXJ1bGU9ImV2ZW5vZGQiIGNsaXAtcnVsZT0iZXZlbm9kZCIgZD0iTTkyLjgyMDIgMTkuOTEyNEM4OS43NjM4IDE4LjUyIDg2LjQ1NDYgMTcuNTIzIDgyLjk4NTYgMTcuMDE5OUw4Mi45ODYxIDE3LjAxODFMODIuOTUyIDE3LjAxNUM2NS40NDg1IDE0LjQ5MyA0Ny41ODc5IDIzLjc2MDEgMzguMTc1OSAzOS4wNTUzQzQ3LjUwNjkgMjYuNTI4NyA2NC41MDI5IDE5LjI3NSA3OC41NzAxIDIxLjIzMTRDNzcuMzggMjguMzE3NSA3Mi44IDM4Ljg2OTQgNjQuNTAyOSA0Ni4zMzc1QzU2LjI2NzggNTMuNzQ5OCA0My43ODY1IDU2LjU0NTggMzYuMTM2OCA1MS45ODA2QzQxLjc3NiA1OC42ODM2IDU4LjkxMzIgNTcuODI1MSA2OC4yMjQ3IDQ5Ljc4MDdDNzYuOTU1IDQyLjIzODMgODIuMzY1MSAzMC40NDk3IDgzLjM2MDYgMjIuMjQ1OUM4My43NjggMjIuMzQ1MyA4NC4xNzA1IDIyLjQ1MDUgODQuNTY3OSAyMi41NjEyQzg4LjgxMzMgMjMuOTA4IDg5Ljk5MjMgMjcuNTYxMSA5MC4yNzg5IDMwLjExNjVDOTAuNDY4MyAzMS44MDQ2IDg5LjQyMjEgMzMuMjc3OSA4OC4xNzkgMzQuNDM5MUM4NS41NDY0IDM2Ljg5ODMgODIuOTIyNiA0MC44NjU5IDgxLjM5OTcgNDUuMTMyOUM3OS42ODA3IDQ5Ljk0OTIgNzcuMzg4NCA1NC45MjczIDczLjIxNyA1Ny44OTgzQzcxLjM1MTIgNTkuMjI3MiA2OS44NzExIDYwLjM3MDkgNjguNzMxNCA2MS4zNjczQzY0Ljc1NDQgNjMuOTg5NSA2MS42OTQxIDY4LjMwNSA2MC41MDY3IDc0LjQ3MkM2MC4zMzU2IDc1LjM2MDUgNjAuMjM5MyA3NS44ODAxIDYwLjEwMSA3Ni42NTIyQzQ2LjI1OTEgNzkuNDAzOCAzMy41IDc3LjI2MDEgMzAuNzAwMiA2My45ODg1QzMxLjQ3OSA4MC43NDAyIDQ0LjQzNzEgODQuMjU4MSA1OC45NTI0IDgyLjQ3NDdDNTcuNjk0IDg3Ljg5MDIgNTYuMDYzNyA5MS41Mzc5IDUyLjczNDMgOTQuMTQzOUM1NS4yNTU4IDk0LjMzNDcgNTcuODUxNiA5NC4zMjQ2IDYwLjQ1ODggOTQuMTM3NkM2Mi43MjUyIDkxLjMzMDQgNjMuNTA0IDg2LjM2OTEgNjQuMTY5NiA4Mi4xMjlMNjQuMTY5NyA4Mi4xMjg4QzY0LjMyMjYgODEuMTU0MyA2NC40Njk2IDgwLjIxNzkgNjQuNjI3MyA3OS4zNTQ1QzY0LjY5NjYgNzguOTYyMiA2NC43NzI2IDc4LjU3OSA2NC44NTUxIDc4LjIwNDlDNjQuOTE2OSA3Ny45MjAxIDY0Ljk4MTIgNzcuNjQ3IDY1LjA0ODcgNzcuMzg3MUg2NS4wNDkxQzY5LjM5MDggNjAuMzI2NSA4Ny42MDU2IDYzLjMzNzYgODguNDg5MyA3NS4xNDY2Qzg4LjUwOTggNzUuNDIwNCA4OC41MzIxIDc1LjY4NTkgODguNTUzOCA3NS45NDQ0Qzg4Ljk1MjUgODAuNjg1IDg5LjE1NDcgODMuMDkwMyA3NC4yNDczIDkxLjU0MzRMNzQuMjQ1OCA5MS41NDQxQzgzLjg1OTIgOTAuODU3MyA5OC45MzA3IDg1LjI2NDUgOTUuMzAwOCA3NC40NDk1Qzk0Ljk3MjkgNzMuMjMyOSA5NC41Nzc3IDcyLjA1IDk0LjE3NTggNzAuOTMzM0w5NC4yMTAxIDcwLjk2NjlDMTIxLjE0NSA3My42MTU5IDEyNC4xNjEgMzMuMjc3MiA5Mi44MjAyIDE5LjkxMjRaTTEwMC4zMTEgMzIuNzUxOEM4Ny45OTg0IDM3LjQ2NjYgODIuNzcyNiA1Ny40NTEyIDkzLjQyMTcgNjIuMDMxM0w5Ny40NDM0IDU4LjM3ODRDOTEuNTA1NyA1Mi4wNzE2IDkyLjgxNTYgMzguODY1OSAxMDAuMzI0IDMyLjc2OTlMMTAwLjMxMSAzMi43NTE4WiIgZmlsbD0iIzE4MTgxOCIvPgo8cGF0aCBkPSJNNTUuNjk3MyAxMTAuODQzQzEwMC45MzMgMTE1LjY3IDEzMS45MzUgODcuMjk3NiAxMDEuMjgxIDcyLjcyNjVDMTEyLjgyMyA4Ni4wNzYyIDEwMS40NTEgOTguMjAwMSA4My40ODkxIDEwNC44NjJDOTAuMTY1NyAxMDAuNTQ5IDk1LjY0NzEgOTMuNzkzOCA5OC45NDg3IDg0LjAwMjNDNzguMjY3IDEwMy41NjggMjkuODY5MiAxMDQuOTc1IDMwLjkzNDcgOTAuNzgwM0MyMi41NDI4IDEwNy4yNyA2My4zNjY2IDExMi4yOTkgODYuNDUwMiA5Ny43MTI5Qzc1LjE1MzggMTA3LjUzMiA2NC42MDI0IDEwOS41NDEgNTAuODMyMiAxMTAuMjAxQzUyLjQ0ODggMTEwLjQ4MSA1NC4wNzMxIDExMC42OTYgNTUuNjk3MyAxMTAuODQzWiIgZmlsbD0iIzE4MTgxOCIvPgo8cGF0aCBmaWxsLXJ1bGU9ImV2ZW5vZGQiIGNsaXAtcnVsZT0iZXZlbm9kZCIgZD0iTTQ2LjY2MzQgNDguMjM2NEM0NC44ODc4IDQ4LjE5MTIgNDMuNjkyNyA0Ny4yOTM4IDQzLjk5NDIgNDYuMjMyQzQ0Ljg5MjEgNDMuMDY5NCA0NS41Njc4IDM4LjIwMzEgNDUuMjExNCAzNC4zMTA2QzQ1LjExNTYgMzMuMjY0NyA0Ni40OTU5IDMyLjI2MzcgNDguMjk0NCAzMi4wNzQ3QzUwLjA5MjkgMzEuODg1NyA1MS42Mjg1IDMyLjU4MDMgNTEuNzI0MyAzMy42MjYxQzUyLjExMDQgMzcuODQyMiA1MS4zODkyIDQyLjk5NzQgNTAuNDI0NCA0Ni4zOTU4QzUwLjEyMjkgNDcuNDU3NiA0OC40MzkxIDQ4LjI4MTcgNDYuNjYzNCA0OC4yMzY0WiIgZmlsbD0iIzE4MTgxOCIvPgo8cGF0aCBkPSJNNDQuMzQyMSA0Ny40MzU1QzQ0LjM0MjEgNDcuNDM1NSA0NS40MDU5IDQ4LjA3NyA0Ni45MzA2IDQ3LjI1OTdDNDkuMzkzNyA0NS45Mzk0IDQ5Ljk2ODQgMzcuOTg1MSA0OS45Njg0IDMzLjMzOTRDNDkuOTY4NCAzMi4wODQzIDQ4LjQyNCAzMi4wNjI2IDQ4LjQyNCAzMi4wNjI2QzUwLjE2NjEgMzEuOTE5NCA1MS42MzA5IDMyLjYwNTUgNTEuNzI0MyAzMy42MjYxQzUyLjExMDQgMzcuODQyMiA1MS4zODkyIDQyLjk5NzQgNTAuNDI0NCA0Ni4zOTU4QzUwLjEyMjkgNDcuNDU3NiA0OC40MzkxIDQ4LjI4MTcgNDYuNjYzNCA0OC4yMzY0QzQ1LjYzNjIgNDguMjEwMyA0NC44MDMzIDQ3Ljg5ODkgNDQuMzQyMSA0Ny40MzU1WiIgZmlsbD0iI0ZGM0U4RiIvPgo8cGF0aCBmaWxsLXJ1bGU9ImV2ZW5vZGQiIGNsaXAtcnVsZT0iZXZlbm9kZCIgZD0iTTYwLjU2OSA0MS44NDIzQzU4Ljc5MzMgNDEuNzk3IDU3LjU5ODMgNDAuODk5NiA1Ny44OTk3IDM5LjgzNzhDNTguNzk3NiAzNi42NzUyIDU5LjQ3MzMgMzEuODA5IDU5LjExNjkgMjcuOTE2NEM1OS4wMjExIDI2Ljg3MDYgNjAuNDAxNSAyNS44Njk1IDYyLjIgMjUuNjgwNUM2My45OTg1IDI1LjQ5MTUgNjUuNTM0MSAyNi4xODYxIDY1LjYyOTggMjcuMjMxOUM2Ni4wMTU5IDMxLjQ0OCA2NS4yOTQ3IDM2LjYwMzIgNjQuMzI5OSA0MC4wMDE2QzY0LjAyODQgNDEuMDYzNCA2Mi4zNDQ2IDQxLjg4NzUgNjAuNTY5IDQxLjg0MjNaIiBmaWxsPSIjMTgxODE4Ii8+CjxwYXRoIGQ9Ik01OC4yNDc2IDQxLjA0MTNDNTguMjQ3NiA0MS4wNDEzIDU5LjMxMTQgNDEuNjgyOCA2MC44MzYxIDQwLjg2NTVDNjMuMjk5MiAzOS41NDUyIDYzLjg3MzkgMzEuNTkwOSA2My44NzM5IDI2Ljk0NTJDNjMuODczOSAyNS42OTAyIDYyLjMyOTUgMjUuNjY4NCA2Mi4zMjk1IDI1LjY2ODRDNjQuMDcxNiAyNS41MjUyIDY1LjUzNjQgMjYuMjExMyA2NS42Mjk4IDI3LjIzMTlDNjYuMDE1OSAzMS40NDggNjUuMjk0NyAzNi42MDMyIDY0LjMyOTkgNDAuMDAxNkM2NC4wMjg0IDQxLjA2MzQgNjIuMzQ0NiA0MS44ODc1IDYwLjU2OSA0MS44NDIzQzU5LjU0MTggNDEuODE2MSA1OC43MDg5IDQxLjUwNDcgNTguMjQ3NiA0MS4wNDEzWiIgZmlsbD0iI0ZGM0U4RiIvPgo8cGF0aCBkPSJNMjMuODk1MSAxMUwyNi41NjE3IDE4LjI1NDVMMzMuNzY4MiAyMC45Mzg5TDI2LjU2MTcgMjMuNjIzNEwyMy44OTUxIDMwLjg3NzlMMjEuMjI4NSAyMy42MjM0TDE0LjAyMiAyMC45Mzg5TDIxLjIyODUgMTguMjU0NUwyMy44OTUxIDExWiIgZmlsbD0iI0M1Rjk1NSIvPgo8cGF0aCBkPSJNMTIuNjI4NiAyOS43NzMzTDE0LjE0ODggMzMuOTM4TDE4LjI1NzIgMzUuNDc5TDE0LjE0ODggMzcuMDIwMUwxMi42Mjg2IDQxLjE4NDdMMTEuMTA4NCAzNy4wMjAxTDcgMzUuNDc5TDExLjEwODQgMzMuOTM4TDEyLjYyODYgMjkuNzczM1oiIGZpbGw9IiNDNUY5NTUiLz4KPC9zdmc+Cg==",
		alt: "",
		style: size ? {
			width: size,
			height: size
		} : void 0
	});
}
function MeshyGlyph({ size = 14 }) {
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
		className: "meshy-glyph",
		"aria-hidden": "true",
		style: {
			width: size,
			height: size
		},
		dangerouslySetInnerHTML: { __html: "<svg fill=\"currentColor\" fill-rule=\"evenodd\" height=\"100%\" style=\"flex:none;line-height:1\" viewBox=\"0 0 24 24\" width=\"100%\" xmlns=\"http://www.w3.org/2000/svg\"><title>Meshy</title><path d=\"M3.214.358l.59 1.606 1.597.595-1.596.594-.59 1.607-.591-1.607-1.596-.594 1.596-.595.59-1.606zM16.3 1.691a8.04 8.04 0 012.178.641c6.94 2.96 6.273 11.893.308 11.306l-.008-.007c.09.247.177.51.25.779.803 2.395-2.534 3.633-4.663 3.785l.138-.078c2.107-1.3 2.17-6.033-.175-5.56-.855.303-1.641 1.093-2 2.503a6.199 6.199 0 00-.093.436 25.87 25.87 0 00-.102.614c-.147.94-.32 2.038-.821 2.66-.578.041-1.153.043-1.711.001.737-.577 1.098-1.385 1.377-2.584-3.215.395-6.084-.384-6.257-4.094.17.809.509 1.431.972 1.896.267.133.61.252 1.043.345.911.196 1.928.07 2.646-.116.36.237.648.518.823.843.23-.027.464-.061.7-.102a4.523 4.523 0 00-.01-.197 3.115 3.115 0 01-.06-.209c-.108-.395-.278-1.023-.953-1.476-.391-.261-.76-.609-.696-1.075.064-.459.478-.731.93-.84 2.84-.683 4.568-2.988 5.45-5.648C14.988 6.75 14.129 8 13.032 8.947c-2.062 1.781-5.857 1.971-7.106.487.364.217.776.359 1.219.431-.299-.122-.54-.291-.665-.52 3.221.894 6.802-2.252 8.148-6.784-2.963-.128-6.335 1.44-8.25 4.01 2.084-3.387 6.04-5.44 9.916-4.88h.007zm2.57 5.476c-.357 1.21-.224 2.564.444 3.459.058.078.121.154.188.225l-.89.809c-1.327-.571-1.541-2.22-.99-3.741a5.04 5.04 0 011.32-1.997 3.822 3.822 0 011.195-.747l.003.004a3.511 3.511 0 00-.559.574c-.322.415-.56.902-.711 1.414z\"></path><path d=\"M20.352 14.028c6.788 3.227-.077 9.51-10.095 8.441-.36-.033-.72-.08-1.077-.142 3.05-.146 5.386-.591 7.887-2.766-5.111 3.23-14.152 2.117-12.294-1.535-.236 3.143 10.482 2.832 15.062-1.501-.73 2.168-1.945 3.664-3.423 4.62 3.978-1.476 6.496-4.16 3.94-7.117zM7.742 8.427s.236.142.573-.039c.546-.292.673-2.054.673-3.083 0-.278-.342-.283-.342-.283l-.029.003c-.398.042-.704.264-.682.495.079.862-.071 1.94-.27 2.64-.028.1.003.192.077.267zM11.395 6.972c-.338.181-.573.039-.573.039a.263.263 0 01-.078-.267c.2-.7.349-1.778.27-2.64-.021-.231.285-.453.683-.495.01 0 .019-.002.028-.003 0 0 .343.005.343.283 0 1.029-.128 2.79-.673 3.083zM1.056 5.438l-.337-.922-.337.922-.91.341.91.341.337.923.337-.923.91-.34-.91-.342z\"></path></svg>" }
	});
}
/** The website's credit icon (the filled mushroom), inlined. */
const CREDIT_PATHS = [
	["M18.6934 5.11421C16.9737 3.42539 14.5369 2.5 11.8301 2.5C11.4831 2.5 11.1361 2.51542 10.7891 2.54627C6.96413 2.901 3.97204 5.12193 2.58397 8.63839C1.56604 11.2218 1.89764 13.9131 3.43224 15.494C3.87179 15.9489 4.38076 16.3114 4.95912 16.5813C4.56583 18.1622 5.19818 19.1724 5.66859 19.6659L5.69943 19.6968C6.43203 20.5682 7.44224 21.7557 9.94078 21.856C12.249 21.9486 14.0093 20.9733 15.1152 19.1261C15.3003 19.1415 15.4854 19.1569 15.6859 19.1569C17.6832 19.1569 20.1663 18.1467 21.2074 15.895C23.2895 11.4146 20.8526 6.99583 18.6934 5.11421Z", "#D47F0B"],
	["M7.72766 18.0308C7.88961 18.1774 8.12866 18.2313 8.49882 18.3085L8.56822 18.3316C8.86897 18.3933 9.16201 18.4241 9.43963 18.4241C10.0874 18.4241 10.6503 18.2545 11.1285 17.9229C11.8148 17.4371 12.3546 16.5965 12.7247 15.4166C12.9715 14.6455 12.9175 13.99 12.5782 13.5273C12.1772 12.9875 11.5295 12.8641 11.1747 12.841C11.113 12.8333 11.0436 12.8333 10.9819 12.8333C9.92545 12.8333 8.66076 13.4965 8.41399 14.7226C8.29832 15.2778 8.11324 15.8331 7.85876 16.3806C7.71995 16.6736 7.61199 16.905 7.5503 17.0977C7.48089 17.2828 7.45776 17.4062 7.46547 17.5142C7.4886 17.707 7.58114 17.8997 7.72766 18.0308Z", "#E99430"],
	["M13.5835 15.7691C13.58 15.7773 13.5765 15.7857 13.573 15.7945C14.7642 16.0992 16.9647 15.9062 17.8282 14.5547C15.1381 13.6515 14.9348 9.3685 18.2925 8.24489C16.9892 5.97769 14.5832 4.62817 11.8225 4.62817C11.6683 4.62817 11.5063 4.63589 11.3521 4.6436C8.18264 4.81325 5.53758 6.718 4.60449 9.5173C3.98756 11.3912 4.20349 12.9721 5.2137 13.9514C5.76893 14.4835 6.57093 14.8228 7.41149 14.8845L7.42691 14.8228C7.45776 14.7303 7.4886 14.6301 7.50403 14.5375C7.87418 12.733 9.57843 11.9079 11.0051 11.9079C11.0899 11.9079 11.167 11.9079 11.2441 11.9156C12.131 11.9773 12.8713 12.3551 13.3262 12.9721C13.8506 13.6815 13.9509 14.6223 13.6116 15.6865C13.6056 15.7163 13.5951 15.7415 13.5835 15.7691Z", "#E99430"],
	["M9.57691 6.38039C9.51451 6.36161 9.45321 6.35821 9.39244 6.3625C9.17543 6.37783 8.9926 6.50671 8.92698 6.68915L8.03967 9.19476C7.95235 9.44059 8.10972 9.69232 8.37666 9.76623C8.43905 9.78501 8.50036 9.78841 8.56981 9.7835C8.78682 9.76817 8.96964 9.63929 9.03527 9.45685L9.92258 6.95124C10.0099 6.70542 9.85199 6.446 9.57691 6.38039Z", "#F9E855"],
	["M12.6037 5.96376C12.5413 5.94498 12.48 5.94158 12.4105 5.94649C12.1935 5.96182 12.0107 6.09069 11.945 6.27314L11.0577 8.77875C10.9704 9.02457 11.1283 9.28399 11.3953 9.3579C11.4577 9.37669 11.519 9.38009 11.5884 9.37518C11.8054 9.35985 11.9883 9.23097 12.0539 9.04853L12.9412 6.54292C13.028 6.2894 12.8793 6.03706 12.6037 5.96376Z", "#F9E855"],
	["M19.9425 8.16009C17.9761 3.55629 13.1949 3.19385 11.776 3.19385C11.4675 3.19385 11.1513 3.20927 10.8506 3.23241C7.24159 3.57171 4.53484 5.58443 3.23159 8.89268C2.31392 11.2216 2.58382 13.6276 3.93334 15.0079C4.45001 15.54 5.09007 15.9333 5.82267 16.1724C5.45252 17.1132 5.43709 17.946 5.79182 18.6324C6.10029 19.2416 6.69408 19.7197 7.49608 20.0127C8.0436 20.2132 8.68365 20.3212 9.33914 20.3212C9.53964 20.3212 9.74785 20.3135 9.95606 20.2904C10.8275 20.2055 11.6218 19.9279 12.2001 19.5269C12.8787 19.0565 13.4494 18.3856 13.8967 17.545C14.2128 17.599 14.529 17.6299 14.8529 17.6299C16.3721 17.6299 17.7987 17.0284 18.8783 15.941C20.706 14.0826 21.1378 10.9594 19.9425 8.16009ZM8.49858 18.3085C8.12842 18.2314 7.88937 18.1774 7.72742 18.0309C7.5809 17.8998 7.48836 17.707 7.46523 17.5142C7.45752 17.4062 7.48065 17.2828 7.55006 17.0978C7.61175 16.905 7.71971 16.6736 7.85852 16.3806C8.113 15.8331 8.29808 15.2778 8.41375 14.7226C8.66052 13.4965 9.92521 12.8333 10.9817 12.8333C11.0434 12.8333 11.1128 12.8333 11.1745 12.841C11.5292 12.8641 12.177 12.9875 12.578 13.5273C12.9173 13.99 12.9713 14.6455 12.7245 15.4167C12.3544 16.5965 11.8145 17.4371 11.1282 17.9229C10.6501 18.2545 10.0872 18.4242 9.43939 18.4242C9.16177 18.4242 8.86873 18.3933 8.56798 18.3316L8.49858 18.3085ZM13.5728 15.7945C14.3845 13.7636 13.2541 11.9971 11.2655 11.8587C9.6203 11.6942 7.83339 12.7714 7.49006 14.4451C7.47028 14.5638 7.44032 14.7683 7.41125 14.8846C6.57069 14.8229 5.76869 14.4836 5.21346 13.9515C4.20325 12.9721 3.98732 11.3912 4.60425 9.51732C5.53734 6.71803 8.1824 4.81327 11.3519 4.64362C11.5061 4.63591 11.668 4.6282 11.8223 4.6282C14.5706 4.6282 16.9674 5.96564 18.2746 8.21448C15.2087 9.08547 14.8529 13.5273 17.7904 14.5547C17.002 15.7945 14.7495 16.0955 13.5728 15.7945Z", "#F9E855"],
	["M4.95557 6.96052C4.76248 6.60624 5.69635 5.52156 6.2135 5.14114C7.08796 4.49734 7.85723 4.11513 8.14582 4.28866C8.59542 4.559 8.01376 5.06962 7.0883 5.9146C6.16285 6.75958 5.19693 7.40337 4.95557 6.96052Z", "#FFF7B0"],
	["M17.7655 6.96582C17.7872 6.88591 17.9004 6.88591 17.9254 6.96582L18.3314 8.26017C18.34 8.28745 18.3618 8.30878 18.3892 8.31675L19.6919 8.69528C19.7723 8.71865 19.7747 8.83185 19.6953 8.85522L18.4086 9.23375C18.3815 9.24172 18.3606 9.26305 18.3532 9.29033L18.002 10.5847C17.9803 10.6646 17.8671 10.6646 17.842 10.5847L17.436 9.29033C17.4275 9.26305 17.4057 9.24172 17.3783 9.23375L16.0756 8.85522C15.9952 8.83185 15.9928 8.71865 16.0722 8.69528L17.3589 8.31675C17.386 8.30878 17.4068 8.28745 17.4143 8.26017L17.7655 6.96582Z", "white"]
];
function CreditIcon({ size = 16 }) {
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
		className: "meshy-credit-icon",
		width: size,
		height: size,
		viewBox: "0 0 24 24",
		fill: "none",
		"aria-hidden": "true",
		focusable: "false",
		children: CREDIT_PATHS.map(([d, fill]) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
			d,
			fill
		}, d))
	});
}
/** Left-sidebar entry icon, with a dot when a newer plugin release is out. */
function MeshyIcon({ size = 16 }) {
	const update = usePlugin()?.update;
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
		className: "meshy-mark",
		"aria-hidden": "true",
		style: {
			width: size,
			height: size
		},
		children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(MeshyGlyph, { size }), update && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "meshy-badge" })]
	});
}
const CSS$1 = `
.meshy-root{--meshy-accent:#beef54;--meshy-accent-hover:#b1ed30;--meshy-accent-label:#111;--meshy-stage-a:#f4f4f5;--meshy-stage-b:#e4e4e7;color:var(--dsw-alias-label-primary);font-family:var(--dsw-font-family);font-size:13px;line-height:20px}
body[data-ds-dark-theme] .meshy-root{--meshy-accent:#c5f955;--meshy-accent-hover:#a8e328;--meshy-stage-a:#2a2b2e;--meshy-stage-b:#151618}
.meshy-muted{color:var(--dsw-alias-label-tertiary)}
.meshy-secondary{color:var(--dsw-alias-label-secondary)}
.meshy-small{font-size:12px;line-height:18px}
.meshy-xs{font-size:11px;line-height:16px}
.meshy-ellipsis{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.meshy-root .meshy-accent{border-color:transparent;background:var(--meshy-accent);color:var(--meshy-accent-label)}
.meshy-root .meshy-accent:hover:not(:disabled){background:var(--meshy-accent-hover)}
.meshy-logo{width:32px;height:32px;flex:none;border-radius:9px}
.meshy-mark{position:relative;display:inline-flex;flex:none}
.meshy-glyph{display:inline-flex;align-items:center;justify-content:center;flex:none}
.meshy-glyph svg{width:100%;height:100%;display:block}
.meshy-badge{position:absolute;top:-2px;right:-3px;width:7px;height:7px;border-radius:50%;background:#beef54;box-shadow:0 0 0 1.5px var(--dsw-alias-bg-base)}
.meshy-dot{width:6px;height:6px;border-radius:50%;flex:none;background:var(--dsw-alias-label-tertiary)}
.meshy-dot[data-on]{background:var(--dsw-alias-state-success-primary)}
.meshy-dot[data-warn]{background:var(--dsw-alias-state-warn-primary)}
.meshy-dot[data-err]{background:var(--dsw-alias-state-error-primary)}
.meshy-inline{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.meshy-meta{display:flex;flex-wrap:wrap;align-items:center;column-gap:6px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);min-width:0;overflow:hidden}
.meshy-meta>*+*::before{content:"·";margin-right:6px}
.meshy-meta>*{white-space:nowrap}
.meshy-progress{display:block;width:100%;height:3px;border-radius:999px;background:var(--dsw-alias-bg-module-platform);overflow:hidden}
.meshy-progress>span{display:block;height:100%;border-radius:inherit;background:var(--dsw-alias-label-primary);transition:width .3s ease}
.meshy-progress[data-indeterminate]>span{width:30%!important;animation:meshy-slide 1.2s ease-in-out infinite}
@keyframes meshy-slide{0%{transform:translateX(-100%)}100%{transform:translateX(340%)}}
.meshy-skeleton{display:block;border-radius:6px;background:var(--dsw-alias-bg-skeleton,rgba(128,128,128,.15));animation:meshy-pulse 1.4s ease-in-out infinite}
.meshy-skeleton[data-round]{border-radius:999px}
@keyframes meshy-pulse{50%{opacity:.45}}

/* Settings -> Meshy and the account card */
.meshy-section{display:flex;flex-direction:column;gap:16px;padding:8px 0}
.meshy-card{border:.5px solid var(--dsw-alias-settings-card-stroke,var(--dsw-alias-border-l2));border-radius:var(--dsw-radius-xl,12px);background:var(--dsw-alias-settings-card-fill,var(--dsw-alias-bg-module-platform));padding:12px 16px}
.meshy-head,.meshy-row{display:flex;justify-content:space-between;align-items:center;gap:16px}
.meshy-identity{display:flex;align-items:center;gap:10px;min-width:0;min-height:44px}
.meshy-copy{display:flex;flex-direction:column;min-width:0}
.meshy-name{font-size:14px;font-weight:500}
.meshy-pill{display:inline-flex;align-items:center;gap:6px;flex:none;white-space:nowrap}
.meshy-rows{display:flex;flex-direction:column;gap:8px}
.meshy-row{box-sizing:border-box;min-height:40px;padding:6px 0}
/* A row's button keeps its label on one line; the text beside it wraps instead. */
.meshy-row>button{flex:none;white-space:nowrap}
.meshy-divider{border-top:.5px solid var(--dsw-alias-border-l2)}
.meshy-actions{display:flex;flex-wrap:wrap;justify-content:flex-end;align-items:center;gap:8px}
.meshy-amount{display:inline-flex;align-items:center;gap:8px;font-size:18px;font-weight:510;line-height:28px}
.meshy-account{display:flex;flex-direction:column;align-items:flex-end;min-width:0;text-align:right;overflow-wrap:anywhere}
.meshy-credit-icon{flex:none;user-select:none}
.meshy-link{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:4px;height:36px;padding:0 14px;border:.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md,8px);color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px;text-decoration:none;white-space:nowrap}
.meshy-link-sm{height:28px;padding:0 10px;font-size:12px}
.meshy-link:hover{background:var(--dsw-alias-interactive-bg-hover)}
.meshy-link:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}
.meshy-signin{display:flex;align-items:center;gap:20px}
.meshy-qr{flex:none;width:136px;height:136px;padding:10px;border-radius:var(--dsw-radius-lg,10px);background:#fff;border:.5px solid var(--dsw-alias-border-l2);image-rendering:pixelated}
.meshy-signin .meshy-copy{gap:10px}
.meshy-code{display:inline-flex;align-items:center;gap:6px}
.meshy-code code{font-family:var(--ds-font-family-code,monospace);font-size:15px;letter-spacing:.08em;padding:2px 8px;border-radius:var(--dsw-radius-sm,6px);background:var(--dsw-alias-bg-module-platform)}
.meshy-waiting{display:inline-flex;align-items:center;gap:8px;color:var(--dsw-alias-label-secondary)}
.meshy-alert{display:flex;align-items:flex-start;gap:8px;padding:10px 12px;border-radius:var(--dsw-radius-lg,10px);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 10%,transparent)}
.meshy-alert svg{flex:none;margin-top:2px;color:var(--dsw-alias-state-warn-primary)}
.meshy-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 4px}
.meshy-update{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px 16px}
.meshy-update .meshy-copy{flex:1 1 280px}

/* 3D viewer */
.meshy-viewer{position:relative;display:flex;flex-direction:column;width:100%;height:100%;min-height:200px;overflow:hidden;background:radial-gradient(120% 90% at 50% 35%,var(--meshy-stage-a) 0%,var(--meshy-stage-b) 100%)}
.meshy-vtools-slot{flex:none;min-height:40px;border-bottom:.5px solid var(--dsw-alias-border-l2);background:color-mix(in srgb,var(--dsw-alias-bg-base) 55%,transparent);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px)}
.meshy-vtools{display:flex;flex-wrap:wrap;align-items:center;gap:2px;min-height:40px;padding:0 6px}
.meshy-vtools-group{display:inline-flex;align-items:center;gap:2px}
.meshy-vtools-end{margin-left:auto}
.meshy-vtools-div{flex:none;width:1px;height:14px;margin:0 4px;border-radius:1px;background:var(--dsw-alias-border-l2)}
.meshy-root .meshy-tool[aria-pressed=true],.meshy-root .meshy-tool[aria-expanded=true]{background:var(--dsw-alias-interactive-bg-active,var(--dsw-alias-interactive-bg-hover));color:var(--dsw-alias-label-primary)}
body[data-ds-dark-theme] .meshy-root .meshy-tool[aria-pressed=true]{color:var(--meshy-accent)}
.meshy-canvas{position:relative;flex:1 1 auto;min-height:0}
.meshy-stage{position:absolute;inset:0}
.meshy-overlay{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:16px;text-align:center;color:var(--dsw-alias-label-secondary)}
.meshy-overlay .meshy-logo{width:28px;height:28px;opacity:.9;animation:meshy-pulse 1.4s ease-in-out infinite}
.meshy-access{overflow:auto;justify-content:flex-start;gap:12px;line-height:1.5;text-wrap:balance}
.meshy-access strong{margin-top:auto;max-width:22em;color:var(--dsw-alias-label-primary);font-weight:600}
.meshy-access span{max-width:24em;margin-top:10px}
.meshy-access :is(a,button){flex:none;display:inline-flex;align-items:center;gap:6px;padding:8px 16px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-primary);text-decoration:none;font:inherit;font-size:13px;font-weight:500;cursor:pointer}
.meshy-access > :last-child{margin-bottom:auto}
.meshy-access :is(a,button):not(.meshy-accent):hover{background:color-mix(in srgb,currentColor 6%,transparent)}
.meshy-viewer-progress{width:min(200px,60%)}
.meshy-chan{appearance:none;position:relative;display:inline-flex;align-items:center;justify-content:center;gap:2px;min-width:28px;height:28px;margin:0;padding:3px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}
.meshy-chan:hover{background:var(--dsw-alias-interactive-bg-hover)}
.meshy-chan img,.meshy-chan-blank{display:block;width:20px;height:20px;border-radius:5px;object-fit:cover;box-shadow:inset 0 0 0 .5px var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-module-platform)}
.meshy-chan img{box-shadow:0 0 0 .5px var(--dsw-alias-border-l2)}
.meshy-chan[aria-pressed=true] img,.meshy-chan[aria-pressed=true] .meshy-chan-blank{box-shadow:0 0 0 1.5px var(--dsw-alias-label-primary)}
body[data-ds-dark-theme] .meshy-root .meshy-chan[aria-pressed=true] img{box-shadow:0 0 0 1.5px var(--meshy-accent)}
.meshy-chan:focus-visible,.meshy-pick:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color);outline-offset:-2px}
.meshy-chan-pick{padding:3px 4px 3px 3px}
.meshy-chan-icon img,.meshy-chan-icon .meshy-chan-blank{display:block;width:16px;height:16px;border-radius:4px;object-fit:cover}
.meshy-stats{position:absolute;left:8px;top:8px;display:grid;grid-template-columns:auto auto;gap:0 12px;margin:0;padding:6px 10px;border-radius:8px;background:color-mix(in srgb,var(--dsw-alias-bg-base) 72%,transparent);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);font-size:11px;line-height:16px;pointer-events:none}
.meshy-stats dt{color:var(--dsw-alias-label-secondary)}
.meshy-stats dd{margin:0;text-align:right;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}
.meshy-anim{position:absolute;left:50%;bottom:8px;transform:translateX(-50%);display:flex;align-items:center;gap:4px;width:min(400px,calc(100% - 16px));padding:2px 4px 2px 2px;border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-bg-base) 84%,transparent);border:.5px solid var(--dsw-alias-border-l2);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);box-shadow:0 4px 12px rgba(0,0,0,.12)}
.meshy-anim-name{display:block;max-width:96px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px}
.meshy-anim-solo{padding:0 4px;color:var(--dsw-alias-label-secondary)}
.meshy-anim-time{flex:none;font-size:11px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;white-space:nowrap}
.meshy-anim-speed{font-size:12px;font-variant-numeric:tabular-nums}
.meshy-anim-scrub{flex:1 1 auto;margin:0 4px}
.meshy-pick{appearance:none;display:inline-flex;align-items:center;gap:2px;height:28px;margin:0;padding:0 6px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;cursor:pointer}
.meshy-pick:hover{background:var(--dsw-alias-interactive-bg-hover)}
.meshy-pick>svg{flex:none;color:var(--dsw-alias-label-tertiary)}
.meshy-slider{position:relative;min-width:48px;height:20px;cursor:pointer;touch-action:none;outline:none;--meshy-slider-on:var(--dsw-alias-label-primary)}
body[data-ds-dark-theme] .meshy-root .meshy-slider{--meshy-slider-on:var(--meshy-accent)}
.meshy-slider-track{position:absolute;left:0;right:0;top:50%;height:4px;margin-top:-2px;border-radius:2px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 14%,transparent);overflow:hidden}
.meshy-slider-fill{position:absolute;left:0;top:0;bottom:0;width:var(--meshy-pct);background:var(--meshy-slider-on)}
.meshy-slider-thumb{position:absolute;top:50%;left:var(--meshy-pct);width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;background:#fff;box-shadow:0 0 0 1.5px var(--meshy-slider-on),0 1px 3px rgba(0,0,0,.25)}
.meshy-slider:focus-visible .meshy-slider-thumb{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color);outline-offset:2px}
.meshy-pop{display:flex;flex-direction:column;width:248px;padding:2px 0}
.meshy-pop-head{padding:6px 10px 4px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.meshy-pop-row{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:34px;padding:0 10px;font-size:13px}
.meshy-pop-slider{display:grid;grid-template-columns:1fr auto;align-items:center;gap:2px 8px;padding:6px 10px;font-size:13px}
.meshy-pop-slider .meshy-slider{grid-column:1/-1}
.meshy-pop-value{font-size:12px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.meshy-pop-foot{display:flex;justify-content:flex-end;margin-top:4px;padding:4px 6px 2px;border-top:.5px solid var(--dsw-alias-border-l2)}
.meshy-err{color:var(--dsw-alias-state-error-primary)}

/* Right-sidebar Studio */
.meshy-studio{display:flex;flex-direction:column;height:100%;min-height:0;overflow:hidden;container-type:inline-size}
.meshy-studio-head{flex:none;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 8px 8px 12px}
.meshy-studio-head [role=tablist]{width:min(240px,100%)}
.meshy-studio-head [role=tab]{white-space:nowrap}
.meshy-studio-stage{position:relative;flex:1 1 60%;min-height:180px;margin:0 8px;border-radius:var(--dsw-radius-lg,10px);overflow:hidden;background:radial-gradient(120% 90% at 50% 35%,var(--meshy-stage-a) 0%,var(--meshy-stage-b) 100%)}
.meshy-studio-stage .meshy-viewer{position:absolute;inset:0;background:none}
.meshy-image{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:12px;border:0;margin:0;background:none;cursor:zoom-in}
.meshy-image img{max-width:100%;max-height:100%;object-fit:contain;border-radius:6px;box-shadow:0 1px 2px rgba(0,0,0,.08)}
.meshy-pending{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:24px;text-align:center}
.meshy-pending-bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:blur(18px) saturate(.8);opacity:.35}
/* The user's own picture stays recognisable behind the progress; a light blur keeps its lines off the text. */
.meshy-pending-bg[data-input]{filter:blur(3px);opacity:.6}
body[data-ds-dark-theme] .meshy-pending-bg[data-input]{opacity:.35}
/* Over a dark picture the grey note would vanish into it; it takes the primary label colour, as the bar does. */
.meshy-pending-bg[data-input]~.meshy-pending-card .meshy-muted{color:var(--dsw-alias-label-primary)}
.meshy-pending-card{position:relative;display:flex;flex-direction:column;align-items:center;gap:10px;width:min(260px,100%)}
.meshy-pending-card .meshy-progress{width:min(220px,85%)}
.meshy-studio-info{flex:none;display:flex;flex-direction:column;gap:2px;padding:10px 12px 8px}
.meshy-studio-title{display:flex;align-items:center;gap:8px;min-width:0;font-size:14px;line-height:20px;font-weight:500}
.meshy-studio-toolbar{position:absolute;left:50%;bottom:10px;z-index:2;transform:translateX(-50%);display:flex;align-items:center;gap:2px;max-width:calc(100% - 16px);padding:4px;border-radius:12px;white-space:nowrap;background:color-mix(in srgb,var(--dsw-alias-bg-base) 88%,transparent);border:.5px solid var(--dsw-alias-border-l2);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);box-shadow:0 4px 12px rgba(0,0,0,.12)}
.meshy-studio-toolbar .meshy-accent:not(:last-child){margin-right:2px}
.meshy-toolbar-divider{flex:none;width:1px;height:16px;margin:0 4px;background:var(--dsw-alias-border-l2)}
.meshy-tool-menu{gap:2px}
.meshy-preview{position:relative;width:100%;height:100%}
.meshy-studio-stage:has(.meshy-studio-toolbar) .meshy-anim{bottom:58px}
.meshy-preview-cta{position:absolute;left:50%;bottom:12px;z-index:2;transform:translateX(-50%)}
.meshy-preview-cta .meshy-accent{box-shadow:0 2px 8px rgba(0,0,0,.14)}
.meshy-preview:has(.meshy-preview-cta) .meshy-anim{bottom:50px}
.meshy-note{flex:none;margin:0 12px 8px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.meshy-gallery{flex:0 1 auto;max-height:34%;min-height:76px;overflow-y:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(60px,1fr));gap:6px;align-content:start;padding:10px 8px 12px;border-top:.5px solid var(--dsw-alias-border-l2)}
.meshy-tile{appearance:none;position:relative;display:block;aspect-ratio:1;width:100%;margin:0;padding:0;border:0;border-radius:8px;overflow:hidden;background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-tertiary);cursor:pointer}
.meshy-tile img{width:100%;height:100%;object-fit:cover;display:block}
.meshy-tile>.meshy-glyph{position:absolute;inset:0;margin:auto;opacity:.55}
.meshy-tile-name{position:absolute;left:4px;right:4px;bottom:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;line-height:13px;text-align:center;color:var(--dsw-alias-label-secondary)}
.meshy-tile:has(.meshy-tile-name)>.meshy-glyph{bottom:12px}
.meshy-tile::after{content:"";position:absolute;inset:0;border-radius:inherit;box-shadow:inset 0 0 0 .5px var(--dsw-alias-border-l2);pointer-events:none}
.meshy-tile:hover::after{box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l3)}
.meshy-tile[aria-current=true]::after{box-shadow:inset 0 0 0 2px var(--dsw-alias-label-primary)}
.meshy-tile:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color);outline-offset:1px}
.meshy-tile-state{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:color-mix(in srgb,var(--dsw-alias-bg-base) 55%,transparent);color:var(--dsw-alias-label-primary);font-size:11px;font-weight:500;font-variant-numeric:tabular-nums}
.meshy-tile-state[data-err]{color:var(--dsw-alias-state-error-primary)}
.meshy-tile-badge{position:absolute;right:4px;top:4px;display:flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:50%;background:color-mix(in srgb,var(--dsw-alias-bg-base) 80%,transparent);color:var(--dsw-alias-label-primary)}
.meshy-tile .meshy-progress{position:absolute;left:6px;right:6px;bottom:6px;width:auto}
.meshy-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;height:100%;padding:24px;text-align:center}
.meshy-empty .meshy-glyph{color:var(--dsw-alias-label-tertiary);margin-bottom:4px}
.meshy-entries{display:flex;flex-direction:column;gap:8px;width:100%;max-width:320px;margin-top:14px}
.meshy-entry{appearance:none;box-sizing:border-box;display:flex;flex-direction:column;align-items:flex-start;gap:2px;width:100%;margin:0;padding:10px 14px;border:.5px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;text-align:left;cursor:pointer;transition:background-color .15s}
.meshy-entry:hover{background:var(--dsw-alias-bg-module-platform)}
.meshy-entry:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color);outline-offset:1px}
.meshy-entry-label{font-size:13px;font-weight:500;line-height:18px}
.meshy-tab-title{display:inline-flex;align-items:center;gap:6px}
@container (max-width:300px){.meshy-studio-head [role=tablist]{width:100%}}

/* Chat tool cards */
.meshy-tool{container-type:inline-size;margin:2px 0}
.meshy-tool-card{display:flex;gap:12px;padding:10px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg,10px);background:var(--dsw-alias-bg-base);max-width:560px}
.meshy-tool-thumb{appearance:none;position:relative;flex:none;width:76px;height:76px;padding:0;margin:0;border:0;border-radius:8px;overflow:hidden;background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-tertiary);display:flex;align-items:center;justify-content:center}
.meshy-tool-thumb[data-clickable]{cursor:pointer}
.meshy-tool-thumb img{width:100%;height:100%;object-fit:cover;display:block}
.meshy-tool-thumb::after{content:"";position:absolute;inset:0;border-radius:inherit;box-shadow:inset 0 0 0 .5px var(--dsw-alias-border-l2)}
.meshy-tool-body{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}
.meshy-tool-title{font-weight:500;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.meshy-tool-status{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.meshy-tool-status[data-warn]{color:var(--dsw-alias-state-warn-primary);font-weight:500}
.meshy-tool-status .meshy-progress{flex:1;max-width:160px}
.meshy-tool-actions{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:5px}
.meshy-tool-actions .meshy-spacer{flex:1}
.meshy-tool-pre{margin:0;padding:8px 10px;border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-bg-module-platform);font-family:var(--ds-font-family-code,monospace);font-size:11.5px;line-height:17px;white-space:pre-wrap;word-break:break-word;max-height:220px;overflow:auto;color:var(--dsw-alias-label-secondary)}
.meshy-summary{display:inline-flex;align-items:center;gap:6px;min-width:0;margin-left:8px;font-size:12px;color:var(--dsw-alias-label-tertiary)}
.meshy-tool-list{display:flex;flex-direction:column;gap:2px;margin-bottom:6px}
.meshy-tool-list-row{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:28px;padding:0 4px;border-radius:var(--dsw-radius-sm,6px);font-size:12px}
.meshy-tool-list-row:hover{background:var(--dsw-alias-interactive-bg-hover)}
@container (max-width:380px){.meshy-tool-card{gap:10px;padding:8px}.meshy-tool-thumb{width:56px;height:56px}}
@container (max-width:280px){.meshy-tool-card{flex-direction:column}.meshy-tool-thumb{width:100%;height:auto;aspect-ratio:16/9}}

/* Left-sidebar Meshy page */
.meshy-page{box-sizing:border-box;height:100%;overflow-y:auto;container-type:inline-size}
.meshy-page-inner{box-sizing:border-box;max-width:960px;margin:0 auto;padding:40px 32px 48px;display:flex;flex-direction:column;gap:56px}
[role=dialog].meshy-modal{width:min(760px,calc(100vw - 48px));max-width:none}
.meshy-modal-viewer{position:relative;width:100%;height:min(480px,60vh);border-radius:var(--dsw-radius-lg,10px);overflow:hidden}
.meshy-links{display:flex;gap:16px}
.meshy-textlink{display:inline-flex;align-items:center;gap:4px;color:var(--dsw-alias-label-secondary);text-decoration:none}
.meshy-textlink:hover{color:var(--dsw-alias-label-primary)}
/* The Meshy page below the account: the ChatGPT app's home without its prompt box, at its sizes
   in the host's colors; its md and sm breakpoints (768px, 640px) are the page's own width here */
.meshy-page{--meshy-surface:var(--dsw-alias-bg-module-platform);--meshy-surface-strong:color-mix(in srgb,var(--dsw-alias-label-primary) 6%,var(--dsw-alias-bg-module-platform));--meshy-line:var(--dsw-alias-border-l2);--meshy-soft:var(--dsw-alias-label-secondary)}
.meshy-h2{margin:0;font-size:20px;font-weight:600;line-height:25px}
.meshy-block{display:flex;flex-direction:column;gap:16px}
.meshy-home-heading{display:flex;flex-direction:column;gap:6px}
.meshy-home-heading p{margin:0;font-size:14px;line-height:20px;color:var(--meshy-soft)}
.meshy-home-hero{display:flex;flex-direction:column;align-items:center;text-align:center}
.meshy-home-hero h2{margin:0;font-size:34px;font-weight:600;line-height:1.15;text-wrap:balance}
.meshy-suggest{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;width:100%;margin:24px 0 0;padding:0;list-style:none}
.meshy-suggest>li{display:flex;flex:1 1 0;min-width:0;max-width:220px}
.meshy-suggest-item{appearance:none;box-sizing:border-box;display:flex;align-items:center;gap:8px;width:100%;min-width:0;min-height:51px;margin:0;padding:4px 12px 4px 5px;border:1px solid var(--meshy-line);border-radius:14px;background:var(--meshy-surface);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;font-weight:500;line-height:1.25;text-align:left;overflow-wrap:anywhere;cursor:pointer;transition:background-color .15s}
.meshy-suggest-item:hover{background:var(--meshy-surface-strong)}
.meshy-suggest-cover{flex:none;width:40px;height:40px;overflow:hidden;border-radius:10px;background:var(--meshy-surface-strong)}
.meshy-suggest-cover img{display:block;width:100%;height:100%;object-fit:cover;transition:transform .2s}
.meshy-suggest-item:hover .meshy-suggest-cover img{transform:scale(1.05)}
.meshy-recent{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px;margin:0;padding:0;list-style:none}
.meshy-recent-tile{position:relative;aspect-ratio:1;overflow:hidden;border:1px solid var(--meshy-line);border-radius:16px;background:var(--meshy-surface)}
.meshy-recent-open{appearance:none;position:absolute;inset:0;display:flex;align-items:center;justify-content:center;margin:0;padding:0;border:0;background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer}
.meshy-recent-open:disabled{cursor:default}
.meshy-recent-open img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .5s ease}
.meshy-recent-tile:hover .meshy-recent-open img{transform:scale(1.05)}
.meshy-recent-info{pointer-events:none;position:absolute;left:0;right:0;bottom:0;display:flex;align-items:flex-end;justify-content:space-between;gap:8px;padding:40px 12px 12px;background:linear-gradient(to bottom,transparent,rgba(0,0,0,.7));color:#fff}
.meshy-recent-text{display:flex;flex-direction:column;min-width:0}
.meshy-recent-title,.meshy-recent-meta{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.meshy-recent-title{font-size:12px;font-weight:500;line-height:16px}
.meshy-recent-meta{font-size:11px;line-height:15px;opacity:.8}
.meshy-recent-action{pointer-events:auto;appearance:none;display:inline-flex;align-items:center;justify-content:center;flex:none;width:32px;height:32px;margin:0;padding:0;border:0;border-radius:50%;background:rgba(255,255,255,.9);color:#000;cursor:pointer;opacity:0;transition:opacity .15s}
.meshy-recent-tile:hover .meshy-recent-action,.meshy-recent-action:focus-visible{opacity:1}
@media (hover:none){.meshy-recent-action{opacity:1}}
.meshy-recent-open:focus-visible,.meshy-recent-action:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color);outline-offset:-2px}
.meshy-steps,.meshy-tips{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:0;padding:0;list-style:none}
.meshy-step{display:flex;flex-direction:column;gap:20px;padding:20px;border:1px solid var(--meshy-line);border-radius:16px;background:var(--meshy-surface)}
.meshy-step-n{display:inline-flex;align-items:center;justify-content:center;flex:none;width:36px;height:36px;border-radius:50%;background:var(--meshy-surface-strong);font-size:14px;font-weight:700}
.meshy-step-copy{display:flex;flex-direction:column;gap:6px;min-width:0}
.meshy-step-title{display:flex;align-items:center;gap:8px;font-size:16px;font-weight:600;line-height:24px}
.meshy-step-title svg,.meshy-tip>svg{flex:none;color:var(--meshy-soft)}
.meshy-step-body{font-size:14px;line-height:1.625;color:var(--meshy-soft)}
.meshy-tip{display:flex;gap:12px;padding:16px;border:1px solid var(--meshy-line);border-radius:16px;background:var(--meshy-surface)}
.meshy-tip .meshy-step-copy{gap:4px}
.meshy-tip-title{font-size:14px;font-weight:600;line-height:20px}
.meshy-pill-btn{appearance:none;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:6px;height:40px;margin:0;padding:0 16px;border:1px solid var(--meshy-line);border-radius:999px;background:var(--meshy-surface);color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;font-weight:500;line-height:20px;white-space:nowrap;cursor:pointer;transition:background-color .2s,filter .2s}
.meshy-pill-btn:hover{background:var(--meshy-surface-strong)}
.meshy-pill-btn[data-primary]{border-color:transparent;background:var(--meshy-accent);color:#0d0d0d}
.meshy-pill-btn:disabled{cursor:default;opacity:.5}
.meshy-pill-btn[data-primary]:hover{background:var(--meshy-accent);filter:brightness(.95)}
.meshy-start{position:relative;isolation:isolate;overflow:hidden;border:1px solid var(--meshy-line);border-radius:24px}
.meshy-start>img{position:absolute;inset:0;z-index:-2;width:100%;height:100%;object-fit:cover;object-position:center 35%}
.meshy-start::before{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(to right,var(--dsw-alias-bg-base) 0%,color-mix(in srgb,var(--dsw-alias-bg-base) 85%,transparent) 50%,color-mix(in srgb,var(--dsw-alias-bg-base) 20%,transparent) 100%)}
.meshy-start-copy{box-sizing:border-box;display:flex;flex-direction:column;align-items:flex-start;gap:20px;max-width:60%;padding:40px 36px}
.meshy-start-eyebrow{font-size:12px;font-weight:600;letter-spacing:.12em;line-height:16px;text-transform:uppercase;color:var(--meshy-soft)}
.meshy-start h2{margin:0;font-size:32px;font-weight:700;line-height:1.25;text-wrap:balance}
.meshy-start p{margin:0;max-width:420px;font-size:16px;line-height:1.625;color:var(--meshy-soft)}
.meshy-start-actions{display:flex;flex-wrap:wrap;align-items:center;gap:12px}
.meshy-presets{scroll-margin-top:24px}
.meshy-presets-body{display:flex;align-items:flex-start;gap:24px}
.meshy-rail{position:sticky;top:16px;display:flex;flex-direction:column;gap:4px;flex:none;width:180px;margin:0;padding:0;list-style:none}
.meshy-rail>li{flex:none}
.meshy-rail-item{appearance:none;box-sizing:border-box;display:flex;align-items:center;width:100%;height:36px;margin:0;padding:0 14px;border:0;border-radius:12px;background:transparent;color:var(--meshy-soft);font:inherit;font-size:13px;font-weight:500;line-height:20px;text-align:left;white-space:nowrap;cursor:pointer;transition:background-color .15s,color .15s}
.meshy-rail-item:hover{background:var(--meshy-surface);color:var(--dsw-alias-label-primary)}
.meshy-rail-item[aria-pressed=true]{background:var(--meshy-surface-strong);color:var(--dsw-alias-label-primary)}
.meshy-preset-list{display:flex;flex-direction:column;gap:12px;flex:1;min-width:0;margin:0;padding:0;list-style:none}
.meshy-preset{display:flex;align-items:stretch;gap:16px;padding:12px;border:1px solid var(--meshy-line);border-radius:16px;background:var(--meshy-surface)}
.meshy-preset-cover{position:relative;flex:none;width:280px;aspect-ratio:4/3;overflow:hidden;border-radius:12px;background:var(--meshy-surface-strong)}
.meshy-preset-cover img{box-sizing:border-box;display:block;width:100%;height:100%;object-fit:cover}
.meshy-preset-cover[data-fit=contain] img{object-fit:contain;padding:12px}
.meshy-preset-text{display:flex;flex-direction:column;gap:8px;flex:1;min-width:0;padding:4px 8px 4px 0}
.meshy-preset-text h3{margin:0;font-size:16px;font-weight:600;line-height:24px}
.meshy-preset-text p{margin:0;font-size:14px;line-height:1.625;color:var(--meshy-soft)}
.meshy-tag{display:inline-flex;align-items:center;height:24px;padding:0 8px;border-radius:6px;background:var(--meshy-surface-strong);color:var(--meshy-soft);font-size:11px;font-weight:500}
.meshy-preset-cta{margin-top:auto;padding-top:8px}
.meshy-works{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:24px clamp(12px,1.7cqw,20px);margin:0;padding:0;list-style:none}
.meshy-work-open{appearance:none;display:flex;flex-direction:column;gap:10px;width:100%;margin:0;padding:0;border:0;border-radius:14px;background:none;color:var(--dsw-alias-label-primary);font:inherit;text-align:left;cursor:pointer}
.meshy-work-cover{position:relative;display:flex;align-items:center;justify-content:center;aspect-ratio:4/3;overflow:hidden;border-radius:14px;background:var(--meshy-surface-strong);color:var(--dsw-alias-label-tertiary)}
.meshy-work-cover>:is(img,video){position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
/*
 * The card's play control, pinned bottom left. At rest DrawAI's card mark (play and length); playing, play turns to
 * pause and DrawAI's 4px player bar opens in the middle, pushing the time to the right end, where "0:00 / " opens
 * before the length. The pill grows by flex-grow 0 to 1 and the elapsed part by a 0fr to 1fr grid column, so no
 * width is fixed; nothing else in the card moves.
 */
.meshy-work-play{position:absolute;left:10px;right:10px;bottom:10px;display:flex;color:#fff;pointer-events:none}
.meshy-work-pill{display:flex;align-items:center;flex:0 1 auto;min-width:0;padding:3px 8px;border-radius:7px;background:rgba(18,20,32,.6);font-size:11px;line-height:16px;font-variant-numeric:tabular-nums;white-space:nowrap;backdrop-filter:blur(12px);transition:flex-grow .2s cubic-bezier(.2,0,0,1)}
.meshy-work-mark{position:relative;flex:none;width:11px;height:11px;margin-right:6px}
.meshy-work-mark svg{position:absolute;inset:0;transition:opacity .2s,transform .2s cubic-bezier(.2,0,0,1)}
.meshy-work-mark svg+svg,.meshy-work-play[data-on] .meshy-work-mark svg:first-child{opacity:0;transform:scale(.4)}
.meshy-work-track{flex:1 1 0;min-width:0;height:4px;border-radius:2px;background:rgba(255,255,255,.3);overflow:hidden;opacity:0;transition:opacity .2s,margin .2s cubic-bezier(.2,0,0,1)}
.meshy-work-track>span{display:block;height:100%;background:#fff;transform:scaleX(0);transform-origin:left}
.meshy-work-time{display:flex;flex:none}
.meshy-work-elapsed{display:grid;grid-template-columns:0fr;transition:grid-template-columns .2s cubic-bezier(.2,0,0,1)}
.meshy-work-elapsed>span{min-width:0;overflow:hidden}
.meshy-work-play[data-on] .meshy-work-pill{flex-grow:1}
.meshy-work-play[data-on] .meshy-work-mark svg+svg{opacity:1;transform:none}
.meshy-work-play[data-on] .meshy-work-track{opacity:1;margin:0 8px 0 2px}
.meshy-work-play[data-on] .meshy-work-elapsed{grid-template-columns:1fr}
@media (prefers-reduced-motion:reduce){.meshy-work-play *,.meshy-work-backdrop,.meshy-work-film,.meshy-work-fade{transition:none!important}}
/* A card's caption, its name and how it was made: not shown for now (see WorkCard). */
.meshy-work-caption{display:flex;justify-content:space-between;align-items:baseline;gap:4px;flex-wrap:wrap;line-height:1.55}
.meshy-work-caption strong{color:var(--dsw-alias-label-primary);font-size:15px;font-weight:600}
.meshy-work-caption span{color:var(--dsw-alias-label-secondary);font-size:12px}
.meshy-work-open:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color);outline-offset:4px}
.meshy-work-preview{display:flex;flex-direction:column;overflow:hidden;border-radius:16px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);box-shadow:0 20px 25px -5px rgba(0,0,0,.1),0 8px 10px -6px rgba(0,0,0,.1)}
.meshy-work-preview-media{position:relative;display:flex;align-items:center;justify-content:center;aspect-ratio:16/9;max-height:calc(100dvh - 220px);background:#111318;color:rgba(255,255,255,.35)}
.meshy-video :is(.meshy-work-backdrop>:is(img,video),.meshy-work-film){position:absolute;inset:0;width:100%;height:100%;max-height:none;object-fit:contain;border-radius:0;background:none;box-shadow:none}
.meshy-work-model{position:absolute;inset:0;cursor:grab;touch-action:none}
.meshy-work-backdrop{position:absolute;inset:0;pointer-events:none;transition:opacity .3s}
.meshy-work-backdrop[data-gone]{opacity:0}
/* The film's loading overlay, fading out as the film takes over. */
.meshy-work-fade{position:absolute;inset:0;transition:opacity .2s}
.meshy-work-fade[data-gone]{opacity:0}
/* The film waits unseen and out of the pointer's way until it takes over from the light turntable. */
.meshy-work-film{opacity:0;pointer-events:none;transition:opacity .2s}
.meshy-work-film[data-ready]{opacity:1;pointer-events:auto}
.meshy-work-model:active{cursor:grabbing}
/* The 3D preview's own loading and failure overlays, over the dimmed still on the dark media; no z-index of their own, so the close button stays on top. */
.meshy-work-preview-media .meshy-overlay{background:rgba(17,19,24,.55);color:rgba(255,255,255,.88)}
.meshy-work-preview-media .meshy-overlay .meshy-muted{color:rgba(255,255,255,.66)}
.meshy-work-preview-media .meshy-progress{background:rgba(255,255,255,.2)}
.meshy-work-preview-media .meshy-progress>span{background:#fff}
/*
 * The row to switch a work's models, along the bottom of its preview over the model, centred: each one's still only,
 * in a pill like the cards' play control. The others dimmed, the shown one at full light and ringed in white.
 * Its own box only, so the model turns everywhere else.
 */
.meshy-model-picker{position:absolute;left:50%;bottom:12px;display:flex;gap:6px;max-width:calc(100% - 24px);padding:6px;border-radius:12px;background:rgba(18,20,32,.6);backdrop-filter:blur(12px);transform:translateX(-50%)}
.meshy-model-picker button{appearance:none;position:relative;display:block;flex:none;margin:0;padding:0;border:0;border-radius:8px;background:none;cursor:pointer}
.meshy-model-picker img{display:block;width:40px;height:40px;border-radius:8px;object-fit:cover;opacity:.55;box-shadow:inset 0 0 0 1px rgba(255,255,255,.12);transition:opacity .15s,box-shadow .15s}
.meshy-model-picker button:hover img{opacity:.85}
.meshy-model-picker button[aria-pressed=true] img{opacity:1;box-shadow:0 0 0 2px #fff}
.meshy-model-picker button:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color);outline-offset:3px}
/* Where each model's file stands: in colour once down, grey until then; a bar filling as it comes down, a clock while it waits, "!" if it failed. */
.meshy-model-picker button:not([data-status=ready]) img{filter:grayscale(1)}
.meshy-model-bar{position:absolute;left:5px;right:5px;bottom:5px;height:3px;border-radius:2px;background:rgba(255,255,255,.3);overflow:hidden;pointer-events:none}
.meshy-model-bar>span{display:block;height:100%;background:#fff;transform:scaleX(0);transform-origin:left;transition:transform .2s linear}
.meshy-model-mark{position:absolute;right:-4px;bottom:-4px;display:flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:50%;background:#30333d;color:#fff;font-size:11px;font-weight:700;line-height:1;box-shadow:0 0 0 1.5px rgba(18,20,32,.9);pointer-events:none}
.meshy-work-preview-text{display:flex;flex-direction:column;gap:6px;padding:16px 20px 20px}
.meshy-work-preview-text h3{margin:0;font-size:18px;font-weight:600;line-height:26px}
.meshy-work-preview-text p{margin:0;color:var(--meshy-soft);font-size:14px;line-height:22px}
.meshy-work-tags{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}
@container (max-width:760px){.meshy-page .meshy-works{grid-template-columns:repeat(2,minmax(0,1fr))}.meshy-page .meshy-work-caption{flex-direction:column}}
@container (max-width:560px){.meshy-page .meshy-works{grid-template-columns:1fr}.meshy-page .meshy-work-caption{flex-direction:row}}
.meshy-suggest-item:focus-visible,.meshy-pill-btn:focus-visible,.meshy-rail-item:focus-visible,.meshy-video-close:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color);outline-offset:2px}
.meshy-video-layer{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;padding:32px;background:rgba(0,0,0,.4)}
.meshy-video{position:relative;width:100%;max-width:960px}
.meshy-video video{display:block;width:100%;max-height:calc(100dvh - 64px);border-radius:16px;background:#000;box-shadow:0 20px 25px -5px rgba(0,0,0,.1),0 8px 10px -6px rgba(0,0,0,.1)}
.meshy-video-close{appearance:none;position:absolute;top:8px;right:8px;z-index:2;display:flex;align-items:center;justify-content:center;width:36px;height:36px;margin:0;padding:0;border:0;border-radius:50%;background:rgba(0,0,0,.6);color:#fff;cursor:pointer}
.meshy-video-close:hover{background:rgba(0,0,0,.8)}
/* Full-round shapes stay circles and pills under the host's superellipse corners (its corner-shape.css) */
.meshy-step-n,.meshy-pill-btn,.meshy-video-close,.meshy-recent-action,.meshy-badge,.meshy-dot,.meshy-progress,.meshy-progress>span,.meshy-skeleton[data-round],.meshy-slider-track,.meshy-slider-thumb,.meshy-tile-badge,.meshy-work-track,.meshy-model-bar,.meshy-model-mark,.meshy-update-line,.meshy-update-line-close,.meshy-bar-tabs button[aria-current=page]::after{corner-shape:round}
@container (max-width:767px){.meshy-page-inner{gap:48px;padding:40px 16px}.meshy-h2{font-size:18px;line-height:22px}.meshy-home-hero h2{font-size:26px}.meshy-suggest{justify-content:flex-start}.meshy-suggest>li{flex:0 0 calc(50% - 4px);max-width:none}.meshy-page .meshy-recent{grid-template-columns:repeat(3,minmax(0,1fr))}.meshy-page .meshy-steps,.meshy-page .meshy-tips{grid-template-columns:1fr}.meshy-step{flex-direction:row;gap:16px;padding:16px}.meshy-step-title{font-size:14px;line-height:20px}.meshy-start>img{object-position:70% center}.meshy-start-copy{max-width:none;padding:28px 24px}.meshy-start h2{font-size:24px}.meshy-start p{font-size:14px}.meshy-presets-body{flex-direction:column;align-items:stretch;gap:16px}.meshy-rail{position:static;flex-direction:row;gap:8px;width:auto;overflow-x:auto}.meshy-rail-item{width:auto;border-radius:999px;corner-shape:round}.meshy-preset-cover{width:240px}}
@container (max-width:639px){.meshy-page .meshy-recent{grid-template-columns:repeat(2,minmax(0,1fr))}.meshy-preset{flex-direction:column}.meshy-preset-cover{width:100%;aspect-ratio:16/10}.meshy-preset-text{padding:4px 0}.meshy-video-layer{padding:16px}.meshy-video video{max-height:calc(100dvh - 32px)}}
/* The Meshy page's header, after the DrawAI plugin's: the logo and name, the tabs in the middle, the account at the right. */
.meshy-bar{position:relative;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:12px;margin:8px 0 -24px}
/*
 * A newer release, in one line laid over the space above the bar (the page's top padding and the bar's own margin,
 * 48px): out of the flow, so the bar and all below sit where they do with or without it. Centred, one line, the name
 * cut short if the page is too narrow.
 */
.meshy-update-line{position:absolute;bottom:100%;left:50%;display:flex;align-items:center;gap:6px;box-sizing:border-box;max-width:100%;height:24px;margin-bottom:12px;padding:0 4px 0 10px;border-radius:12px;background:var(--meshy-surface);color:var(--meshy-soft);font-size:12px;line-height:18px;white-space:nowrap;transform:translateX(-50%)}
.meshy-update-line-title{min-width:0;overflow:hidden;text-overflow:ellipsis;color:var(--dsw-alias-label-primary);font-weight:500}
.meshy-update-line a,.meshy-update-line button{appearance:none;display:inline-flex;align-items:center;gap:2px;flex:none;margin:0;padding:0;border:0;background:none;color:var(--meshy-soft);font:inherit;text-decoration:none;cursor:pointer}
.meshy-update-line a:hover,.meshy-update-line button:hover{color:var(--dsw-alias-label-primary)}
.meshy-update-line .meshy-update-line-close{justify-content:center;width:18px;height:18px;margin-left:2px;border-radius:50%}
.meshy-update-line .meshy-update-line-close:hover{background:var(--meshy-surface-strong)}
.meshy-update-line :is(a,button):focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color);outline-offset:2px}
.meshy-bar-brand{display:inline-flex;align-items:center;gap:9px;justify-self:start;font-size:22px;font-weight:700;line-height:34px;letter-spacing:-.04em}
.meshy-bar-brand .meshy-logo{width:33px;height:33px;border-radius:10px}
.meshy-bar-tabs{display:flex;gap:30px}
.meshy-bar-tabs button{appearance:none;position:relative;display:inline-flex;flex-direction:column;align-items:center;margin:0;padding:8px 0;border:0;background:transparent;color:var(--meshy-soft);font:inherit;font-size:14px;font-weight:500;line-height:22px;white-space:nowrap;cursor:pointer;transition:color .2s}
.meshy-bar-tabs button::before{content:attr(data-label);height:0;overflow:hidden;visibility:hidden;font-weight:650;pointer-events:none}
.meshy-bar-tabs button:hover,.meshy-bar-tabs button[aria-current=page]{color:var(--dsw-alias-label-primary)}
.meshy-bar-tabs button[aria-current=page]{font-weight:650}
.meshy-bar-tabs button[aria-current=page]::after{content:'';position:absolute;right:20%;bottom:0;left:20%;height:3px;border-radius:3px;background:var(--meshy-accent)}
/* As tall as the sign-in buttons, so the account takes the same room loading, signed in or out. */
.meshy-bar-account{display:flex;align-items:center;gap:8px;justify-self:end;min-height:38px}
.meshy-bar-text{appearance:none;box-sizing:border-box;display:inline-flex;align-items:center;gap:7px;height:38px;margin:0;padding:0 10px;border:0;border-radius:10px;background:transparent;color:var(--meshy-soft);font:inherit;font-size:13px;line-height:20px;white-space:nowrap;cursor:pointer}
.meshy-bar-text:hover{background:var(--meshy-surface);color:var(--dsw-alias-label-primary)}
/* The website header's credits pill: the icon, the balance and a gold "+". */
.meshy-bar-credits{box-sizing:border-box;display:inline-flex;align-items:center;gap:8px;height:32px;margin-right:4px;padding:0 4px 0 12px;border-radius:10px;background:var(--meshy-surface);color:var(--dsw-alias-label-primary);font-size:13px;font-weight:700;line-height:18px;font-variant-numeric:tabular-nums;text-decoration:none;white-space:nowrap;transition:background-color .1s}
.meshy-bar-credits:hover{background:var(--meshy-surface-strong)}
span.meshy-bar-credits:hover{background:var(--meshy-surface)}
.meshy-credit-plus{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:6px;background:linear-gradient(90deg,#f9e855,#e99430);color:#0d0d0d}
.meshy-bar-credits:hover .meshy-credit-plus{background:linear-gradient(90deg,#f9bd55,#e689a1)}
body[data-ds-dark-theme] .meshy-root .meshy-credit-num{background:linear-gradient(90deg,#f9e855,#e99430);-webkit-background-clip:text;background-clip:text;color:transparent}
/* The avatar and its menu, as the website header's. */
.meshy-avatar-menu{position:relative;display:inline-flex}
.meshy-avatar{appearance:none;position:relative;display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;margin:0;padding:0;border:0;border-radius:50%;corner-shape:round;background:var(--meshy-surface-strong);color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;font-weight:600;cursor:pointer;transition:box-shadow .15s}
.meshy-avatar:hover,.meshy-avatar[aria-expanded=true]{box-shadow:0 0 0 2px var(--meshy-line)}
.meshy-avatar-dot{position:absolute;top:-1px;right:-1px;width:9px;height:9px;border-radius:50%;corner-shape:round;background:var(--dsw-alias-state-success-primary);box-shadow:0 0 0 2px var(--dsw-alias-bg-base)}
.meshy-avatar-dot[data-warn]{background:var(--dsw-alias-state-warn-primary)}
.meshy-menu{position:absolute;top:100%;right:0;z-index:30;box-sizing:border-box;display:flex;flex-direction:column;width:300px;margin-top:10px;padding:8px;border:1px solid var(--meshy-line);border-radius:16px;background:var(--dsw-alias-bg-base);box-shadow:0 16px 40px -12px rgb(0 0 0 / .22),0 4px 12px -6px rgb(0 0 0 / .1);animation:meshy-menu-in .14s ease-out}
@keyframes meshy-menu-in{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}
.meshy-menu::before{content:'';position:absolute;right:0;bottom:100%;left:0;height:12px}
.meshy-menu-head{display:flex;align-items:center;gap:12px;padding:8px 8px 12px}
.meshy-menu-avatar{display:inline-flex;align-items:center;justify-content:center;flex:none;width:40px;height:40px;border-radius:50%;corner-shape:round;background:var(--meshy-surface-strong);font-size:16px;font-weight:600}
.meshy-menu-who{display:flex;flex-direction:column;gap:2px;min-width:0}
.meshy-menu-name{overflow:hidden;font-size:14px;font-weight:600;line-height:20px;text-overflow:ellipsis;white-space:nowrap}
.meshy-menu-sub{overflow:hidden;color:var(--meshy-soft);font-size:12px;line-height:16px;text-overflow:ellipsis;white-space:nowrap}
.meshy-menu-note{display:flex;align-items:flex-start;gap:8px;margin:0 0 8px;padding:8px 10px;border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 10%,transparent);color:var(--dsw-alias-label-primary);font-size:12px;line-height:18px}
.meshy-menu-note .meshy-dot{margin-top:6px}
.meshy-menu-group{display:flex;flex-direction:column;gap:2px;padding:6px 0;border-top:1px solid var(--meshy-line);border-bottom:1px solid var(--meshy-line)}
.meshy-menu-item{appearance:none;box-sizing:border-box;display:flex;align-items:center;gap:10px;min-height:36px;margin:0;padding:6px 8px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;line-height:20px;text-align:left;text-decoration:none;cursor:pointer;transition:background-color .1s}
.meshy-menu-item>svg:first-child{flex:none;color:var(--meshy-soft)}
.meshy-menu-item:hover,.meshy-menu-item:focus-visible{background:var(--dsw-alias-interactive-bg-hover);outline:none}
.meshy-menu-item>:last-child:not(:first-child):not(:only-child){margin-left:auto;color:var(--meshy-soft)}
.meshy-menu-foot{display:flex;align-items:center;justify-content:flex-end;gap:8px;padding:10px 4px 2px 8px;color:var(--meshy-soft);font-size:11px;line-height:16px}
.meshy-menu-out{appearance:none;box-sizing:border-box;display:inline-flex;align-items:center;gap:5px;flex:none;height:28px;margin:0;padding:0 10px;border:1px solid var(--meshy-line);border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;line-height:16px;cursor:pointer}
.meshy-menu-out:hover,.meshy-menu-out:focus-visible{background:var(--meshy-surface);outline:none}
.meshy-bar-primary{appearance:none;box-sizing:border-box;display:inline-flex;align-items:center;gap:6px;flex:none;height:38px;margin:0;padding:0 17px;border:0;border-radius:10px;background:var(--meshy-accent);color:#0d0d0d;font:inherit;font-size:13px;font-weight:600;line-height:18px;text-decoration:none;white-space:nowrap;cursor:pointer}
.meshy-bar-primary:hover{filter:brightness(.95)}
.meshy-bar-tabs button:focus-visible,.meshy-bar-text:focus-visible,.meshy-bar-primary:focus-visible,.meshy-bar-credits:focus-visible,.meshy-avatar:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color);outline-offset:2px}
[role=dialog].meshy-settings-modal{width:min(560px,calc(100vw - 48px));max-width:none}
/* My assets, as the ChatGPT app's: the section and filter pills, the grid, the empty state, the pages. */
.meshy-assets{display:flex;flex-direction:column;gap:16px}
.meshy-sr-only{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
.meshy-asset-pills{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.meshy-asset-pill{appearance:none;display:inline-flex;align-items:center;gap:6px;height:36px;margin:0;padding:0 12px;border:0;border-radius:999px;corner-shape:round;background:transparent;color:var(--meshy-soft);font:inherit;font-size:13px;font-weight:500;line-height:18px;cursor:pointer;transition:background-color .15s,color .15s}
.meshy-asset-pill:hover{background:var(--meshy-surface);color:var(--dsw-alias-label-primary)}
.meshy-asset-pill[aria-pressed=true]{background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-base)}
.meshy-asset-pill:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color);outline-offset:2px}
.meshy-asset-pills-sep{width:1px;height:20px;margin:0 6px;background:var(--meshy-line)}
.meshy-recent.meshy-assets-grid{grid-template-columns:repeat(4,minmax(0,1fr))}
/* Waiting, an error and the empty state take the empty state's room, so the page under them stays put when the list answers. */
.meshy-assets-wait{display:flex;align-items:center;justify-content:center;box-sizing:border-box;min-height:306px;color:var(--meshy-soft)}
.meshy-spin{animation:meshy-spin 1s linear infinite}
@keyframes meshy-spin{to{transform:rotate(360deg)}}
.meshy-assets-error{display:flex;align-items:center;justify-content:center;box-sizing:border-box;min-height:306px;margin:0;color:var(--dsw-alias-state-error-primary);font-size:14px;text-align:center}
.meshy-assets-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;box-sizing:border-box;min-height:306px;padding:64px 24px;border:1px dashed var(--meshy-line);border-radius:16px;text-align:center}
.meshy-assets-empty-icon{display:inline-flex;align-items:center;justify-content:center;width:48px;height:48px;border-radius:16px;background:var(--meshy-surface);color:var(--meshy-soft)}
.meshy-assets-empty-title{margin:0;font-size:16px;font-weight:600;line-height:24px}
.meshy-assets-empty-body{max-width:360px;margin:0 0 8px;color:var(--meshy-soft);font-size:14px;line-height:20px}
.meshy-assets-pager{display:flex;align-items:center;justify-content:center;gap:12px;color:var(--meshy-soft);font-size:14px;font-variant-numeric:tabular-nums}
.meshy-assets-count{margin:0;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:16px;text-align:center}
@container (max-width:767px){.meshy-recent.meshy-assets-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
@container (max-width:639px){.meshy-recent.meshy-assets-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@container (max-width:767px){.meshy-bar{grid-template-columns:1fr auto;row-gap:8px}.meshy-bar-tabs{grid-column:1/-1;grid-row:2;gap:24px;overflow-x:auto}}
@media (prefers-reduced-motion:reduce){.meshy-root *,.meshy-root *::before,.meshy-root *::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important}.meshy-recent-tile:hover .meshy-recent-open img{transform:none}}
`;
function ensureStyles() {
	if (typeof document === "undefined") return;
	const id = "meshy-dsh/client.css";
	let tag = document.querySelector(`style[data-plugin-css="${id}"]`);
	if (!tag) {
		tag = document.createElement("style");
		tag.dataset.plugin = "meshy-dsh";
		tag.dataset.pluginCss = id;
		document.head.append(tag);
	}
	if (tag.textContent !== CSS$1) tag.textContent = CSS$1;
}
ensureStyles();

// src/client/formats.ts
/** File extensions the preview opens, in the order a task's saved files are preferred. */
const MODEL_EXTENSIONS = [
	"glb",
	"3mf",
	"fbx",
	"obj",
	"stl"
];
/** GLB and 3MF can do every Studio step; the others only through the task that made them. */
const STUDIO_EXTENSIONS = ["glb", "3mf"];
/** The lower-case extension of a path, without the dot. */
function extensionOf(path) {
	const name = path.split(/[\\/]/).pop() ?? "";
	const dot = name.lastIndexOf(".");
	return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}
/** The Z-up formats (3D printing's): STL and 3MF. The others are Y-up, FBX after its own conversion. */
function defaultZUp(format) {
	return format === "stl" || format === "3mf";
}
/**
* The workspace path of a file an OBJ or MTL names, next to `base` (a workspace-relative file). A
* reference that is absolute, or that climbs out of the workspace, is looked for by its name in
* `base`'s folder instead, as model viewers usually do.
*/
function relatedPath(base, ref) {
	const dir = base.replace(/\\/g, "/").split("/").slice(0, -1);
	const clean = ref.replace(/\\/g, "/").trim();
	const name = clean.split("/").pop() ?? clean;
	if (/^(?:[a-z]+:|\/)/i.test(clean)) return [...dir, name].join("/");
	const parts = [...dir];
	for (const part of clean.split("/")) {
		if (!part || part === ".") continue;
		if (part === "..") {
			if (parts.length === 0) return [...dir, name].join("/");
			parts.pop();
		} else parts.push(part);
	}
	return parts.join("/");
}

// src/client/handoff.tsx
/** The largest image saved (the host refuses larger ones too). */
const MAX_IMAGE_BYTES = 20 << 20;
/** The largest video saved: the most Meshy's video to motion takes (the host refuses larger ones too). */
const MAX_VIDEO_BYTES = 2e8;
/** The notice for an entry's outcome, if it needs one; `entry` tells a video's notices from an image's. */
function handOffNotice(result, t, entry) {
	switch (result.status) {
		case "composer": return { text: t("sidebar.composerAdded") };
		case "copied": return { text: t("sidebar.composerCopied") };
		case "tooMany": return {
			text: entry?.video ? t("entry.tooManyVideos") : t("entry.tooMany", { count: result.max }),
			warn: true
		};
		case "failed": return {
			text: t(entry?.video ? "entry.videoFailed" : "entry.uploadFailed", { message: result.message }),
			warn: true
		};
		default: return;
	}
}
/** A notice as the host's toast: a check for done, the warning sign for a problem. */
function NoticeToast({ notice, anchor, onDone }) {
	return notice.warn ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Toast, {
		text: notice.text,
		icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconWarningOutlineRegular, {}),
		anchor,
		onDone
	}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Toast, {
		text: notice.text,
		tone: "success",
		anchor,
		onDone
	});
}
const composers = /* @__PURE__ */ new Map();
const composerWaiters = /* @__PURE__ */ new Set();
/** How long a request started from the Meshy page waits for its new session's composer. */
const NEW_SESSION_MS = 1e4;
/**
* The next chat composer to mount, for a request started outside any chat: dsh opens the new
* session without naming it, and its composer reports itself as it mounts. Undefined after `ms`.
*/
function nextComposer(ms) {
	return new Promise((resolve) => {
		const done = (found) => {
			clearTimeout(timer);
			composerWaiters.delete(waiter);
			resolve(found);
		};
		const waiter = (sessionId, composer) => done({
			sessionId,
			composer
		});
		const timer = setTimeout(() => done(), ms);
		composerWaiters.add(waiter);
	});
}
/**
* An invisible `conversation.input.overlay` entry: it records its chat's input actions, so an
* entry opened outside the conversation (the /meshy command, the Studio) can fill the composer.
*/
function ComposerTracker(props) {
	const draftEmpty = props.useInput ? props.useInput((s) => !s.draft.trim()) : void 0;
	const empty = (0, react.useRef)(draftEmpty);
	empty.current = draftEmpty;
	const anchor = (0, react.useRef)(null);
	const [notice, setNotice] = (0, react.useState)();
	const { meshySession: id, inputActions: actions } = props;
	(0, react.useEffect)(() => {
		if (!id || !actions) return;
		const entry = {
			actions,
			draftEmpty: () => empty.current,
			focus: () => focusEditor(anchor.current),
			notify: (n) => setNotice((prev) => ({
				...n,
				seq: (prev?.seq ?? 0) + 1
			}))
		};
		composers.set(id, entry);
		for (const waiter of [...composerWaiters]) waiter(id, entry);
		return () => {
			if (composers.get(id) === entry) composers.delete(id);
		};
	}, [id, actions]);
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
		ref: anchor,
		hidden: true
	}), notice && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(NoticeToast, {
		notice,
		onDone: () => setNotice(void 0)
	}, notice.seq)] });
}
/** The composer's editor next to this overlay's anchor, if it can be found. */
function editorNear(anchor) {
	let scope = anchor?.parentElement ?? null;
	for (let depth = 0; scope && depth < 8; depth++) {
		const editor = scope.querySelector("[contenteditable=\"true\"]");
		if (editor) return editor;
		scope = scope.parentElement;
	}
	return null;
}
function isEditable(el) {
	return !!el && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el.isContentEditable);
}
/**
* Put the caret at the end of the composer this overlay belongs to (best effort). A menu that
* started the handoff hands focus back to its button as it closes, so this tries again shortly
* after, unless the user has meanwhile moved to another text field.
*/
function focusEditor(anchor) {
	const attempt = () => {
		try {
			const editor = editorNear(anchor);
			const active = document.activeElement;
			if (!editor || editor.contains(active)) return true;
			if (isEditable(active)) return false;
			editor.focus({ preventScroll: true });
			const range = document.createRange();
			range.selectNodeContents(editor);
			range.collapse(false);
			const selection = window.getSelection();
			selection?.removeAllRanges();
			selection?.addRange(range);
			return true;
		} catch {
			return false;
		}
	};
	if (!attempt()) return;
	for (const delay of [150, 400]) setTimeout(attempt, delay);
}
/** The browser's file chooser for PNG, JPEG or WebP images; resolves to [] when cancelled. */
function pickImages(multiple) {
	return pickFiles("image/png,image/jpeg,image/webp", multiple);
}
/** The browser's file chooser for one MP4, MOV or AVI video; resolves to [] when cancelled. */
function pickVideo() {
	return pickFiles("video/mp4,video/quicktime,video/x-msvideo,.mp4,.mov,.avi", false);
}
function pickFiles(accept, multiple) {
	return new Promise((resolve) => {
		const input = document.createElement("input");
		input.type = "file";
		input.accept = accept;
		input.multiple = multiple;
		input.style.display = "none";
		let settled = false;
		const done = (files) => {
			if (settled) return;
			settled = true;
			input.remove();
			resolve(files);
		};
		input.addEventListener("change", () => done([...input.files ?? []]));
		input.addEventListener("cancel", () => done([]));
		document.body.appendChild(input);
		input.click();
	});
}
/** Save one picked image under meshy_input/ in the chat's workspace; resolves to its path. */
async function saveImage(sessionId, file, t) {
	if (file.size > 20971520) throw new Error(t("entry.tooBig", {
		name: file.name,
		max: 20
	}));
	return saveInput(sessionId, file, "image");
}
/** Save one picked video under meshy_input/ in the chat's workspace; resolves to its path. */
async function saveVideo(sessionId, file, t) {
	if (file.size > 2e8) throw new Error(t("entry.tooBig", {
		name: file.name,
		max: MAX_VIDEO_BYTES / 1e6
	}));
	return saveInput(sessionId, file, "video");
}
/** Save one file of the kind its entry asked for; the host refuses a file of the other kind. */
async function saveInput(sessionId, file, kind) {
	const query = `session=${encodeURIComponent(sessionId)}&name=${encodeURIComponent(file.name)}&kind=${kind}`;
	const res = await fetch(`api/meshy.input?${query}`, {
		method: "POST",
		cache: "no-store",
		body: file
	});
	const data = await res.json().catch(() => ({}));
	if (!res.ok || typeof data?.file !== "string") throw new Error(data?.error ?? `HTTP ${res.status}`);
	return data.file;
}
/**
* Run one entry picked from the `/meshy` command. dsh removes the typed `/meshy` once the pick
* settles, and only while the draft is unchanged, so the request goes in after that; a problem
* is shown next to the composer.
*/
function handOffFromCommand(sessionId, entry, locale, t) {
	setTimeout(() => {
		handOff(sessionId, entry, locale, t).then((result) => {
			const notice = result.status === "composer" ? void 0 : handOffNotice(result, t);
			if (notice) composers.get(sessionId)?.notify(notice);
		});
	}, 0);
}
/**
* Hand the Meshy page's request to a new session. Words alone go in as the session opens; images
* are saved under that session's meshy_input/ once its composer mounts, and the request naming
* them goes in then.
*/
async function handOffToNewSession(start, images, request, t) {
	if (images.length === 0) {
		start(request([]));
		return { status: "composer" };
	}
	const next = nextComposer(NEW_SESSION_MS);
	start("");
	const found = await next;
	if (!found) return {
		status: "failed",
		message: "the new session did not open"
	};
	let files;
	try {
		files = await Promise.all(images.map((file) => saveImage(found.sessionId, file, t)));
	} catch (err) {
		return {
			status: "failed",
			message: String(err?.message ?? err)
		};
	}
	const { composer } = found;
	const outcome = await putInComposer({
		inputActions: composer.actions,
		draftEmpty: composer.draftEmpty(),
		copy: _deepseek_ai_dsh_client_ui_primitives.writeClipboard
	}, request(files));
	if (outcome === "composer") requestAnimationFrame(() => composer.focus());
	return { status: outcome };
}
/**
* Put a request in a chat's composer, as its input overlay reported it, else copy it to the
* clipboard; the caret goes to the end of the composer.
*/
async function putInChat(sessionId, text) {
	const composer = composers.get(sessionId);
	const outcome = await putInComposer({
		inputActions: composer?.actions,
		draftEmpty: composer?.draftEmpty(),
		copy: _deepseek_ai_dsh_client_ui_primitives.writeClipboard
	}, text);
	if (outcome === "composer") requestAnimationFrame(() => composer?.focus());
	return outcome;
}
/**
* Run one entry for a chat; the composer is the chat's own, else the request is copied. `target`
* is the model a Studio step's request names (a motion from a video names its character).
*/
function handOff(sessionId, entry, locale, t, opts = {}) {
	return runEntry(entry, locale, {
		pick: (multiple, media) => media === "video" ? pickVideo() : pickImages(multiple),
		save: (file) => entry.video ? saveVideo(sessionId, file, t) : saveImage(sessionId, file, t),
		put: (text) => putInChat(sessionId, text),
		onSaving: opts.onSaving
	}, opts.target);
}

// src/client/locales.ts
const NS = "meshy";
const en = {
	nav: "Meshy",
	accountTitle: "Meshy account",
	summary: "Sign in to Meshy, generate 3D assets, and preview models in 3D.",
	tagline: "Turn text and images into 3D models, right in DeepSeek Harness",
	checking: "Checking…",
	signedIn: "Signed in",
	signedOut: "Not signed in",
	unverified: "Needs attention",
	"unverified.hint": "Your saved sign-in couldn't be verified. Refresh, or sign in again.",
	site: "Site",
	"site.global": "Global",
	"site.cn": "China",
	account: "Account",
	credits: "Credits",
	"credits.get": "Get credits",
	more: "Manage account",
	signIn: "Sign in to Meshy",
	"signIn.hint": "Approve once in your browser, and the Meshy tools and skills will use this sign-in from then on.",
	"signIn.scan": "Scan with your phone, or open the link",
	"signIn.scanHint": "Sign in to {host} and approve. This page will update automatically.",
	"signIn.code": "Code",
	"signIn.open": "Open in browser",
	"signIn.waiting": "Waiting for your approval…",
	copy: "Copy code",
	copied: "Copied",
	cancel: "Cancel",
	retry: "Try again",
	refresh: "Refresh",
	signOut: "Sign out",
	"signOut.title": "Sign out of Meshy?",
	"signOut.body": "You'll need to sign in again before the Meshy tools and skills in DeepSeek Harness can generate anything.",
	close: "Close",
	cli: "Meshy CLI {version}",
	versions: "Meshy plugin {plugin} · CLI {cli}",
	"update.title": "Meshy plugin {version} is available",
	"update.hint": "You have {current}. To update, uninstall Meshy from its plugin page, then add meshy-dsh again with Add plugin. You'll stay signed in.",
	"update.hintHere": "You have {current}. To update, uninstall Meshy from this page, then add meshy-dsh again with Add plugin. You'll stay signed in.",
	"update.open": "Open plugin page",
	"update.notes": "What's new",
	"update.hide": "Hide this update notice",
	"update.action": "Update plugin",
	"error.cli": "Meshy CLI not found",
	"error.cliHint": "Reinstall the Meshy plugin under Plugins, then refresh.",
	"error.expired": "The code expired. Start over to get a new one.",
	"error.generic": "Something went wrong: {message}",
	"viewer.title": "3D model",
	"preview.openStudio": "Edit in Meshy Studio",
	"preview.edit": "Edit",
	"viewer.loading": "Loading model…",
	"viewer.failed": "This model can't be displayed",
	"viewer.tooLarge": "The model is {size}, over the {limit} preview limit. Remesh it to a lower face count to preview it.",
	"viewer.preparing": "Preparing model…",
	"viewer.retry": "Try again",
	"viewer.draco": "This GLB uses Draco compression, which the preview can't read. Open it in a 3D app instead.",
	"viewer.gone": "The model file is no longer available. Meshy keeps generated files for 3 days.",
	"viewer.network": "Couldn't download the model. Check your connection and try again.",
	"viewer.corrupt": "Couldn't read the model file.",
	"viewer.unsupported": "The preview only opens GLB, FBX, OBJ, STL and 3MF models.",
	"viewer.threeMfCorrupt": "This 3MF file can't be read, or it has no model to show.",
	"viewer.threeMfTooLarge": "This 3MF is too large to preview. Open it in a slicer instead.",
	"viewer.withheld.free": "You’re on the Free plan, which can’t preview or download models here.",
	"viewer.withheld.free.hint": "Preview this model for free on the Meshy website, or upgrade to preview and download it here.",
	"viewer.withheld.starter": "Downloads on the Starter plan count toward your monthly limit, so models aren’t downloaded here.",
	"viewer.withheld.starter.hint": "Preview this model for free on the Meshy website, or download it there (this counts toward your limit). On Pro, downloads don’t count.",
	"viewer.withheld.other": "Your current plan can’t preview or download this model here.",
	"viewer.withheld.other.hint": "Preview this model for free on the Meshy website, or upgrade to preview and download it here.",
	"viewer.withheld.unknown": "Preview and download this model on the Meshy website.",
	"viewer.upgrade": "Upgrade",
	"viewer.upgradePro": "Upgrade to Pro",
	"viewer.previewOnline": "Preview on Meshy",
	"viewer.downloadAuth": "Sign in again to download this model",
	"viewer.downloadAuth.hint": "This sign-in has no access to model downloads. In Meshy settings, sign out and sign in again, then come back to this model.",
	"viewer.downloadAuth.action": "Open Meshy settings",
	"viewer.tools": "Viewer tools",
	"viewer.display": "Display settings",
	"viewer.grid": "Grid",
	"viewer.stats": "Statistics",
	"viewer.autoRotate": "Auto-rotate",
	"viewer.zUp": "Z axis up",
	"viewer.mode": "Render mode",
	"viewer.mode.solid": "Solid",
	"viewer.mode.unlit": "Unlit",
	"viewer.mode.lit": "Lit",
	"viewer.wireframe": "Wireframe",
	"viewer.skeleton": "Skeleton",
	"viewer.lighting": "Lighting",
	"viewer.lightIntensity": "Intensity",
	"viewer.lightAngle": "Rotation",
	"viewer.lightReset": "Reset lighting",
	"viewer.channels": "Texture channel",
	"viewer.channel.baseColor": "Base color",
	"viewer.channel.roughness": "Roughness",
	"viewer.channel.metallic": "Metallic",
	"viewer.channel.normal": "Normal",
	"viewer.channel.emissive": "Emission",
	"viewer.channel.ao": "Ambient occlusion",
	"viewer.faces": "Faces",
	"viewer.vertices": "Vertices",
	"viewer.size": "File size",
	"viewer.animation": "Animation",
	"viewer.play": "Play",
	"viewer.pause": "Pause",
	"viewer.clip": "Animation clip",
	"viewer.clip.walking": "Walking",
	"viewer.clip.running": "Running",
	"viewer.clip.animation": "Animation",
	"viewer.timeline": "Timeline",
	"viewer.speed": "Playback speed",
	"viewer.reset": "Reset view",
	"page.docs": "Documentation",
	"page.settings": "Account and plugin settings",
	"page.star": "Star us on GitHub",
	"menu.about": "About us",
	"menu.profile": "My profile",
	"menu.plugin": "Plugin info",
	"page.site": "Meshy website",
	"menu.welcome": "Welcome and news",
	"welcome.title": "Welcome to Meshy",
	"welcome.close": "Close welcome",
	"welcome.lead": "Turn a sentence or an image into a 3D model right in your session, then texture, rig and animate it.",
	"welcome.try": "Try these",
	"welcome.try.create": "Text or image to 3D",
	"welcome.try.create.body": "A 3D model from a sentence or an image",
	"welcome.try.create.prompt": "Use Meshy to make a 3D model for me",
	"welcome.try.games": "Games",
	"welcome.try.games.body": "Low-poly, rigged and animated, game-ready",
	"welcome.try.print": "3D printing",
	"welcome.try.print.body": "Export STL, or 3MF for multi-color prints",
	"welcome.showcase": "See the showcase",
	"welcome.tools": "More from Meshy",
	"welcome.tools.blender": "Blender plugin",
	"welcome.tools.blender.detail": "Bring Meshy models into Blender",
	"welcome.tools.unity": "Unity plugin",
	"welcome.tools.unity.detail": "Meshes, PBR textures and animations in Unity",
	"welcome.tools.unreal": "Unreal plugin",
	"welcome.tools.unreal.detail": "Import Meshy models into Unreal Engine",
	"welcome.tools.seeAll": "See all",
	"welcome.later": "Got it",
	"welcome.start": "Start creating",
	"home.failed": "Couldn't start the session: {message}",
	"home.presets": "Discover what you can create",
	"home.presets.filter": "Filter examples",
	"home.presets.tryThis": "Try this",
	"home.heading": "What would you like to turn into 3D?",
	"home.suggest.whatCanIMake": "What can I make?",
	"home.suggest.lowPoly": "Low poly",
	"home.suggest.rigAnimate": "Rig & animate",
	"home.suggest.photoTo3d": "Turn a photo into 3D",
	"home.suggest.textTo3d": "Text to 3D",
	"home.suggest.textTo3d.prompt": "A cozy wooden cabin with a red roof and a stone chimney",
	"home.how": "How it works",
	"home.how.1.title": "Tell the agent what you want",
	"home.how.1.body": "Type a sentence or attach an image in a session: a product, a pet, a doodle.",
	"home.how.2.title": "The agent makes it with Meshy",
	"home.how.2.body": "It shows the cost and asks before spending credits. In a Full access session it doesn't ask, and the card notes the total about every 100 credits. The finished model opens in 3D in Meshy Studio on the right.",
	"home.how.3.title": "Use it anywhere",
	"home.how.3.body": "Download it for games, Blender, AR or your 3D printer.",
	"home.banner.eyebrow": "Meet Meshy 3D",
	"home.banner.title": "One photo or one sentence. One 3D model.",
	"home.banner.body": "Meshy AI's advanced generation models turn a photo or a description into the 3D model you want. No downloads, no 3D software.",
	"home.banner.start": "Start creating",
	"home.banner.examples": "See examples",
	"home.tips": "Good to know",
	"home.tips.skills.title": "No 3D experience needed",
	"home.tips.skills.body": "You describe it, Meshy models it.",
	"home.tips.formats.title": "Works with your tools",
	"home.tips.formats.body": "Download GLB, FBX, OBJ, STL or USDZ for Blender, Unity, Unreal, AR and 3D printers.",
	"home.tips.credits.title": "{credits} free credits to start",
	"home.tips.credits.body": "Tip: a new Meshy account comes with {credits} free credits, enough for up to {models} models.",
	"home.work.withTurntable": "{title}, with a turntable video",
	"home.work.withModel": "{title}, with a 3D model you can rotate",
	"home.work.model.queued": "Waiting to download",
	"home.work.modelLoading": "Downloading, {percent}%",
	"home.work.model.ready": "Downloaded",
	"home.work.model.failed": "Download failed",
	"home.work.list.sep": ", ",
	"home.work.list.last": " and ",
	"home.work.group.models": "Meshy models",
	"home.work.group.videos": "Model renders",
	"home.work.loadingFilm": "Loading HD video…",
	"home.work.tag.meshy7": "Made with Meshy 7",
	"home.work.tag.nativeTexture": "Meshy textures",
	"home.work.tag.blender": "Rendered in Blender",
	"home.work.tag.unreal": "Unreal Engine 5.6",
	"home.work.tag.bake4k": "4K projection bake",
	"home.work.tag.threejs": "three.js live projection",
	"home.work.mouseRanger.title": "Whiskerwind, Mouse Ranger",
	"home.work.mouseRanger.body": "A fantasy mouse ranger, generated with Meshy 7.",
	"home.work.iceQueen.title": "Ice Queen",
	"home.work.iceQueen.body": "A high-detail character finished in Blender with materials, hair and lighting.",
	"home.work.ladyM.title": "Lady M, Sandstorm Ranger",
	"home.work.ladyM.body": "A sandstorm ranger, with materials and cloth finished in Blender.",
	"home.work.girlKnight.title": "Knight in Silver Armor",
	"home.work.girlKnight.body": "Head and armor generated separately, then assembled, with Meshy's native textures. The turntable adds a 4K projection bake on top.",
	"home.work.goblinKid.title": "Goblin Kid",
	"home.work.goblinKid.body": "A character finished in Blender with materials, grime and lighting.",
	"home.work.poetMerman.title": "The Poet and the Merman Prince",
	"home.work.poetMerman.body": "Two characters facing each other, with 4K projection-baked textures.",
	"home.work.oldWoman.title": "Old Woman in Four Moods",
	"home.work.oldWoman.body": "One old woman in four moods ({models}), each its own Meshy 7 model.",
	"home.work.oldWoman.models": "Moods",
	"home.work.oldWoman.model.xi": "joy",
	"home.work.oldWoman.model.nu": "anger",
	"home.work.oldWoman.model.ai": "sorrow",
	"home.work.oldWoman.model.le": "delight",
	"home.work.gildedOwl.title": "Gilded Owl",
	"home.work.gildedOwl.body": "A gilded mechanical owl ornament, generated with Meshy 7.",
	"home.work.jadeDisc.title": "Dragon-Carved Jade Disc",
	"home.work.jadeDisc.body": "A round jade disc carved with dragons, generated with Meshy 7.",
	"home.work.detectiveRoom.title": "Detective's Corner",
	"home.work.detectiveRoom.body": "A detective's room, built and rendered in Unreal Engine 5.6.",
	"home.work.zenCorner.title": "Zen Workbench",
	"home.work.zenCorner.body": "Six props (a workbench, wing chair, bust, ewer, jar and vase), shown live in the browser with three.js projection textures.",
	"home.cat.all": "All",
	"home.cat.gameDev": "Game dev",
	"home.cat.interior": "Interior design",
	"home.cat.figurines": "Figurines & merch",
	"home.cat.productDesign": "Product design",
	"home.cat.printing": "3D printing",
	"home.preset.gameLowPoly.title": "Low-poly for real time",
	"home.preset.gameLowPoly.body": "Low-poly style models with simple shapes and flat colors, for mobile, web and VR games.",
	"home.preset.gameLowPoly.prompt": "A low-poly stylized fir tree with faceted branches and flat green colors, for a mobile game",
	"home.preset.gameCharacter.title": "Rig and animate a character",
	"home.preset.gameCharacter.body": "Generate a humanoid character, then have the agent rig it and add the animations you ask for.",
	"home.preset.gameCharacter.prompt": "A game-ready stylized robot adventurer standing in a T-pose, wearing an orange puffer jacket and blue cargo pants. Then rig it and add a walking animation.",
	"home.preset.gameProps.title": "A whole asset set",
	"home.preset.gameProps.body": "Describe each prop in the same style and build a matching set: wells, carts, barrels and market stalls.",
	"home.preset.gameProps.prompt": "A low-poly medieval village well with a wooden roof and a hanging bucket, hand-painted style, part of a matching set of village props",
	"home.preset.gameArmor.title": "PBR textures",
	"home.preset.gameArmor.body": "Game-ready armor with PBR textures (base color, metallic, roughness, normal) for Unity, Unreal or Blender.",
	"home.preset.gameArmor.prompt": "Dark knight chest armor with glowing red runes and worn, scratched metal edges, game-ready",
	"home.preset.gameWeapon.title": "Stylized weapon",
	"home.preset.gameWeapon.body": "Swords, axes and staffs with PBR materials, for a character's hand or an inventory icon.",
	"home.preset.gameWeapon.prompt": "A fantasy greatsword with a dark steel blade, purple energy veins along the fuller and a wrapped leather grip, game-ready",
	"home.preset.interiorChair.title": "Lounge chair",
	"home.preset.interiorChair.body": "Seating with realistic wood and fabric materials, for a room render, a client deck or an AR preview.",
	"home.preset.interiorChair.prompt": "A mid-century lounge chair with a solid oak frame and a curved walnut seat and backrest, realistic wood materials, ready for an interior render",
	"home.preset.furniture.title": "Nightstand",
	"home.preset.furniture.body": "Tables and storage in the wood and finish you describe, ready to place in a room.",
	"home.preset.furniture.prompt": "A mid-century oak nightstand with two drawers, round wooden knobs, rounded corners and tapered legs",
	"home.preset.interiorVase.title": "Decor piece",
	"home.preset.interiorVase.body": "Vases, sculptures and planters for a shelf or a render, with the finish you ask for.",
	"home.preset.interiorVase.prompt": "A porcelain vase with two dragon-shaped handles, a blue peony painting and gold trim, glossy ceramic, for a shelf render",
	"home.preset.chibiFigure.title": "Chibi figure",
	"home.preset.chibiFigure.body": "Big head, small body: describe a character and their outfit for a chibi figure to print and paint.",
	"home.preset.chibiFigure.prompt": "A chibi figurine of a girl with a big head and a small body, twin hair buns, a yellow raincoat and red rain boots, holding a tiny umbrella, standing on a small round base",
	"home.preset.petKeychain.title": "Keychain charm",
	"home.preset.petKeychain.body": "Describe a tiny character for a charm on your keys or your bag.",
	"home.preset.petKeychain.prompt": "A small keychain charm of a sleeping shiba inu curled into a ball, about 4 cm wide, with a ring loop on top, one printable piece",
	"home.preset.photoFigurine.title": "Photo to figurine",
	"home.preset.photoFigurine.body": "A photo of you, a friend or a pet becomes a 3D figure you can print as a collectible.",
	"home.preset.photoFigurine.prompt": "Make it a chibi figurine standing on a round base, ready for 3D printing.",
	"home.preset.customKeycap.title": "Custom keycap",
	"home.preset.customKeycap.body": "A tiny sculpture on a keycap for your keyboard.",
	"home.preset.customKeycap.prompt": "A keyboard keycap, standard 1u size, with a small corgi head sculpted on top, smooth surfaces for resin printing",
	"home.preset.productBottle.title": "Bottle & packaging",
	"home.preset.productBottle.body": "Containers and packaging as textured prototypes you can show before any CAD work.",
	"home.preset.productBottle.prompt": "A green glass apothecary bottle with a cork stopper and a blank vintage paper label, realistic glass and paper materials, product-render quality",
	"home.preset.productMug.title": "Mug & tableware",
	"home.preset.productMug.body": "Cups and small ceramics in the shape and glaze you describe, for a shop listing or a mock-up.",
	"home.preset.productMug.prompt": "A ceramic mug shaped like a cartoon woman's face, with wavy blonde hair forming the rim and a curved handle, glossy glaze, product-render quality",
	"home.preset.productCan.title": "Beverage can",
	"home.preset.productCan.body": "A can or a jar with its label on, for a mock-up or an e-commerce page.",
	"home.preset.productCan.prompt": "A 330 ml slim soda can with a bold red chili pepper on the label and a brushed aluminium finish, product-render quality",
	"home.preset.productSpeaker.title": "Consumer electronics",
	"home.preset.productSpeaker.body": "Speakers, headphones and gadgets as clean concept models with realistic plastic and metal.",
	"home.preset.productSpeaker.prompt": "A tall black studio monitor speaker with two woofers and a tweeter, orange trim rings and a matte finish, product-render quality",
	"home.preset.printRobot.title": "Printable figurine",
	"home.preset.printRobot.body": "A character made for your printer: chunky parts, no thin pieces and a flat base. Download it as STL for your slicer.",
	"home.preset.printRobot.prompt": "A stylized retro robot figurine, about 10 cm tall, standing on a flat round base, with chunky limbs and no thin or floating parts, one solid piece for FDM 3D printing",
	"home.preset.printPet.title": "Pet figurine from a photo",
	"home.preset.printPet.body": "Upload one photo of your dog or cat and get a 3D model of it to print as a keepsake.",
	"home.preset.printPet.prompt": "This is my pet. Make it a printable figurine and export it as STL.",
	"home.preset.printCouple.title": "Two-person figurine",
	"home.preset.printCouple.body": "Upload a photo of the two of you for a matching keepsake: a wedding cake topper or an anniversary gift.",
	"home.preset.printCouple.prompt": "It shows two people. Turn them into a printable two-person figurine, like a wedding cake topper.",
	"home.preset.catLamp.title": "Lamp shade",
	"home.preset.catLamp.body": "Home decor you can print: a lamp shade, a planter or a wall hook in any shape you describe.",
	"home.preset.catLamp.prompt": "A cat-head lamp shade for a small E14 LED bulb: a hollow shell open at the bottom, with cut-out eyes and whiskers that let the light through, printable in one piece",
	"library.loading": "Loading library…",
	"sidebar.title": "Meshy",
	"sidebar.saving": "Saving…",
	"sidebar.saved": "Saved to {file}",
	"sidebar.saveFailed": "Save failed: {message}",
	"sidebar.status.active": "Generating",
	"sidebar.status.done": "Ready",
	"sidebar.status.failed": "Failed",
	"sidebar.status.canceled": "Canceled",
	"sidebar.composerAdded": "Prompt added to the message box",
	"sidebar.composerCopied": "Prompt copied to clipboard",
	"action.refine": "Refine",
	"action.retexture": "Retexture",
	"action.remesh": "Remesh",
	"tool.preparing": "Preparing…",
	"tool.running": "Running…",
	"tool.stopped": "Stopped",
	"tool.failed": "Failed",
	"tool.inspect": "Inspect",
	"tool.creditsSpent": "{count} credits",
	"tool.expiresIn": "Expires in {minutes} min",
	"tool.name.meshy": "Meshy",
	"tool.name.meshy_sign_in": "Sign in to Meshy",
	"tool.estimate": "Estimated ~{count} credits",
	"tool.fullAccess": "Full access: ran without asking",
	"tool.fullAccessSpent": "Full access: about {count} credits used in this session",
	"tool.waitingApproval": "Waiting for your approval…",
	"tool.name.meshy_preview_model": "Preview 3D model",
	"library.title": "Recent generations",
	"tabs.explore": "Explore",
	"tabs.examples": "Examples",
	"tabs.showcase": "Showcase",
	"tabs.assets": "My assets",
	"assets.models": "Models",
	"assets.images": "Images",
	"assets.all": "All",
	"assets.untextured": "Untextured",
	"assets.textured": "Textured",
	"assets.animation": "Animation",
	"assets.emptyTitle": "Nothing here yet",
	"assets.emptyModels": "Models you generate with Meshy show up here.",
	"assets.emptyImages": "Images you generate with Meshy show up here.",
	"assets.previous": "Previous",
	"assets.next": "Next",
	"assets.page": "Page {page} of {pages}",
	"assets.count": "{count} items",
	"assets.countOne": "1 item",
	"assets.retention": "Meshy keeps generated files for {days} days",
	"assets.signedOut": "Sign in to Meshy to see the models and images you've generated.",
	"assets.error": "Couldn't load your assets right now. Try again in a moment.",
	"library.use": "Use in a new session",
	"library.preview": "Preview",
	"library.modalTitle": "Preview",
	"sidebar.guide": "Models and images from this session, with a 3D viewer and next steps.",
	"studio.kind": "Asset type",
	"studio.models": "Models",
	"studio.images": "Images",
	"studio.loading": "Loading…",
	"studio.emptyModels": "No models yet",
	"studio.emptyModelsHint": "Ask the agent to make a 3D model, or open a .glb file from the workspace.",
	"studio.emptyImages": "No images yet",
	"studio.emptyImagesHint": "Ask the agent to make or edit an image, and it will show up here.",
	"studio.generatingPct": "Generating · {pct}%",
	"studio.queued": "Waiting to start…",
	"studio.background": "Running in the background. You can keep chatting.",
	"studio.failed": "Generation failed",
	"studio.canceled": "Canceled",
	"studio.noModel": "This model wasn't saved to the workspace and is no longer on Meshy.",
	"studio.imageMissing": "This image wasn't saved to the workspace and is no longer on Meshy.",
	"studio.zoom": "View full size",
	"studio.export": "Export",
	"studio.actions": "Next steps",
	"studio.exportOne": "Export {format}",
	"studio.animated": "Animated",
	"studio.loadFailed": "Couldn't load this session's generations",
	"studio.openTab": "Open in a new tab",
	"studio.openFailed": "Couldn't open the file.",
	"action.useInSession": "Use in session",
	"action.editImage": "Edit image",
	"action.imageTo3d": "Turn into 3D",
	"action.rig": "Rig & animate",
	"action.rigBiped": "Humanoid, with fingers",
	"action.rigQuadruped": "Four-legged animal",
	"action.print": "Prepare for 3D printing",
	"action.printMenu": "3D print",
	"action.printCheck": "Check printability",
	"action.printRepair": "Repair for printing",
	"action.multiColor": "Multi-color print (3MF)",
	"action.splitParts": "Split into parts",
	"action.resize": "Set real-world size",
	"action.slicer": "Open in a slicer",
	"action.uvUnwrap": "UV unwrap",
	"action.animate": "New animation",
	"action.motionText": "Describe a motion",
	"action.motionVideo": "Motion from a video",
	"action.applyMotion": "Apply to a character",
	"motion.note": "A motion clip has no character of its own, so it can't be previewed here. Apply it to a rigged humanoid to see it.",
	"action.convert": "Convert to another format…",
	"tool.view": "View",
	"tool.background": "Running in the background",
	"entry.new": "New",
	"entry.newHint": "Start a Meshy request in this session",
	"entry.imageTo3d": "Image to 3D",
	"entry.imageTo3d.detail": "Pick 1 image, or 2 to 4 views of the same object",
	"entry.textTo3d": "Text to 3D",
	"entry.textTo3d.detail": "Describe the model you want",
	"entry.textToImage": "Generate an image",
	"entry.textToImage.detail": "Describe the image you want",
	"entry.editImage": "Edit an image",
	"entry.editImage.detail": "Pick the image to edit, plus up to 4 references",
	"entry.creativeLab": "Creative Lab",
	"entry.creativeLab.detail": "Turn a photo into a printable figure, keychain and more",
	"entry.uploading": "Saving the images to meshy_input…",
	"entry.uploadFailed": "Couldn't save the image: {message}",
	"entry.uploadingVideo": "Saving the video to meshy_input…",
	"entry.videoFailed": "Couldn't save the video: {message}",
	"entry.tooMany": "Pick at most {count} images",
	"entry.tooManyVideos": "Pick one video",
	"entry.tooBig": "{name} is over {max} MB",
	"entry.noChat": "Open a session first",
	"entry.command": "Generate 3D models and images, or edit images, with Meshy"
};
const zh = {
	nav: "Meshy",
	accountTitle: "Meshy 账号",
	summary: "登录 Meshy，生成 3D 资产，并在 3D 视图中预览模型。",
	tagline: "在 DeepSeek Harness 里用文字或图片生成 3D 模型",
	checking: "检查中…",
	signedIn: "已登录",
	signedOut: "未登录",
	unverified: "需要处理",
	"unverified.hint": "已保存的登录状态无法验证，请刷新或重新登录。",
	site: "站点",
	"site.global": "国际站",
	"site.cn": "中国站",
	account: "账号",
	credits: "积分",
	"credits.get": "获取积分",
	more: "管理账号",
	signIn: "登录 Meshy",
	"signIn.hint": "在浏览器里授权一次，之后 Meshy 的工具和技能都会沿用这次登录。",
	"signIn.scan": "用手机扫码，或打开链接",
	"signIn.scanHint": "登录 {host} 并确认授权，本页会自动完成。",
	"signIn.code": "验证码",
	"signIn.open": "在浏览器中打开",
	"signIn.waiting": "正在等待你授权…",
	copy: "复制验证码",
	copied: "已复制",
	cancel: "取消",
	retry: "重试",
	refresh: "刷新",
	signOut: "退出登录",
	"signOut.title": "退出 Meshy 登录？",
	"signOut.body": "退出后，DeepSeek Harness 里的 Meshy 工具和技能在生成前会要求你重新登录。",
	close: "关闭",
	cli: "Meshy CLI {version}",
	versions: "Meshy 插件 {plugin} · CLI {cli}",
	"update.title": "Meshy 插件 {version} 已发布",
	"update.hint": "当前版本是 {current}。更新方法：在插件页卸载 Meshy，再用「添加插件」重新添加 meshy-dsh。登录状态会保留。",
	"update.hintHere": "当前版本是 {current}。更新方法：在本页卸载 Meshy，再用「添加插件」重新添加 meshy-dsh。登录状态会保留。",
	"update.open": "前往插件页",
	"update.notes": "更新内容",
	"update.hide": "这个版本不再提示",
	"update.action": "更新插件",
	"error.cli": "找不到 Meshy CLI",
	"error.cliHint": "请在「插件」中重新安装 Meshy 插件，然后刷新。",
	"error.expired": "验证码已过期，请重新获取。",
	"error.generic": "出错了：{message}",
	"viewer.title": "3D 模型",
	"preview.openStudio": "在 Meshy Studio 中编辑",
	"preview.edit": "编辑",
	"viewer.loading": "正在加载模型…",
	"viewer.failed": "无法显示这个模型",
	"viewer.tooLarge": "模型有 {size}，超过了 {limit} 的预览上限。先重拓扑减少面数，再来预览。",
	"viewer.preparing": "正在准备模型…",
	"viewer.retry": "重试",
	"viewer.draco": "这个 GLB 使用了 Draco 压缩，预览无法读取。请用 3D 软件打开。",
	"viewer.gone": "模型文件已失效。Meshy 生成的文件保留 3 天。",
	"viewer.network": "模型下载失败。请检查网络后重试。",
	"viewer.corrupt": "这个模型文件无法读取。",
	"viewer.unsupported": "预览只能打开 GLB、FBX、OBJ、STL 和 3MF 模型。",
	"viewer.threeMfCorrupt": "这个 3MF 文件无法读取，或者里面没有可显示的模型。",
	"viewer.threeMfTooLarge": "这个 3MF 太大，无法预览。请在切片软件中打开。",
	"viewer.withheld.free": "你当前是免费套餐，不能在这里预览和下载模型",
	"viewer.withheld.free.hint": "可以到 Meshy 网站免费预览这个模型，升级后也能在这里预览和下载。",
	"viewer.withheld.starter": "Starter 套餐下载模型会占用每月的下载次数，所以这里不会下载模型",
	"viewer.withheld.starter.hint": "可以到 Meshy 网站免费预览这个模型，也可以在网站上下载（会占用次数）。升级到 Pro 后，下载不再占用次数。",
	"viewer.withheld.other": "当前套餐不能在这里预览和下载这个模型",
	"viewer.withheld.other.hint": "可以到 Meshy 网站免费预览这个模型，升级后也能在这里预览和下载。",
	"viewer.withheld.unknown": "这个模型需要在 Meshy 网站上预览和下载",
	"viewer.upgrade": "升级套餐",
	"viewer.upgradePro": "升级到 Pro",
	"viewer.previewOnline": "到 Meshy 网站预览",
	"viewer.downloadAuth": "需要重新登录才能下载这个模型",
	"viewer.downloadAuth.hint": "当前登录没有下载模型的权限。请在 Meshy 设置里退出登录并重新登录，再回到这个模型。",
	"viewer.downloadAuth.action": "打开 Meshy 设置",
	"viewer.tools": "查看器工具",
	"viewer.display": "显示设置",
	"viewer.grid": "网格",
	"viewer.stats": "统计信息",
	"viewer.autoRotate": "自动旋转",
	"viewer.zUp": "Z 轴朝上",
	"viewer.mode": "渲染模式",
	"viewer.mode.solid": "实体",
	"viewer.mode.unlit": "无光影",
	"viewer.mode.lit": "真实光照",
	"viewer.wireframe": "线框",
	"viewer.skeleton": "骨架",
	"viewer.lighting": "光照",
	"viewer.lightIntensity": "强度",
	"viewer.lightAngle": "旋转",
	"viewer.lightReset": "重置光照",
	"viewer.channels": "贴图通道",
	"viewer.channel.baseColor": "基础色",
	"viewer.channel.roughness": "粗糙度",
	"viewer.channel.metallic": "金属度",
	"viewer.channel.normal": "法线",
	"viewer.channel.emissive": "自发光",
	"viewer.channel.ao": "环境光遮蔽",
	"viewer.faces": "面数",
	"viewer.vertices": "顶点数",
	"viewer.size": "文件大小",
	"viewer.animation": "动画",
	"viewer.play": "播放",
	"viewer.pause": "暂停",
	"viewer.clip": "动画片段",
	"viewer.clip.walking": "走路",
	"viewer.clip.running": "跑步",
	"viewer.clip.animation": "动画",
	"viewer.timeline": "播放进度",
	"viewer.speed": "播放速度",
	"viewer.reset": "重置视角",
	"page.docs": "文档",
	"page.settings": "账号与插件设置",
	"page.star": "在 GitHub 上点个 Star",
	"menu.about": "关于我们",
	"menu.profile": "我的资料",
	"menu.plugin": "插件信息",
	"page.site": "Meshy 官网",
	"menu.welcome": "欢迎与公告",
	"welcome.title": "欢迎使用 Meshy",
	"welcome.close": "关闭欢迎公告",
	"welcome.lead": "在会话里用一句话或一张图片就能生成 3D 模型，之后还能贴图、绑定骨骼、做动画。",
	"welcome.try": "试试这几件事",
	"welcome.try.create": "文字 / 图片生成 3D",
	"welcome.try.create.body": "一句话或一张图片，生成 3D 模型",
	"welcome.try.create.prompt": "用 Meshy 帮我生成一个 3D 模型",
	"welcome.try.games": "游戏",
	"welcome.try.games.body": "低模、绑好骨骼、带动画，可直接用于游戏",
	"welcome.try.print": "3D 打印",
	"welcome.try.print.body": "导出 STL，也能做多色打印（3MF）",
	"welcome.showcase": "查看作品案例",
	"welcome.tools": "Meshy 的其他工具",
	"welcome.tools.blender": "Blender 插件",
	"welcome.tools.blender.detail": "把 Meshy 的模型导入 Blender",
	"welcome.tools.unity": "Unity 插件",
	"welcome.tools.unity.detail": "把网格、PBR 贴图和动画导入 Unity",
	"welcome.tools.unreal": "Unreal 插件",
	"welcome.tools.unreal.detail": "把 Meshy 的模型导入 Unreal Engine",
	"welcome.tools.seeAll": "查看全部",
	"welcome.later": "知道了",
	"welcome.start": "开始创作",
	"home.failed": "新会话创建失败：{message}",
	"home.presets": "看看你能做出什么",
	"home.presets.filter": "筛选示例",
	"home.presets.tryThis": "试试这个",
	"home.heading": "你想把什么变成 3D？",
	"home.suggest.whatCanIMake": "我能做些什么？",
	"home.suggest.lowPoly": "低多边形",
	"home.suggest.rigAnimate": "骨骼绑定与动画",
	"home.suggest.photoTo3d": "把照片变成 3D",
	"home.suggest.textTo3d": "文字生成 3D",
	"home.suggest.textTo3d.prompt": "一间温馨的小木屋，红色屋顶，带一个石砌烟囱",
	"home.how": "使用流程",
	"home.how.1.title": "告诉 Agent 你想要什么",
	"home.how.1.body": "在会话里写一句话或附上一张图片：产品、宠物、涂鸦都可以。",
	"home.how.2.title": "Agent 用 Meshy 生成",
	"home.how.2.body": "花积分前，它会先告诉你要花多少，等你确认（完全权限的会话不会询问，只在卡片上每累计约 100 积分提示一次）；做好的模型可以在右侧的 Meshy Studio 里 3D 预览。",
	"home.how.3.title": "随处可用",
	"home.how.3.body": "下载后可用于游戏、Blender、AR 或 3D 打印机。",
	"home.banner.eyebrow": "认识一下 Meshy 3D",
	"home.banner.title": "一张图或一句话，生成一个 3D 模型",
	"home.banner.body": "Meshy AI 先进的生成模型，能把一张图片或一段描述变成你想要的 3D 模型。不用下载，也不用 3D 软件。",
	"home.banner.start": "开始创作",
	"home.banner.examples": "查看示例",
	"home.tips": "值得了解",
	"home.tips.skills.title": "无需 3D 基础",
	"home.tips.skills.body": "你来描述，Meshy 来建模。",
	"home.tips.formats.title": "兼容常用工具",
	"home.tips.formats.body": "可下载 GLB、FBX、OBJ、STL 或 USDZ，用于 Blender、Unity、Unreal、AR 和 3D 打印机。",
	"home.tips.credits.title": "新用户赠送 {credits} 积分",
	"home.tips.credits.body": "小贴士：新注册的 Meshy 账号会获赠 {credits} 积分，最多可生成 {models} 个模型。",
	"home.work.withTurntable": "{title}，有转台视频",
	"home.work.withModel": "{title}，可以转动的 3D 模型",
	"home.work.model.queued": "等待下载",
	"home.work.modelLoading": "正在下载 {percent}%",
	"home.work.model.ready": "已下载",
	"home.work.model.failed": "下载失败",
	"home.work.list.sep": "、",
	"home.work.list.last": "、",
	"home.work.group.models": "Meshy 模型",
	"home.work.group.videos": "模型渲染",
	"home.work.loadingFilm": "正在加载高清视频…",
	"home.work.tag.meshy7": "Meshy 7 生成",
	"home.work.tag.nativeTexture": "Meshy 原生贴图",
	"home.work.tag.blender": "Blender 渲染",
	"home.work.tag.unreal": "Unreal Engine 5.6",
	"home.work.tag.bake4k": "4K 投影烘焙",
	"home.work.tag.threejs": "three.js 实时投影贴图",
	"home.work.mouseRanger.title": "Whiskerwind · 鼠族游侠",
	"home.work.mouseRanger.body": "奇幻风格的鼠族游侠，Meshy 7 生成。",
	"home.work.iceQueen.title": "冰雪女王",
	"home.work.iceQueen.body": "高精度角色，材质、毛发和灯光都在 Blender 里完成。",
	"home.work.ladyM.title": "Lady M · 沙暴游侠",
	"home.work.ladyM.body": "沙暴游侠角色，在 Blender 里完成材质和布料。",
	"home.work.girlKnight.title": "银甲骑士",
	"home.work.girlKnight.body": "头部和盔甲分开生成再拼合，用的是 Meshy 原生贴图；转台视频另加了 4K 投影烘焙。",
	"home.work.goblinKid.title": "小地精",
	"home.work.goblinKid.body": "角色的材质、做旧和灯光都在 Blender 里完成。",
	"home.work.poetMerman.title": "诗人与人鱼王子",
	"home.work.poetMerman.body": "两个对望的角色，用 4K 投影烘焙贴图。",
	"home.work.oldWoman.title": "老奶奶的喜怒哀乐",
	"home.work.oldWoman.body": "同一位老奶奶的{models}四种表情，每种一个 Meshy 7 模型。",
	"home.work.oldWoman.models": "表情",
	"home.work.oldWoman.model.xi": "喜",
	"home.work.oldWoman.model.nu": "怒",
	"home.work.oldWoman.model.ai": "哀",
	"home.work.oldWoman.model.le": "乐",
	"home.work.gildedOwl.title": "鎏金猫头鹰",
	"home.work.gildedOwl.body": "Meshy 7 生成的鎏金机械猫头鹰摆件。",
	"home.work.jadeDisc.title": "龙纹玉璧",
	"home.work.jadeDisc.body": "带龙纹雕刻的圆形玉璧，Meshy 7 生成。",
	"home.work.detectiveRoom.title": "侦探角落",
	"home.work.detectiveRoom.body": "侦探房间的室内场景，在 Unreal Engine 5.6 里搭建和渲染。",
	"home.work.zenCorner.title": "禅意工作台",
	"home.work.zenCorner.body": "工作台、扶手椅、胸像、水壶、罐子和花瓶六件道具，在网页里用 three.js 实时投影贴图呈现。",
	"home.cat.all": "全部",
	"home.cat.gameDev": "游戏开发",
	"home.cat.interior": "室内设计",
	"home.cat.figurines": "手办与周边",
	"home.cat.productDesign": "产品设计",
	"home.cat.printing": "3D 打印",
	"home.preset.gameLowPoly.title": "适合实时渲染的低模",
	"home.preset.gameLowPoly.body": "造型简洁、平涂配色的低多边形风格模型，适合手游、网页游戏和 VR。",
	"home.preset.gameLowPoly.prompt": "一棵低多边形风格的冷杉，枝叶呈块面状，绿色平涂，用于手机游戏",
	"home.preset.gameCharacter.title": "角色骨骼绑定与动画",
	"home.preset.gameCharacter.body": "生成一个人形角色，Agent 会给它绑定骨骼，再加上你要的动画。",
	"home.preset.gameCharacter.prompt": "一个风格化的机器人冒险家角色，T-pose 站姿，穿橙色羽绒服和蓝色工装裤，要能直接用在游戏里。生成后给它绑定骨骼，再加一个走路动画。",
	"home.preset.gameProps.title": "整套游戏资产",
	"home.preset.gameProps.body": "用同一种风格逐个描述道具，就能做出一整套：水井、推车、木桶、集市摊位。",
	"home.preset.gameProps.prompt": "一口低多边形风格的中世纪村庄水井，带木质顶棚和吊桶，手绘风格，是一整套村庄道具中的一件",
	"home.preset.gameArmor.title": "PBR 贴图",
	"home.preset.gameArmor.body": "可直接用于游戏的盔甲，带 PBR 贴图（基础色、金属度、粗糙度、法线），能导入 Unity、Unreal 或 Blender。",
	"home.preset.gameArmor.prompt": "暗黑骑士胸甲，带发光的红色符文，金属边缘有磨损和划痕，可用于游戏",
	"home.preset.gameWeapon.title": "风格化武器",
	"home.preset.gameWeapon.body": "剑、斧、法杖，配上 PBR 材质，可以拿在角色手里，也可以做背包图标。",
	"home.preset.gameWeapon.prompt": "一把奇幻巨剑，暗色钢制剑身，血槽里有紫色能量纹路，握柄缠着皮革，可用于游戏",
	"home.preset.interiorChair.title": "休闲椅",
	"home.preset.interiorChair.body": "带真实木纹和布料材质的座椅，可用于室内效果图、客户提案或 AR 预览。",
	"home.preset.interiorChair.prompt": "一把中古风休闲椅，橡木实木框架，胡桃木弧形座面和靠背，木质材质要逼真，能直接用在室内效果图里",
	"home.preset.furniture.title": "床头柜",
	"home.preset.furniture.body": "桌子和收纳家具，木材和表面处理都按你的描述来，可以直接摆进房间场景。",
	"home.preset.furniture.prompt": "一款中古风橡木床头柜，带两个抽屉、圆形木质拉手、圆角和锥形腿",
	"home.preset.interiorVase.title": "装饰摆件",
	"home.preset.interiorVase.body": "花瓶、雕塑、花盆，放在架子上或效果图里，表面效果按你的要求来。",
	"home.preset.interiorVase.prompt": "一只瓷花瓶，两侧是龙形把手，瓶身绘有蓝色牡丹，饰有金边，釉面光亮，用于陈列效果图",
	"home.preset.chibiFigure.title": "Q 版人物手办",
	"home.preset.chibiFigure.body": "大头小身：描述角色和服装，就能做出可以打印、上色的 Q 版手办。",
	"home.preset.chibiFigure.prompt": "一个 Q 版女孩手办，大头小身，扎着双丸子头，穿黄色雨衣和红色雨靴，手拿一把小伞，站在小圆底座上",
	"home.preset.petKeychain.title": "钥匙扣挂件",
	"home.preset.petKeychain.body": "描述一个小角色，做成挂在钥匙或包上的小挂件。",
	"home.preset.petKeychain.prompt": "一个钥匙扣小挂件：一只蜷成一团熟睡的柴犬，约 4 厘米宽，顶部带挂环，可一次打印成型",
	"home.preset.photoFigurine.title": "照片变手办",
	"home.preset.photoFigurine.body": "把你、朋友或宠物的照片变成 3D 手办，打印出来收藏。",
	"home.preset.photoFigurine.prompt": "做成一个 Q 版手办，站在圆形底座上，适合 3D 打印。",
	"home.preset.customKeycap.title": "定制键帽",
	"home.preset.customKeycap.body": "做一颗顶上带小雕塑的键盘键帽。",
	"home.preset.customKeycap.prompt": "一颗标准 1u 尺寸的键盘键帽，顶部雕着一个小柯基头，表面光滑，适合树脂打印",
	"home.preset.productBottle.title": "瓶子与包装",
	"home.preset.productBottle.body": "把瓶罐和包装做成带贴图的原型，在动手画 CAD 之前就能拿来展示。",
	"home.preset.productBottle.prompt": "一个绿色玻璃药剂瓶，软木塞瓶口，贴着一张空白的复古纸标签，玻璃和纸的材质真实，达到产品渲染图品质",
	"home.preset.productMug.title": "杯子与餐具",
	"home.preset.productMug.body": "杯子和小件陶瓷，造型和釉色按你的描述来，可用于商品页或样机图。",
	"home.preset.productMug.prompt": "一个卡通女性脸庞造型的陶瓷马克杯，金色卷发构成杯口，带弧形把手，釉面光亮，达到产品渲染图品质",
	"home.preset.productCan.title": "饮料罐",
	"home.preset.productCan.body": "带标签的易拉罐或瓶罐，可用于样机图或电商页面。",
	"home.preset.productCan.prompt": "一个 330 毫升细长汽水罐，标签上是醒目的红辣椒图案，拉丝铝表面，达到产品渲染图品质",
	"home.preset.productSpeaker.title": "消费电子",
	"home.preset.productSpeaker.body": "音箱、耳机和各种小电器，做成干净的概念模型，塑料和金属材质真实。",
	"home.preset.productSpeaker.prompt": "一台较高的黑色监听音箱，两个低音单元加一个高音单元，橙色装饰圈，哑光表面，达到产品渲染图品质",
	"home.preset.printRobot.title": "可打印手办",
	"home.preset.printRobot.body": "专为打印设计的角色：部件厚实、没有细小零件、底座平整，可下载 STL 直接导入切片软件。",
	"home.preset.printRobot.prompt": "一个复古风格的机器人手办，约 10 厘米高，站在平整的圆形底座上，四肢粗壮，没有细小或悬空的部件，整体一块，适合 FDM 3D 打印",
	"home.preset.printPet.title": "照片变宠物手办",
	"home.preset.printPet.body": "上传一张猫狗照片，就能得到它的 3D 模型，打印出来留作纪念。",
	"home.preset.printPet.prompt": "这是我的宠物，做成一个可以打印的宠物手办，导出 STL。",
	"home.preset.printCouple.title": "双人手办",
	"home.preset.printCouple.body": "上传一张两人合照，做成一份纪念手办：婚礼蛋糕摆件、纪念日礼物都合适。",
	"home.preset.printCouple.prompt": "照片里是两个人，把他们做成一个可以打印的双人手办，就像婚礼蛋糕上的摆件那样。",
	"home.preset.catLamp.title": "灯罩",
	"home.preset.catLamp.body": "可以打印的家居小物：灯罩、花盆、挂钩，想要什么形状都可以描述出来。",
	"home.preset.catLamp.prompt": "一个猫头造型的灯罩，适配 E14 小号 LED 灯泡：中空外壳、底部开口，眼睛和胡须镂空透光，可一次打印成型",
	"library.loading": "正在加载资产…",
	"sidebar.title": "Meshy",
	"sidebar.saving": "保存中…",
	"sidebar.saved": "已保存到 {file}",
	"sidebar.saveFailed": "保存失败：{message}",
	"sidebar.status.active": "生成中",
	"sidebar.status.done": "已完成",
	"sidebar.status.failed": "失败",
	"sidebar.status.canceled": "已取消",
	"sidebar.composerAdded": "已填入输入框",
	"sidebar.composerCopied": "提示词已复制",
	"action.refine": "添加贴图",
	"action.retexture": "重新贴图",
	"action.remesh": "重拓扑",
	"tool.preparing": "准备中…",
	"tool.running": "执行中…",
	"tool.stopped": "已中断",
	"tool.failed": "失败",
	"tool.inspect": "查看详情",
	"tool.creditsSpent": "消耗 {count} 积分",
	"tool.expiresIn": "{minutes} 分钟内有效",
	"tool.name.meshy": "Meshy",
	"tool.name.meshy_sign_in": "登录 Meshy",
	"tool.estimate": "预计约 {count} 积分",
	"tool.fullAccess": "完全权限，未询问",
	"tool.fullAccessSpent": "完全权限：本会话已用约 {count} 积分",
	"tool.waitingApproval": "等待你确认…",
	"tool.name.meshy_preview_model": "预览 3D 模型",
	"library.title": "最近生成",
	"tabs.explore": "探索发现",
	"tabs.examples": "创作示例",
	"tabs.showcase": "作品案例",
	"tabs.assets": "我的资产",
	"assets.models": "模型",
	"assets.images": "图片",
	"assets.all": "全部",
	"assets.untextured": "白模",
	"assets.textured": "贴图模型",
	"assets.animation": "动画",
	"assets.emptyTitle": "这里还没有内容",
	"assets.emptyModels": "你用 Meshy 生成的模型会显示在这里。",
	"assets.emptyImages": "你用 Meshy 生成的图片会显示在这里。",
	"assets.previous": "上一页",
	"assets.next": "下一页",
	"assets.page": "第 {page} 页，共 {pages} 页",
	"assets.count": "{count} 项",
	"assets.countOne": "1 项",
	"assets.retention": "Meshy 生成的文件保留 {days} 天",
	"assets.signedOut": "登录 Meshy 后，这里会显示你生成的模型和图片。",
	"assets.error": "暂时无法加载你的资产，请稍后再试。",
	"library.use": "在新会话中使用",
	"library.preview": "预览",
	"library.modalTitle": "预览",
	"sidebar.guide": "本会话生成的模型和图片，带 3D 查看器和后续操作。",
	"studio.kind": "资产类型",
	"studio.models": "模型",
	"studio.images": "图片",
	"studio.loading": "正在加载…",
	"studio.emptyModels": "还没有模型",
	"studio.emptyModelsHint": "让 Agent 生成一个 3D 模型，或打开工作区里的 .glb 文件。",
	"studio.emptyImages": "还没有图片",
	"studio.emptyImagesHint": "让 Agent 生成或修改图片，结果会显示在这里。",
	"studio.generatingPct": "生成中 · {pct}%",
	"studio.queued": "排队中…",
	"studio.background": "在后台运行，你可以继续对话。",
	"studio.failed": "生成失败",
	"studio.canceled": "已取消",
	"studio.noModel": "这个模型没有保存到工作区，Meshy 上也已过期。",
	"studio.imageMissing": "这张图片没有保存到工作区，Meshy 上也已过期。",
	"studio.zoom": "查看原图",
	"studio.export": "导出",
	"studio.actions": "后续操作",
	"studio.exportOne": "导出 {format}",
	"studio.animated": "带动画",
	"studio.loadFailed": "无法加载本会话的生成记录",
	"studio.openTab": "在新标签页打开",
	"studio.openFailed": "无法打开这个文件。",
	"action.useInSession": "在会话中使用",
	"action.editImage": "编辑图片",
	"action.imageTo3d": "转为 3D",
	"action.rig": "骨骼绑定与动画",
	"action.rigBiped": "人形角色（带手指）",
	"action.rigQuadruped": "四足动物",
	"action.print": "准备 3D 打印",
	"action.printMenu": "3D 打印",
	"action.printCheck": "检查可打印性",
	"action.printRepair": "修复打印问题",
	"action.multiColor": "多色打印（3MF）",
	"action.splitParts": "拆分部件",
	"action.resize": "设置实际尺寸",
	"action.slicer": "在切片软件中打开",
	"action.uvUnwrap": "UV 展开",
	"action.animate": "换个动画",
	"action.motionText": "描述一个动作",
	"action.motionVideo": "照着视频做动作",
	"action.applyMotion": "套到角色上",
	"motion.note": "动作片段不带角色，这里没法预览。套到一个绑好骨骼的人形角色上就能看到。",
	"action.convert": "转换为其他格式…",
	"tool.view": "查看",
	"tool.background": "在后台运行",
	"entry.new": "新建",
	"entry.newHint": "在会话里提一个 Meshy 需求",
	"entry.imageTo3d": "图片生成 3D",
	"entry.imageTo3d.detail": "选 1 张图片，或同一物体的 2 到 4 个角度",
	"entry.textTo3d": "文字生成 3D",
	"entry.textTo3d.detail": "描述你想要的模型",
	"entry.textToImage": "生成图片",
	"entry.textToImage.detail": "描述你想要的图片",
	"entry.editImage": "编辑图片",
	"entry.editImage.detail": "选要修改的图片，最多再加 4 张参考图",
	"entry.creativeLab": "创意工坊",
	"entry.creativeLab.detail": "把一张照片做成可打印的手办、钥匙扣等",
	"entry.uploading": "正在把图片保存到 meshy_input…",
	"entry.uploadFailed": "图片保存失败：{message}",
	"entry.uploadingVideo": "正在把视频保存到 meshy_input…",
	"entry.videoFailed": "视频保存失败：{message}",
	"entry.tooMany": "最多选 {count} 张图片",
	"entry.tooManyVideos": "只能选一个视频",
	"entry.tooBig": "{name} 超过 {max} MB",
	"entry.noChat": "请先打开一个会话",
	"entry.command": "用 Meshy 生成图片、3D 模型或修改图片"
};
function detectLocale(t) {
	if (t) try {
		if (t("site.cn") === "中国站") return "zh";
		if (t("site.cn") === "China") return "en";
	} catch {}
	return /^zh/i.test(globalThis.navigator?.language ?? "") ? "zh" : "en";
}

// src/client/stage.tsx
/** The host's order for a task's first GLB (see `GLB_PREFERENCE` in lib/tasks.js). */
const GLB_PREFERENCE = [
	"model",
	"animation",
	"walking",
	"running",
	"rigged"
];
/** Variants whose GLB carries a clip, with the label its clip gets (undefined: the clip's own name). */
const CLIP_VARIANTS = {
	animation: void 0,
	walking: "Walking",
	running: "Running"
};
const SPEEDS = [
	.5,
	1,
	1.5,
	2
];
/** View choices that carry over from one model to the next while the app is open. */
const remembered = { stats: true };
/** The workspace file a model source reads, when it is one. */
function sourceFile(source) {
	if (source.kind === "address") return sessionFileOf(source.address);
	if (source.kind === "file") return {
		sessionId: source.sessionId,
		path: displayPath(source.file)
	};
}
const UP_STORE = "meshy-dsh.zUp";
const UP_KEPT = 200;
function upKeyOf(source) {
	const file = sourceFile(source);
	if (file) return `file:${file.sessionId}:${file.path}`;
	return source.kind === "task" ? `task:${source.resource}:${source.taskId}:${source.variant ?? ""}` : "";
}
function readUps() {
	try {
		const all = JSON.parse(localStorage.getItem(UP_STORE) ?? "{}");
		return all && typeof all === "object" ? all : {};
	} catch {
		return {};
	}
}
function rememberedZUp(key) {
	const value = key ? readUps()[key] : void 0;
	return typeof value === "boolean" ? value : void 0;
}
function rememberZUp(key, zUp, conventional) {
	if (!key) return;
	const all = readUps();
	delete all[key];
	if (zUp !== conventional) all[key] = zUp;
	const keys = Object.keys(all);
	for (const old of keys.slice(0, Math.max(0, keys.length - UP_KEPT))) delete all[old];
	try {
		localStorage.setItem(UP_STORE, JSON.stringify(all));
	} catch {}
}
function compact(count) {
	if (count >= 1e6) return `${(count / 1e6).toFixed(1)}M`;
	if (count >= 1e4) return `${(count / 1e3).toFixed(1)}k`;
	return count.toLocaleString();
}
function clock$1(seconds) {
	const s = Math.max(0, seconds);
	return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
}
/** The clips of a task's other animated GLBs, to load next to the one shown. */
function extraClips(source, task, variants) {
	if (!task) return [];
	const shown = source.kind === "task" && source.taskId === task.taskId ? source.variant ?? GLB_PREFERENCE.find((v) => variants.includes(v)) : void 0;
	return variants.filter((v) => v in CLIP_VARIANTS && v !== shown).map((variant) => ({
		source: {
			kind: "task",
			resource: task.resource,
			taskId: task.taskId,
			variant
		},
		label: CLIP_VARIANTS[variant]
	}));
}
/** Width of an element, following resizes. */
function useWidth(ref) {
	const [width, setWidth] = (0, react.useState)(0);
	(0, react.useEffect)(() => {
		const el = ref.current;
		if (!el || typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
		observer.observe(el);
		return () => observer.disconnect();
	}, [ref]);
	return width;
}
const glyph = (children) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
	width: "16",
	height: "16",
	viewBox: "0 0 16 16",
	fill: "none",
	stroke: "currentColor",
	strokeWidth: "1.3",
	strokeLinecap: "round",
	strokeLinejoin: "round",
	"aria-hidden": "true",
	children
});
const GLYPHS = {
	solid: glyph(/* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", {
		cx: "8",
		cy: "8",
		r: "5.6",
		fill: "currentColor",
		stroke: "none"
	})),
	unlit: glyph(/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", {
		cx: "8",
		cy: "8",
		r: "5.6"
	}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
		d: "M8 2.4a5.6 5.6 0 0 0 0 11.2z",
		fill: "currentColor",
		stroke: "none"
	})] })),
	lit: glyph(/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", {
		cx: "8",
		cy: "8",
		r: "5.6"
	}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", {
		cx: "6.1",
		cy: "6.1",
		r: "1.5",
		fill: "currentColor",
		stroke: "none"
	})] })),
	wireframe: glyph(/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
		/* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", {
			cx: "8",
			cy: "8",
			r: "5.6"
		}),
		/* @__PURE__ */ (0, react_jsx_runtime.jsx)("ellipse", {
			cx: "8",
			cy: "8",
			rx: "5.6",
			ry: "2.2"
		}),
		/* @__PURE__ */ (0, react_jsx_runtime.jsx)("ellipse", {
			cx: "8",
			cy: "8",
			rx: "2.2",
			ry: "5.6"
		})
	] })),
	skeleton: glyph(/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
		/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M5.6 10.4l4.8-4.8" }),
		/* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", {
			cx: "4.3",
			cy: "10.2",
			r: "1.3"
		}),
		/* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", {
			cx: "5.8",
			cy: "11.7",
			r: "1.3"
		}),
		/* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", {
			cx: "10.2",
			cy: "4.3",
			r: "1.3"
		}),
		/* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", {
			cx: "11.7",
			cy: "5.8",
			r: "1.3"
		})
	] }))
};
/** A pointer-and-keyboard slider (dsh has none); the track follows the theme's label colour. */
function Slider({ value, min, max, step, label, valueText, onChange, className = "" }) {
	const ref = (0, react.useRef)(null);
	const span = max - min || 1;
	const pct = Math.max(0, Math.min(100, (value - min) / span * 100));
	const snap = (v) => Math.max(min, Math.min(max, Math.round((v - min) / step) * step + min));
	const fromPointer = (clientX) => {
		const rect = ref.current?.getBoundingClientRect();
		if (!rect || rect.width === 0) return;
		onChange(snap(min + (clientX - rect.left) / rect.width * span));
	};
	const onKeyDown = (event) => {
		const big = Math.max(step, span / 10);
		const next = event.key === "ArrowLeft" || event.key === "ArrowDown" ? value - step : event.key === "ArrowRight" || event.key === "ArrowUp" ? value + step : event.key === "PageDown" ? value - big : event.key === "PageUp" ? value + big : event.key === "Home" ? min : event.key === "End" ? max : null;
		if (next === null) return;
		event.preventDefault();
		event.stopPropagation();
		onChange(snap(next));
	};
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		ref,
		role: "slider",
		tabIndex: 0,
		"aria-label": label,
		"aria-valuemin": min,
		"aria-valuemax": max,
		"aria-valuenow": Number(value.toFixed(3)),
		"aria-valuetext": valueText,
		className: `meshy-slider ${className}`,
		style: { "--meshy-pct": `${pct}%` },
		onPointerDown: (event) => {
			if (event.button !== 0) return;
			event.currentTarget.setPointerCapture(event.pointerId);
			fromPointer(event.clientX);
		},
		onPointerMove: (event) => {
			if (event.currentTarget.hasPointerCapture(event.pointerId)) fromPointer(event.clientX);
		},
		onKeyDown,
		children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
			className: "meshy-slider-track",
			children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "meshy-slider-fill" })
		}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "meshy-slider-thumb" })]
	});
}
/** An icon tool button with a tooltip. */
function Tool({ label, icon, pressed, onClick, expanded }) {
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
		label,
		side: "bottom",
		portal: true,
		children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
			variant: "ghost",
			size: "sm",
			className: "meshy-tool",
			"aria-label": label,
			"aria-pressed": pressed,
			"aria-expanded": expanded,
			icon,
			onClick
		})
	});
}
/** A tool that opens a small settings panel on dsh's Menu surface. */
function ToolPanel({ label, icon, align = "start", children }) {
	const [open, setOpen] = (0, react.useState)(false);
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Menu, {
		open,
		portal: true,
		align,
		items: [],
		onClose: () => setOpen(false),
		anchor: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Tool, {
			label,
			icon,
			expanded: open,
			onClick: () => setOpen((v) => !v)
		}),
		children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
			className: "meshy-root meshy-pop",
			role: "group",
			"aria-label": label,
			children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "meshy-pop-head",
				children: label
			}), children]
		})
	});
}
/** A labelled text button that opens a pick list. */
function PickMenu({ label, value, items, selectedId, onSelect, align = "start" }) {
	const [open, setOpen] = (0, react.useState)(false);
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Menu, {
		open,
		portal: true,
		compact: true,
		align,
		side: "top",
		items,
		selectedId,
		onClose: () => setOpen(false),
		onSelect: (id) => {
			setOpen(false);
			onSelect(id);
		},
		anchor: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
			label,
			side: "top",
			portal: true,
			children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
				type: "button",
				className: "meshy-pick",
				"aria-label": label,
				"aria-haspopup": "menu",
				"aria-expanded": open,
				onClick: () => setOpen((v) => !v),
				children: [value, /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconChevronDownOutlineRegular, { size: 12 })]
			})
		})
	});
}
function ChannelThumb({ thumb }) {
	return thumb ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("img", {
		src: thumb,
		alt: "",
		draggable: false
	}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "meshy-chan-blank" });
}
function Toolbar({ viewer, view, change, stats, setStats, width, t }) {
	const channels = viewer.channels;
	const unlit = view.mode === "unlit";
	const rowFits = width >= 240 + channels.length * 30;
	const current = channels.find((c) => c.id === view.channel) ?? channels[0];
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		className: "meshy-vtools",
		role: "toolbar",
		"aria-label": t("viewer.tools"),
		children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(ToolPanel, {
				label: t("viewer.display"),
				icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconSlidersTwoOutlineRegular, { size: 16 }),
				children: [[
					[
						"grid",
						t("viewer.grid"),
						view.grid,
						(on) => change({ grid: on })
					],
					[
						"stats",
						t("viewer.stats"),
						stats,
						setStats
					],
					[
						"autoRotate",
						t("viewer.autoRotate"),
						view.autoRotate,
						(on) => change({ autoRotate: on })
					],
					[
						"zUp",
						t("viewer.zUp"),
						view.zUp,
						(on) => change({ zUp: on })
					]
				].map(([id, label, checked, set]) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "meshy-pop-row",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: label }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Switch, {
						checked,
						label,
						onChange: set
					})]
				}, id)), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: "meshy-pop-foot",
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
						variant: "ghost",
						size: "sm",
						onClick: () => viewer.reset(),
						children: t("viewer.reset")
					})
				})]
			}),
			(viewer.hasTexture || viewer.hasColor) && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-vtools-div",
				"aria-hidden": "true"
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-vtools-group",
				role: "group",
				"aria-label": t("viewer.mode"),
				children: (viewer.hasTexture ? [
					"solid",
					"unlit",
					"lit"
				] : ["solid", "lit"]).map((mode) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Tool, {
					label: t(`viewer.mode.${mode}`),
					icon: GLYPHS[mode],
					pressed: view.mode === mode,
					onClick: () => change(mode === "unlit" ? {
						mode,
						channel: "baseColor"
					} : { mode })
				}, mode))
			})] }),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-vtools-div",
				"aria-hidden": "true"
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Tool, {
				label: t("viewer.wireframe"),
				icon: GLYPHS.wireframe,
				pressed: view.wireframe,
				onClick: () => change({ wireframe: !view.wireframe })
			}),
			viewer.hasSkeleton && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Tool, {
				label: t("viewer.skeleton"),
				icon: GLYPHS.skeleton,
				pressed: view.skeleton,
				onClick: () => change({ skeleton: !view.skeleton })
			}),
			view.mode !== "unlit" && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(ToolPanel, {
				label: t("viewer.lighting"),
				icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconLightOutlineRegular, { size: 16 }),
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "meshy-pop-slider",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("viewer.lightIntensity") }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
								className: "meshy-pop-value",
								children: [Math.round(view.light * 100), "%"]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Slider, {
								value: view.light,
								min: 0,
								max: 2,
								step: .05,
								label: t("viewer.lightIntensity"),
								valueText: `${Math.round(view.light * 100)}%`,
								onChange: (light) => change({ light })
							})
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "meshy-pop-slider",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("viewer.lightAngle") }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
								className: "meshy-pop-value",
								children: [Math.round(view.lightAngle), "°"]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Slider, {
								value: view.lightAngle,
								min: 0,
								max: 360,
								step: 1,
								label: t("viewer.lightAngle"),
								valueText: `${Math.round(view.lightAngle)}°`,
								onChange: (lightAngle) => change({ lightAngle })
							})
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "meshy-pop-foot",
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
							variant: "ghost",
							size: "sm",
							onClick: () => change({
								light: 1,
								lightAngle: 159
							}),
							children: t("viewer.lightReset")
						})
					})
				]
			}),
			channels.length > 0 && current && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-vtools-group meshy-vtools-end",
				role: "group",
				"aria-label": t("viewer.channels"),
				children: rowFits ? channels.map((c) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
					label: t(`viewer.channel.${c.id}`),
					side: "bottom",
					portal: true,
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						className: "meshy-chan",
						"aria-label": t(`viewer.channel.${c.id}`),
						"aria-pressed": unlit && view.channel === c.id,
						onClick: () => change({
							mode: "unlit",
							channel: c.id
						}),
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ChannelThumb, { thumb: c.thumb })
					})
				}, c.id)) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ChannelPicker, {
					channels,
					value: unlit ? view.channel : void 0,
					current,
					onSelect: (channel) => change({
						mode: "unlit",
						channel
					}),
					t
				})
			})
		]
	});
}
function ChannelPicker({ channels, value, current, onSelect, t }) {
	const [open, setOpen] = (0, react.useState)(false);
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Menu, {
		open,
		portal: true,
		compact: true,
		align: "end",
		items: channels.map((c) => ({
			id: c.id,
			label: t(`viewer.channel.${c.id}`),
			icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-chan-icon",
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ChannelThumb, { thumb: c.thumb })
			})
		})),
		selectedId: value,
		onClose: () => setOpen(false),
		onSelect: (id) => {
			setOpen(false);
			onSelect(id);
		},
		anchor: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
			label: t("viewer.channels"),
			side: "bottom",
			portal: true,
			children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
				type: "button",
				className: "meshy-chan meshy-chan-pick",
				"aria-label": `${t("viewer.channels")}: ${t(`viewer.channel.${(value ? channels.find((c) => c.id === value) : current)?.id ?? current.id}`)}`,
				"aria-haspopup": "menu",
				"aria-expanded": open,
				"aria-pressed": Boolean(value),
				onClick: () => setOpen((v) => !v),
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ChannelThumb, { thumb: (channels.find((c) => c.id === value) ?? current).thumb }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconChevronDownOutlineRegular, { size: 12 })]
			})
		})
	});
}
function Stats({ viewer, size, t }) {
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("dl", {
		className: "meshy-stats",
		"aria-label": t("viewer.stats"),
		children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", { children: t("viewer.faces") }),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", { children: compact(viewer.triangles) }),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", { children: t("viewer.vertices") }),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", { children: compact(viewer.vertices) }),
			size > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", { children: t("viewer.size") }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", { children: (0, _deepseek_ai_dsh_client_ui_primitives.fileSizeText)(size) })] })
		]
	});
}
const CLIP_KEYS = {
	Walking: "viewer.clip.walking",
	Running: "viewer.clip.running",
	Animation: "viewer.clip.animation"
};
const clipName = (clip, t) => clip ? CLIP_KEYS[clip.label] ? t(CLIP_KEYS[clip.label]) : clip.label : "";
function AnimationBar({ viewer, width, t }) {
	const [state, setState] = (0, react.useState)(() => viewer.playback);
	const [clips, setClips] = (0, react.useState)(() => viewer.clips);
	(0, react.useEffect)(() => {
		setState(viewer.playback);
		setClips(viewer.clips);
		return viewer.onPlayback((next) => {
			setState(next);
			setClips((prev) => prev.length === viewer.clips.length ? prev : viewer.clips);
		});
	}, [viewer]);
	if (!clips.length) return null;
	const current = clips[state.clip] ?? clips[0];
	const wide = width >= 380;
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		className: "meshy-anim",
		role: "group",
		"aria-label": t("viewer.animation"),
		children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
				label: state.playing ? t("viewer.pause") : t("viewer.play"),
				side: "top",
				portal: true,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "ghost",
					size: "sm",
					"aria-label": state.playing ? t("viewer.pause") : t("viewer.play"),
					icon: state.playing ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconPauseOutlineRegular, { size: 16 }) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconPlayOutlineRegular, { size: 16 }),
					onClick: () => viewer.setPlaying(!state.playing)
				})
			}),
			clips.length > 1 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PickMenu, {
				label: t("viewer.clip"),
				value: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: "meshy-anim-name",
					children: clipName(current, t)
				}),
				items: clips.map((c, i) => ({
					id: String(i),
					label: clipName(c, t)
				})),
				selectedId: String(state.clip),
				onSelect: (id) => viewer.playClip(Number(id))
			}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-anim-name meshy-anim-solo",
				children: clipName(current, t)
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Slider, {
				className: "meshy-anim-scrub",
				value: state.time,
				min: 0,
				max: state.duration || 1,
				step: .01,
				label: t("viewer.timeline"),
				valueText: `${clock$1(state.time)} / ${clock$1(state.duration)}`,
				onChange: (time) => viewer.seek(time)
			}),
			wide && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
				className: "meshy-anim-time",
				children: [
					clock$1(state.time),
					" / ",
					clock$1(state.duration)
				]
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)(PickMenu, {
				label: t("viewer.speed"),
				align: "end",
				value: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
					className: "meshy-anim-speed",
					children: [state.speed, "×"]
				}),
				items: SPEEDS.map((s) => ({
					id: String(s),
					label: `${s}×`
				})),
				selectedId: String(state.speed),
				onSelect: (id) => viewer.setSpeed(Number(id))
			})
		]
	});
}
/**
* A model (or `label`'s thing) on its way, over the stage: the pulsing logo, what is happening, and once the download
* is past its first window, how far it has got (only the bytes so far when the size is unknown).
*/
function ViewerLoading({ t, preparing, progress, label }) {
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		className: "meshy-overlay",
		role: "status",
		children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Logo, {}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.TextShimmer, {
				active: true,
				children: preparing ? t("viewer.preparing") : label ?? t("viewer.loading")
			}),
			!preparing && progress && (progress[1] > 2097152 || progress[0] > 2097152) && (progress[1] > 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-progress meshy-viewer-progress",
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { style: { width: `${Math.min(100, progress[0] / progress[1] * 100)}%` } })
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
				className: "meshy-small meshy-muted",
				children: [
					(0, _deepseek_ai_dsh_client_ui_primitives.fileSizeText)(progress[0]),
					" / ",
					(0, _deepseek_ai_dsh_client_ui_primitives.fileSizeText)(progress[1])
				]
			})] }) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-small meshy-muted",
				children: (0, _deepseek_ai_dsh_client_ui_primitives.fileSizeText)(progress[0])
			}))
		]
	});
}
/** A model that could not be shown, why, and a way to try again. */
function ViewerFailed({ t, error, onRetry }) {
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		className: "meshy-overlay",
		role: "alert",
		children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconWarningOutlineRegular, { size: 20 }),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("viewer.failed") }),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-muted meshy-small",
				children: error
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				variant: "outline",
				size: "sm",
				icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconRefreshOutlineRegular, { size: 14 }),
				onClick: onRetry,
				children: t("viewer.retry")
			})
		]
	});
}
/**
* A task model this plan does not download here (model-access.ts): why, in the plan's words, and
* the website, where it previews for free. The upgrade is offered only when the plan is known.
*/
function ViewerWithheld({ t, taskId, resource, region, onAvailable, plan: told }) {
	const activeSite = useSite();
	const site = region ?? activeSite;
	const account = usePlan();
	const [checked, setChecked] = (0, react.useState)();
	const plan = checked ?? told ?? account;
	const revision = useAuthRevision();
	const available = (0, react.useRef)(onAvailable);
	available.current = onAvailable;
	(0, react.useEffect)(() => {
		setChecked(void 0);
		const abort = new AbortController();
		let pending = false;
		const check = async () => {
			if (document.hidden || pending) return;
			pending = true;
			try {
				const query = new URLSearchParams({
					task: taskId,
					resource,
					access: "1"
				});
				const { status, data } = await api(`meshy.model?${query}`, void 0, abort.signal);
				if (abort.signal.aborted) return;
				if (status === 200) {
					setChecked(planFrom(data));
					readPlan(true);
				}
				if (data.available) available.current();
			} catch {} finally {
				pending = false;
			}
		};
		window.addEventListener("focus", check);
		document.addEventListener("visibilitychange", check);
		return () => {
			abort.abort();
			window.removeEventListener("focus", check);
			document.removeEventListener("visibilitychange", check);
		};
	}, [
		taskId,
		resource,
		revision
	]);
	if (!plan) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ViewerLoading, {
		t,
		preparing: false
	});
	const shown = withheldCase(plan);
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		className: "meshy-overlay meshy-access",
		role: "status",
		children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("strong", { children: t(`viewer.withheld.${shown}`) }),
			shown !== "unknown" && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("a", {
				className: "meshy-accent",
				href: siteUrl(site, "/pricing"),
				target: "_blank",
				rel: "noreferrer",
				children: [
					t(shown === "starter" ? "viewer.upgradePro" : "viewer.upgrade"),
					" ",
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconRightUpOutlineRegular, { size: 14 })
				]
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-muted meshy-small",
				children: t(`viewer.withheld.${shown}.hint`)
			})] }),
			/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("a", {
				href: modelPreviewUrl(site, taskId),
				target: "_blank",
				rel: "noreferrer",
				children: [
					t("viewer.previewOnline"),
					" ",
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconRightUpOutlineRegular, { size: 14 })
				]
			})
		]
	});
}
/** A task model the sign-in has no access to download: the way to sign in again, after which the stage tries again. */
function ViewerSignIn({ t }) {
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		className: "meshy-overlay meshy-access",
		role: "status",
		children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("strong", { children: t("viewer.downloadAuth") }),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-muted meshy-small",
				children: t("viewer.downloadAuth.hint")
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
				type: "button",
				className: "meshy-accent",
				onClick: askSignIn,
				children: t("viewer.downloadAuth.action")
			})
		]
	});
}
/** The same on a stage of its own, for a withheld model the plan does not download (or not yet known to). */
function WithheldStage(props) {
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
		className: "meshy-root meshy-viewer",
		children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
			className: "meshy-canvas",
			children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ViewerWithheld, { ...props })
		})
	});
}
/** Load failures in the user's terms; the raw message only when nothing better is known. */
function viewerError(err, t) {
	if (err instanceof TooLarge) return t("viewer.tooLarge", {
		size: (0, _deepseek_ai_dsh_client_ui_primitives.fileSizeText)(err.size),
		limit: (0, _deepseek_ai_dsh_client_ui_primitives.fileSizeText)(MAX_GLB)
	});
	const message = String(err?.message ?? err);
	if (/draco/i.test(message)) return t("viewer.draco");
	if (/3MF is too large/i.test(message)) return t("viewer.threeMfTooLarge");
	if (/invalid zip|3MF has no/i.test(message)) return t("viewer.threeMfCorrupt");
	if (/\b(404|410)\b|not found|expired/i.test(message)) return t("viewer.gone");
	if (/HTTP 5\d\d|network|failed to fetch|timeout/i.test(message)) return t("viewer.network");
	if (/Unsupported model format/i.test(message)) return t("viewer.unsupported");
	if (/glTF|GLB|JSON|Unexpected|magic/i.test(message)) return t("viewer.corrupt");
	return message;
}
function StageViewer({ source, revision = 0, variants = [], task, t, onLoaded, onFailed, onModel, region, showSize = true, className = "" }) {
	const root = (0, react.useRef)(null);
	const host = (0, react.useRef)(null);
	const width = useWidth(root);
	const [viewer, setViewer] = (0, react.useState)();
	const [view, setView] = (0, react.useState)();
	const [stats, setStatsState] = (0, react.useState)(remembered.stats);
	const [error, setError] = (0, react.useState)();
	const [withheld, setWithheld] = (0, react.useState)();
	const [signIn, setSignIn] = (0, react.useState)(false);
	const [size, setSize] = (0, react.useState)(0);
	const [progress, setProgress] = (0, react.useState)();
	const [preparing, setPreparing] = (0, react.useState)(false);
	const [retry, setRetry] = (0, react.useState)(0);
	const sourceKey = source.kind === "address" ? `addr:${source.address}` : source.kind === "file" ? `file:${source.sessionId}:${source.file}` : source.kind === "work" || source.kind === "film" ? `${source.kind}:${source.work}:${source.site}` : `task:${source.resource}:${source.taskId}:${source.variant ?? ""}`;
	const clipTask = task ?? (source.kind === "task" ? {
		resource: source.resource,
		taskId: source.taskId
	} : void 0);
	const clipKey = clipTask ? `${clipTask.resource}:${clipTask.taskId}:${variants.join(",")}` : "";
	(0, react.useEffect)(() => {
		const el = host.current;
		if (!el) return;
		const abort = new AbortController();
		let mounted;
		setError(void 0);
		setWithheld(void 0);
		setSignIn(false);
		setViewer(void 0);
		setView(void 0);
		setProgress(void 0);
		setPreparing(false);
		const initial = {};
		if (remembered.light !== void 0) initial.light = remembered.light;
		if (remembered.lightAngle !== void 0) initial.lightAngle = remembered.lightAngle;
		const zUp = rememberedZUp(upKeyOf(source));
		if (zUp !== void 0) initial.zUp = zUp;
		const origin = sourceFile(source);
		const related = origin ? async (ref) => {
			try {
				const file = relatedPath(origin.path, ref);
				return (await fetchModelBytes({
					kind: "file",
					sessionId: origin.sessionId,
					file
				}, abort.signal)).data;
			} catch {
				return null;
			}
		} : void 0;
		fetchModelBytes(source, abort.signal, (read, total) => setProgress([read, total])).then(async ({ data, version }) => {
			if (abort.signal.aborted) return;
			setPreparing(true);
			const v = await (await loadViewer()).mountViewer(el, data, initial, { related });
			if (abort.signal.aborted) {
				v.dispose();
				return;
			}
			mounted = v;
			setSize(data.byteLength);
			setView(v.view);
			setViewer(v);
			onLoaded?.(version);
			onModel?.({ animated: v.animated });
			const keys = [source.kind === "file" ? snapshotKey({
				sessionId: source.sessionId,
				file: source.file
			}) : void 0, clipTask ? snapshotKey(clipTask) : void 0];
			if (keys.some(Boolean)) {
				const still = v.snapshot();
				if (still) saveSnapshot(keys, still);
			}
			for (const extra of extraClips(source, clipTask, variants)) {
				if (abort.signal.aborted) return;
				try {
					const bytes = await fetchModelBytes(extra.source, abort.signal);
					if (abort.signal.aborted) return;
					await v.addClips(bytes.data, extra.label);
				} catch {}
			}
		}).catch((err) => {
			if (abort.signal.aborted) return;
			const taskId = err instanceof LinksWithheld ? err.taskId ?? clipTask?.taskId : void 0;
			if (err instanceof LinksWithheld && taskId) setWithheld({
				taskId,
				plan: err.plan
			});
			else if (err instanceof DownloadAuth) setSignIn(true);
			else setError(viewerError(err, t));
			onFailed?.();
		});
		return () => {
			abort.abort();
			mounted?.dispose();
		};
	}, [
		sourceKey,
		revision,
		clipKey,
		retry
	]);
	const authRev = useAuthRevision();
	(0, react.useEffect)(() => {
		if (withheld || signIn || error) setRetry((n) => n + 1);
	}, [authRev]);
	const change = (patch) => {
		if (!viewer) return;
		if (patch.zUp !== void 0) rememberZUp(upKeyOf(source), patch.zUp, defaultZUp(viewer.format));
		const next = viewer.setView(patch);
		if (patch.light !== void 0) remembered.light = next.light;
		if (patch.lightAngle !== void 0) remembered.lightAngle = next.lightAngle;
		setView(next);
	};
	const setStats = (on) => {
		remembered.stats = on;
		setStatsState(on);
	};
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		ref: root,
		className: `meshy-root meshy-viewer ${className}`,
		children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
			className: "meshy-vtools-slot",
			children: viewer && view && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Toolbar, {
				viewer,
				view,
				change,
				stats,
				setStats,
				width,
				t
			})
		}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
			className: "meshy-canvas",
			children: [
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					ref: host,
					className: "meshy-stage",
					role: "img",
					"aria-label": t("viewer.title")
				}),
				!viewer && !error && !withheld && !signIn && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ViewerLoading, {
					t,
					preparing,
					progress
				}),
				withheld && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ViewerWithheld, {
					t,
					taskId: withheld.taskId,
					resource: clipTask?.resource ?? "model",
					region,
					plan: withheld.plan,
					onAvailable: () => setRetry((n) => n + 1)
				}),
				signIn && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ViewerSignIn, { t }),
				error && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ViewerFailed, {
					t,
					error,
					onRetry: () => setRetry((n) => n + 1)
				}),
				viewer && stats && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Stats, {
					viewer,
					size: showSize ? size : 0,
					t
				}),
				viewer && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(AnimationBar, {
					viewer,
					width,
					t
				})
			]
		})]
	});
}

// src/client/sidebar.tsx
/** Remote thumbnails outlive the API's 3-day asset retention by a margin we do not count on. */
const REMOTE_FRESH_MS$1 = 216e6;
/** Whether an element is narrower than `width` (follows pane resizes). */
function useNarrow(ref, width) {
	const [narrow, setNarrow] = (0, react.useState)(false);
	(0, react.useEffect)(() => {
		const el = ref.current;
		if (!el || typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width < width));
		observer.observe(el);
		return () => observer.disconnect();
	}, [ref, width]);
	return narrow;
}
/** The composer bridge for one session-scoped slot: its input actions and whether the draft is empty. */
function useComposer(inputActions, useInput) {
	const draftEmpty = useInput ? useInput((s) => !s.draft.trim()) : void 0;
	const ref = (0, react.useRef)(draftEmpty);
	ref.current = draftEmpty;
	return (prompt) => insertPrompt(prompt, {
		inputActions,
		draftEmpty: ref.current
	});
}
/** Tell the Studio opener which pane holds this chat's Studio, so a second open reveals it there. */
function useStudioPane(sessionId, info) {
	const paneId = info?.panel?.id;
	const signal = info?.tab?.signal;
	(0, react.useEffect)(() => rememberStudioPane(sessionId, paneId, signal), [
		sessionId,
		paneId,
		signal
	]);
}
/** A thumbnail that falls back to the Meshy glyph when it is missing or no longer served. */
function Thumb({ src, size = 18, name }) {
	const [failed, setFailed] = (0, react.useState)(false);
	(0, react.useEffect)(() => setFailed(false), [src]);
	if (!src || failed) return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(MeshyGlyph, { size }), name && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
		className: "meshy-tile-name",
		children: name
	})] });
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("img", {
		src,
		alt: "",
		loading: "lazy",
		draggable: false,
		onError: () => setFailed(true)
	});
}
/** An image asset's best source: the saved workspace file, else the API's (expiring) URL. */
function useAssetImage(sessionId, asset, preferLocal) {
	const remoteFresh = Boolean(asset.thumbnail) && Date.now() - asset.at < REMOTE_FRESH_MS$1;
	const local = preferLocal && !asset.shared || !remoteFresh;
	return useWorkspaceImage(sessionId, local ? asset.file : null, remoteFresh ? asset.thumbnail : null);
}
function ImageStage({ sessionId, asset, t }) {
	const src = useAssetImage(sessionId, asset, true);
	const [zoom, setZoom] = (0, react.useState)(false);
	if (!src) return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		className: "meshy-overlay",
		children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(MeshyGlyph, { size: 24 }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
			className: "meshy-small",
			children: t("studio.imageMissing")
		})]
	});
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
		type: "button",
		className: "meshy-image",
		"aria-label": t("studio.zoom"),
		onClick: () => setZoom(true),
		children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("img", {
			src,
			alt: asset.title,
			draggable: false
		})
	}), zoom && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.ImageLightbox, {
		src,
		alt: asset.title,
		labels: {
			dialog: asset.title,
			close: t("close")
		},
		onClose: () => setZoom(false)
	})] });
}
function PendingStage({ sessionId, asset, t }) {
	const pct = asset.progress;
	const input = useWorkspaceImage(sessionId, asset.input);
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		className: "meshy-pending",
		children: [input ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("img", {
			className: "meshy-pending-bg",
			src: input,
			alt: "",
			"aria-hidden": "true",
			"data-input": ""
		}) : asset.thumbnail && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("img", {
			className: "meshy-pending-bg",
			src: asset.thumbnail,
			alt: "",
			"aria-hidden": "true"
		}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
			className: "meshy-pending-card",
			children: [
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Logo, {}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.TextShimmer, {
					active: true,
					children: pct ? t("studio.generatingPct", { pct }) : t("studio.queued")
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: "meshy-progress",
					"data-indeterminate": pct ? void 0 : "",
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { style: { width: `${pct ?? 0}%` } })
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: "meshy-xs meshy-muted",
					children: t("studio.background")
				})
			]
		})]
	});
}
/**
* A motion clip with no GLB to play (text to motion's FBX or BVH carries a skeleton alone): what it
* is, and that it shows once it is put on a character, the toolbar's lead step.
*/
function MotionStage({ asset, locale, t }) {
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		className: "meshy-overlay",
		children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconPlayOutlineRegular, { size: 20 }),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-name",
				children: motionLabel(asset, locale)
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-small meshy-muted",
				children: t("motion.note")
			})
		]
	});
}
function FailedStage({ asset, t }) {
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		className: "meshy-overlay",
		role: "alert",
		children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconWarningOutlineRegular, { size: 20 }),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: asset.phase === "canceled" ? t("studio.canceled") : t("studio.failed") }),
			asset.error && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-small meshy-muted",
				children: asset.error
			})
		]
	});
}
function Tile({ sessionId, asset, current, onSelect, t }) {
	const image = useAssetImage(sessionId, asset, false);
	const still = useSnapshot(snapshotKey({
		resource: asset.resource,
		taskId: asset.taskId
	}), snapshotKey({
		sessionId,
		file: asset.file
	}));
	const input = useWorkspaceImage(sessionId, asset.phase === "active" ? asset.input : null);
	const src = asset.kind === "image" ? image : asset.thumbnail ?? still ?? input;
	const label = [
		asset.title,
		asset.animated ? t("studio.animated") : null,
		t(`sidebar.status.${asset.phase}`)
	].filter(Boolean).join(" · ");
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
		label: asset.title,
		side: "top",
		portal: true,
		children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
			type: "button",
			className: "meshy-tile",
			"aria-current": current,
			"aria-label": label,
			onClick: onSelect,
			children: [
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Thumb, {
					src,
					name: asset.phase === "done" ? asset.title : void 0
				}),
				asset.phase === "active" && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: "meshy-tile-state",
					children: asset.progress ? `${asset.progress}%` : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.StateDot, {
						state: "ongoing",
						size: 10
					})
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: "meshy-progress",
					"data-indeterminate": asset.progress ? void 0 : "",
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { style: { width: `${asset.progress ?? 0}%` } })
				})] }),
				(asset.phase === "failed" || asset.phase === "canceled") && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: "meshy-tile-state",
					"data-err": asset.phase === "failed" || void 0,
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconWarningOutlineRegular, { size: 14 })
				}),
				asset.animated && asset.phase === "done" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: "meshy-tile-badge",
					"aria-hidden": "true",
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconPlayOutlineRegular, { size: 10 })
				})
			]
		})
	});
}
const isActionKind = (id) => id !== "open" && id !== "motionVideo" && !id.startsWith("export:");
/** The 3D print menu: the whole preparation, then each step on its own, then the slicer. */
const PRINT_MENU = [
	"print",
	"separator",
	"printCheck",
	"printRepair",
	"multiColor",
	"splitParts",
	"resize",
	"separator",
	"slicer"
];
/** The rig menu: the skeleton the model takes, a humanoid's with finger bones or a four-legged animal's. */
const RIG_MENU = ["rigBiped", "rigQuadruped"];
/** A model that only exists as a print file: no GLB, so Meshy's mesh tools cannot take it. */
function isPrintFile(asset) {
	if (asset.variants.length > 0 || asset.formats.includes("glb")) return false;
	return asset.file ? /\.3mf$/i.test(asset.file) : asset.formats.includes("3mf");
}
/** Glyphs for the Studio's next steps that the host's icon set has none for. */
const TOOL_GLYPHS = {
	refine: glyph(/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M13 3 7.6 8.4" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M7.6 8.4c-1.6-.4-3.4.7-3.4 2.6 0 .9-.6 1.6-1.4 1.9 2.4.9 5.6-.2 5.6-2.8z" })] })),
	retexture: glyph(/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M13 3 7.6 8.4" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M7.6 8.4c-1.6-.4-3.4.7-3.4 2.6 0 .9-.6 1.6-1.4 1.9 2.4.9 5.6-.2 5.6-2.8z" })] })),
	remesh: glyph(/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M2.5 13.5h11L8 2.5z" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M5.25 8h5.5M8 13.5 5.25 8M8 13.5 10.75 8" })] })),
	uvUnwrap: glyph(/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M6 2.5h4v4h3.5v3H10v4H6v-4H2.5v-3H6z" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M6 6.5h4v3H6" })] })),
	print: glyph(/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
		/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M4.5 6V2.5h7V6" }),
		/* @__PURE__ */ (0, react_jsx_runtime.jsx)("rect", {
			x: "2.5",
			y: "6",
			width: "11",
			height: "5",
			rx: "1"
		}),
		/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M5 9.5h6v4H5z" })
	] })),
	slicer: glyph(/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M8 2.5 13.5 5 8 7.5 2.5 5z" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M2.5 8 8 10.5 13.5 8M2.5 11 8 13.5 13.5 11" })] })),
	rig: glyph(/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", {
		cx: "8",
		cy: "3.4",
		r: "1.4"
	}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M8 4.8v4.7M8 9.5l-2.5 4M8 9.5l2.5 4M4.3 6.6 8 7.1l3.7-.5" })] })),
	animate: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconPlayOutlineRegular, { size: 16 }),
	applyMotion: glyph(/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
		/* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", {
			cx: "5.5",
			cy: "3.4",
			r: "1.4"
		}),
		/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M5.5 4.8v4.7M5.5 9.5l-2 4M5.5 9.5l2 4M2.5 6.6l3 .5 3-.5" }),
		/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M10.5 5.5v5l3.5-2.5z" })
	] })),
	imageTo3d: glyph(/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M8 2.5l5 2.75v5.5L8 13.5l-5-2.75v-5.5z" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M3 5.25 8 8l5-2.75M8 8v5.5" })] })),
	editImage: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconEditOutlineRegular, { size: 16 })
};
/** One icon tool of the Studio toolbar, named by its tooltip. */
function ToolButton({ label, icon, onClick }) {
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
		label,
		side: "top",
		portal: true,
		children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
			variant: "ghost",
			size: "sm",
			"aria-label": label,
			icon,
			onClick
		})
	});
}
/**
* A menu button over dsh's Menu: labelled, or a toolbar glyph with a caret. `accent` makes it the
* toolbar's lime lead step, labelled unless `compact` (a narrow toolbar), opening from its start.
*/
function MenuButton({ label, icon, items, onSelect, accent = false, compact = false }) {
	const [open, setOpen] = (0, react.useState)(false);
	if (!items.length) return null;
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Menu, {
		open,
		anchor: accent ? compact ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(_deepseek_ai_dsh_client_ui_primitives.Button, {
			size: "sm",
			className: "meshy-accent meshy-tool-menu",
			"aria-label": label,
			"aria-expanded": open,
			onClick: () => setOpen((v) => !v),
			children: [icon, /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconChevronDownOutlineRegular, { size: 10 })]
		}) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(_deepseek_ai_dsh_client_ui_primitives.Button, {
			size: "sm",
			className: "meshy-accent",
			icon,
			"aria-expanded": open,
			onClick: () => setOpen((v) => !v),
			children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: label }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconChevronDownOutlineRegular, { size: 12 })]
		}) : icon ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(_deepseek_ai_dsh_client_ui_primitives.Button, {
			variant: "ghost",
			size: "sm",
			"aria-label": label,
			"aria-expanded": open,
			className: "meshy-tool-menu",
			onClick: () => setOpen((v) => !v),
			children: [icon, /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconChevronDownOutlineRegular, { size: 10 })]
		}) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(_deepseek_ai_dsh_client_ui_primitives.Button, {
			variant: "outline",
			size: "sm",
			"aria-expanded": open,
			onClick: () => setOpen((v) => !v),
			children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: label }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconChevronDownOutlineRegular, { size: 12 })]
		}),
		items,
		align: accent ? "start" : "end",
		portal: true,
		compact: true,
		onClose: () => setOpen(false),
		onSelect: (id) => {
			setOpen(false);
			onSelect(id);
		}
	});
}
function MeshyTabTitle(props) {
	useStudioPane(props.sessionId, props.useTabInfo?.());
	const active = useHasActiveTask(props.sessionId);
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
		className: "meshy-root meshy-tab-title",
		children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: props.t("sidebar.title") }), active && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.StateDot, {
			state: "ongoing",
			size: 10
		})]
	});
}
function MeshyStudioTab(props) {
	const { t, sessionId } = props;
	const locale = detectLocale(t);
	const info = props.useTabInfo?.();
	useStudioPane(sessionId, info);
	const compose = useComposer(props.inputActions, props.useInput);
	const data = useSessionData(sessionId);
	const [include, setInclude] = (0, react.useState)(() => /* @__PURE__ */ new Set());
	const assets = (0, react.useMemo)(() => assetsOf(data.tasks, data.models, locale, { include }), [
		data.tasks,
		data.models,
		locale,
		include
	]);
	const [segment, setSegment] = (0, react.useState)();
	const [selectedKey, setSelectedKey] = (0, react.useState)();
	const [wanted, setWanted] = (0, react.useState)(null);
	const [toast, setToast] = (0, react.useState)();
	const [rigged, setRigged] = (0, react.useState)(() => /* @__PURE__ */ new Set());
	const root = (0, react.useRef)(null);
	const narrow = useNarrow(root, 320);
	const navigation = info?.tab?.navigation;
	(0, react.useEffect)(() => {
		const target = navigation?.params?.target;
		if (!target || !(target.taskId || target.file)) return;
		if (target.file && !target.taskId) {
			const rel = displayPath(target.file);
			setInclude((prev) => prev.has(rel) ? prev : /* @__PURE__ */ new Set([...prev, rel]));
		}
		setWanted(target);
	}, [navigation?.revision]);
	(0, react.useEffect)(() => {
		if (!wanted) return;
		const hit = findAsset(assets, wanted);
		if (!hit) return;
		setSegment(hit.kind);
		setSelectedKey(hit.key);
		setWanted(null);
	}, [wanted, assets]);
	const kind = segment ?? assets[0]?.kind ?? "model";
	const list = assets.filter((a) => a.kind === kind);
	const current = list.find((a) => a.key === selectedKey) ?? list.find((a) => a.phase === "done") ?? list[0];
	const access = modelAccess(current?.withheld, usePlan(Boolean(current?.withheld)));
	const notify = (text, warn = false) => setToast({
		text,
		warn
	});
	const startEntry = async (entry) => {
		if (!entry) return;
		if (!sessionId) {
			notify(t("entry.noChat"), true);
			return;
		}
		const result = await handOff(sessionId, entry, locale, t, { onSaving: () => notify(t("entry.uploading")) });
		const notice = handOffNotice(result, t);
		if (notice) setToast(notice);
	};
	const entryItems = ENTRIES.map((e) => ({
		id: e.id,
		label: t(`entry.${e.id}`)
	}));
	const runAction = async (id) => {
		if (!current || !sessionId || access !== "open") return;
		if (id === "open") {
			if (current.file && openFileTab(sessionId, current.file, info?.tab?.actions?.openResource)) return;
			notify(t("studio.openFailed"), true);
			return;
		}
		if (id === "motionVideo") {
			const target = {
				taskId: current.taskId,
				resource: current.resource,
				file: current.file,
				title: current.title
			};
			const result = await handOff(sessionId, MOTION_VIDEO, locale, t, {
				onSaving: () => notify(t("entry.uploadingVideo")),
				target
			});
			const notice = handOffNotice(result, t, MOTION_VIDEO);
			if (notice) setToast(notice);
			return;
		}
		const format = id.startsWith("export:") ? id.slice(7) : void 0;
		const prompt = actionPrompt(isActionKind(id) ? id : "export", {
			taskId: current.taskId,
			resource: current.resource,
			file: current.file,
			title: current.title,
			format
		}, locale);
		const result = await compose(prompt);
		if (result === "composer") notify(t("sidebar.composerAdded"));
		else if (result === "copied") notify(t("sidebar.composerCopied"));
	};
	let lead;
	let leadMenu;
	let groups = [];
	const animated = Boolean(current && (current.animated || rigged.has(current.key)));
	const done = current?.phase === "done" && access === "open";
	const printFile = Boolean(done && current.kind === "model" && !animated && isPrintFile(current));
	if (done && current.kind === "model" && current.motion) lead = "applyMotion";
	else if (done && current.kind === "model" && animated) {
		const next = motionLead(current.rigType);
		if (next === "animate") lead = next;
		else leadMenu = next;
	} else if (printFile) groups = [["slicer"]];
	else if (done && current.kind === "model") {
		if (current.stage === "preview") lead = "refine";
		groups = [[
			...lead ? [] : ["retexture"],
			"remesh",
			"uvUnwrap"
		], ["printMenu", "rigMenu"]];
	} else if (done && current.kind === "image") {
		lead = "imageTo3d";
		groups = [["editImage"]];
	}
	const formats = done && current.kind === "model" ? current.formats : [];
	const exportable = done && current.kind === "model";
	const openable = done && Boolean(current.file);
	const tail = exportable || openable;
	const hasToolbar = Boolean(lead || leadMenu || groups.length || tail);
	const meta = current ? [current.motion ? motionLabel(current, locale) : null, agoText(current.at, Date.now(), locale)].filter(Boolean) : [];
	const stageSource = current?.kind === "model" && current.phase === "done" && sessionId ? current.file && MODEL_EXTENSIONS.includes(extensionOf(current.file)) ? {
		kind: "file",
		sessionId,
		file: current.file
	} : current.taskId && current.resource ? {
		kind: "task",
		resource: current.resource,
		taskId: current.taskId
	} : void 0 : void 0;
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		ref: root,
		className: "meshy-root meshy-studio",
		children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "meshy-studio-head",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.SegmentedTabs, {
						size: "sm",
						label: t("studio.kind"),
						value: kind,
						onChange: (value) => {
							setSegment(value);
							setSelectedKey(void 0);
						},
						items: [{
							value: "model",
							label: t("studio.models")
						}, {
							value: "image",
							label: t("studio.images")
						}]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "meshy-spacer" }),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(MenuButton, {
						label: t("entry.new"),
						items: entryItems,
						onSelect: (id) => {
							startEntry(ENTRIES.find((e) => e.id === id));
						}
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
						label: t("refresh"),
						side: "bottom",
						portal: true,
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
							variant: "ghost",
							size: "sm",
							"aria-label": t("refresh"),
							disabled: data.loading,
							icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconRefreshOutlineRegular, { size: 14 }),
							onClick: data.refresh
						})
					})
				]
			}),
			!current ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "meshy-empty",
				children: data.loaded && data.failed && !assets.length ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconWarningOutlineRegular, { size: 20 }),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "meshy-name",
						children: t("studio.loadFailed")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
						variant: "outline",
						size: "sm",
						icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconRefreshOutlineRegular, { size: 14 }),
						onClick: data.refresh,
						children: t("viewer.retry")
					})
				] }) : data.loaded ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(MeshyGlyph, { size: 28 }),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "meshy-name",
						children: kind === "image" ? t("studio.emptyImages") : t("studio.emptyModels")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "meshy-small meshy-muted",
						children: kind === "image" ? t("studio.emptyImagesHint") : t("studio.emptyModelsHint")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "meshy-entries",
						role: "list",
						"aria-label": t("entry.newHint"),
						children: ENTRIES.map((e) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							role: "listitem",
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
								type: "button",
								className: "meshy-entry",
								onClick: () => {
									startEntry(e);
								},
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "meshy-entry-label",
									children: t(`entry.${e.id}`)
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "meshy-xs meshy-muted",
									children: t(`entry.${e.id}.detail`)
								})]
							})
						}, e.id))
					})
				] }) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.TextShimmer, {
					active: true,
					children: t("studio.loading")
				})
			}) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "meshy-studio-stage",
				children: [current.phase === "active" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PendingStage, {
					sessionId,
					asset: current,
					t
				}) : current.phase !== "done" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(FailedStage, {
					asset: current,
					t
				}) : current.kind === "image" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ImageStage, {
					sessionId,
					asset: current,
					t
				}) : access !== "open" && current.taskId ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(WithheldStage, {
					t,
					taskId: current.taskId,
					resource: current.resource ?? "model",
					region: current.region,
					onAvailable: data.refresh
				}) : motionWithoutModel(current) ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MotionStage, {
					asset: current,
					locale,
					t
				}) : stageSource ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(StageViewer, {
					source: stageSource,
					variants: current.variants,
					task: current.taskId && current.resource ? {
						resource: current.resource,
						taskId: current.taskId
					} : void 0,
					t,
					region: current.region,
					showSize: false,
					onModel: ({ animated: found }) => {
						const key = current.key;
						if (found !== rigged.has(key)) setRigged((prev) => {
							const next = new Set(prev);
							if (found) next.add(key);
							else next.delete(key);
							return next;
						});
					}
				}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(FailedStage, {
					asset: {
						...current,
						error: t("studio.noModel")
					},
					t
				}), hasToolbar && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "meshy-studio-toolbar",
					role: "toolbar",
					"aria-label": t("studio.actions"),
					children: [
						lead && (narrow ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
							label: t(`action.${lead}`),
							side: "top",
							portal: true,
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
								size: "sm",
								className: "meshy-accent",
								"aria-label": t(`action.${lead}`),
								icon: TOOL_GLYPHS[lead],
								onClick: () => {
									runAction(lead);
								}
							})
						}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
							size: "sm",
							className: "meshy-accent",
							icon: TOOL_GLYPHS[lead],
							onClick: () => {
								runAction(lead);
							},
							children: t(`action.${lead}`)
						})),
						leadMenu && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MenuButton, {
							label: t("action.animate"),
							icon: TOOL_GLYPHS.animate,
							accent: true,
							compact: narrow,
							items: leadMenu.map((step) => ({
								id: step,
								label: t(`action.${step}`)
							})),
							onSelect: (step) => {
								runAction(step);
							}
						}),
						groups.map((group, i) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react.Fragment, { children: [(lead || leadMenu || i > 0) && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "meshy-toolbar-divider" }), group.map((id) => id === "printMenu" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MenuButton, {
							label: t("action.printMenu"),
							icon: TOOL_GLYPHS.print,
							items: PRINT_MENU.map((step) => step === "separator" ? { type: "separator" } : {
								id: step,
								label: t(`action.${step}`)
							}),
							onSelect: (step) => {
								runAction(step);
							}
						}, id) : id === "rigMenu" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MenuButton, {
							label: t("action.rig"),
							icon: TOOL_GLYPHS.rig,
							items: RIG_MENU.map((step) => ({
								id: step,
								label: t(`action.${step}`)
							})),
							onSelect: (step) => {
								runAction(step);
							}
						}, id) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ToolButton, {
							label: t(`action.${id}`),
							icon: TOOL_GLYPHS[id],
							onClick: () => {
								runAction(id);
							}
						}, id))] }, group.join())),
						tail && (lead || leadMenu || groups.length > 0) && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "meshy-toolbar-divider" }),
						exportable && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MenuButton, {
							label: t("studio.export"),
							icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconDownloadOutlineRegular, { size: 16 }),
							items: [
								...formats.map((f) => ({
									id: `export:${f}`,
									label: f.toUpperCase()
								})),
								...formats.length && !current?.motion ? [{ type: "separator" }] : [],
								...current?.motion ? [] : [{
									id: "convert",
									label: t("action.convert")
								}]
							],
							onSelect: (id) => {
								runAction(id);
							}
						}),
						openable && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ToolButton, {
							label: t("studio.openTab"),
							icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconRightUpOutlineRegular, { size: 16 }),
							onClick: () => {
								runAction("open");
							}
						})
					]
				})]
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "meshy-studio-info",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: "meshy-studio-title",
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "meshy-ellipsis",
						title: current.title,
						children: current.title
					})
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: "meshy-meta",
					children: meta.map((m) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "meshy-ellipsis",
						children: m
					}, m))
				})]
			})] }),
			list.length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "meshy-gallery",
				role: "list",
				"aria-label": kind === "image" ? t("studio.images") : t("studio.models"),
				children: list.map((asset) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					role: "listitem",
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Tile, {
						sessionId,
						asset,
						current: asset.key === current?.key,
						onSelect: () => setSelectedKey(asset.key),
						t
					})
				}, asset.key))
			}),
			toast && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(NoticeToast, {
				notice: toast,
				anchor: root.current ?? void 0,
				onDone: () => setToast(void 0)
			})
		]
	});
}
/**
* A model opened as a file: the viewer and, once the model has loaded, a button that opens it in
* the chat's Studio (where its next steps are), placed where the Studio keeps its toolbar. A GLB
* or 3MF always has one; an FBX, OBJ or STL only when a Meshy task in this chat saved it, since
* Meshy takes those formats through the task, not as a local upload.
*/
function GlbBody({ content, resourceAddress, t }) {
	const file = (0, react.useMemo)(() => sessionFileOf(resourceAddress), [resourceAddress]);
	const own = Boolean(file && STUDIO_EXTENSIONS.includes(extensionOf(file.path)));
	const data = useSessionData(file?.sessionId);
	const task = (0, react.useMemo)(() => {
		if (!file) return void 0;
		const path = displayPath(file.path);
		return data.tasks.find((r) => r.taskId && [r.localFile, ...r.files ?? []].some((f) => f && displayPath(f) === path));
	}, [file, data.tasks]);
	const taskId = task?.taskId ?? void 0;
	const access = modelAccess(task?.withheld, usePlan(Boolean(task?.withheld)));
	const load = `${resourceAddress}#${content.revision ?? 0}`;
	const [loaded, setLoaded] = (0, react.useState)();
	const [toast, setToast] = (0, react.useState)();
	if (content.kind !== "renderer") return null;
	if (file && !data.loaded) return null;
	if (task && taskId && access !== "open") return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(WithheldStage, {
		t,
		taskId,
		resource: task.resource,
		region: task.region,
		onAvailable: data.refresh
	});
	if (file && task && motionWithoutModel(task) && extensionOf(file.path) !== "glb") {
		const locale = detectLocale(t);
		const apply = async () => {
			const prompt = actionPrompt("applyMotion", {
				taskId: task.taskId,
				resource: task.resource,
				file: file.path
			}, locale);
			const outcome = await putInChat(file.sessionId, prompt);
			if (outcome === "composer") setToast({ text: t("sidebar.composerAdded") });
			else if (outcome === "copied") setToast({ text: t("sidebar.composerCopied") });
		};
		return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
			className: "meshy-root meshy-preview",
			children: [
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(MotionStage, {
					asset: task,
					locale,
					t
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: "meshy-preview-cta",
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
						size: "sm",
						className: "meshy-accent",
						icon: TOOL_GLYPHS.applyMotion,
						onClick: () => {
							apply();
						},
						children: t("action.applyMotion")
					})
				}),
				toast && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(NoticeToast, {
					notice: toast,
					onDone: () => setToast(void 0)
				})
			]
		});
	}
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		className: "meshy-root meshy-preview",
		children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(StageViewer, {
			source: {
				kind: "address",
				address: resourceAddress
			},
			revision: content.revision ?? 0,
			t,
			onLoaded: (version) => {
				setLoaded(load);
				content.loaded?.(version ?? "");
			},
			onFailed: () => content.failed?.()
		}), file && (own || taskId) && loaded === load && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
			className: "meshy-preview-cta",
			children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
				label: t("preview.openStudio"),
				side: "top",
				portal: true,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					size: "sm",
					className: "meshy-accent",
					"aria-label": t("preview.openStudio"),
					icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MeshyGlyph, { size: 14 }),
					onClick: () => {
						openStudio(file.sessionId, taskId ? {
							taskId,
							file: file.path
						} : { file: file.path });
					},
					children: t("preview.edit")
				})
			})
		})]
	});
}

// node_modules/qrcode-generator/dist/qrcode.mjs
/**
* qrcode
* @param typeNumber 1 to 40
* @param errorCorrectionLevel 'L','M','Q','H'
*/
const qrcode = function(typeNumber, errorCorrectionLevel) {
	const PAD0 = 236;
	const PAD1 = 17;
	let _typeNumber = typeNumber;
	const _errorCorrectionLevel = QRErrorCorrectionLevel[errorCorrectionLevel];
	let _modules = null;
	let _moduleCount = 0;
	let _dataCache = null;
	const _dataList = [];
	const _this = {};
	const makeImpl = function(test, maskPattern) {
		_moduleCount = _typeNumber * 4 + 17;
		_modules = function(moduleCount) {
			const modules = new Array(moduleCount);
			for (let row = 0; row < moduleCount; row += 1) {
				modules[row] = new Array(moduleCount);
				for (let col = 0; col < moduleCount; col += 1) modules[row][col] = null;
			}
			return modules;
		}(_moduleCount);
		setupPositionProbePattern(0, 0);
		setupPositionProbePattern(_moduleCount - 7, 0);
		setupPositionProbePattern(0, _moduleCount - 7);
		setupPositionAdjustPattern();
		setupTimingPattern();
		setupTypeInfo(test, maskPattern);
		if (_typeNumber >= 7) setupTypeNumber(test);
		if (_dataCache == null) _dataCache = createData(_typeNumber, _errorCorrectionLevel, _dataList);
		mapData(_dataCache, maskPattern);
	};
	const setupPositionProbePattern = function(row, col) {
		for (let r = -1; r <= 7; r += 1) {
			if (row + r <= -1 || _moduleCount <= row + r) continue;
			for (let c = -1; c <= 7; c += 1) {
				if (col + c <= -1 || _moduleCount <= col + c) continue;
				if (0 <= r && r <= 6 && (c == 0 || c == 6) || 0 <= c && c <= 6 && (r == 0 || r == 6) || 2 <= r && r <= 4 && 2 <= c && c <= 4) _modules[row + r][col + c] = true;
				else _modules[row + r][col + c] = false;
			}
		}
	};
	const getBestMaskPattern = function() {
		let minLostPoint = 0;
		let pattern = 0;
		for (let i = 0; i < 8; i += 1) {
			makeImpl(true, i);
			const lostPoint = QRUtil.getLostPoint(_this);
			if (i == 0 || minLostPoint > lostPoint) {
				minLostPoint = lostPoint;
				pattern = i;
			}
		}
		return pattern;
	};
	const setupTimingPattern = function() {
		for (let r = 8; r < _moduleCount - 8; r += 1) {
			if (_modules[r][6] != null) continue;
			_modules[r][6] = r % 2 == 0;
		}
		for (let c = 8; c < _moduleCount - 8; c += 1) {
			if (_modules[6][c] != null) continue;
			_modules[6][c] = c % 2 == 0;
		}
	};
	const setupPositionAdjustPattern = function() {
		const pos = QRUtil.getPatternPosition(_typeNumber);
		for (let i = 0; i < pos.length; i += 1) for (let j = 0; j < pos.length; j += 1) {
			const row = pos[i];
			const col = pos[j];
			if (_modules[row][col] != null) continue;
			for (let r = -2; r <= 2; r += 1) for (let c = -2; c <= 2; c += 1) if (r == -2 || r == 2 || c == -2 || c == 2 || r == 0 && c == 0) _modules[row + r][col + c] = true;
			else _modules[row + r][col + c] = false;
		}
	};
	const setupTypeNumber = function(test) {
		const bits = QRUtil.getBCHTypeNumber(_typeNumber);
		for (let i = 0; i < 18; i += 1) {
			const mod = !test && (bits >> i & 1) == 1;
			_modules[Math.floor(i / 3)][i % 3 + _moduleCount - 8 - 3] = mod;
		}
		for (let i = 0; i < 18; i += 1) {
			const mod = !test && (bits >> i & 1) == 1;
			_modules[i % 3 + _moduleCount - 8 - 3][Math.floor(i / 3)] = mod;
		}
	};
	const setupTypeInfo = function(test, maskPattern) {
		const data = _errorCorrectionLevel << 3 | maskPattern;
		const bits = QRUtil.getBCHTypeInfo(data);
		for (let i = 0; i < 15; i += 1) {
			const mod = !test && (bits >> i & 1) == 1;
			if (i < 6) _modules[i][8] = mod;
			else if (i < 8) _modules[i + 1][8] = mod;
			else _modules[_moduleCount - 15 + i][8] = mod;
		}
		for (let i = 0; i < 15; i += 1) {
			const mod = !test && (bits >> i & 1) == 1;
			if (i < 8) _modules[8][_moduleCount - i - 1] = mod;
			else if (i < 9) _modules[8][15 - i - 1 + 1] = mod;
			else _modules[8][15 - i - 1] = mod;
		}
		_modules[_moduleCount - 8][8] = !test;
	};
	const mapData = function(data, maskPattern) {
		let inc = -1;
		let row = _moduleCount - 1;
		let bitIndex = 7;
		let byteIndex = 0;
		const maskFunc = QRUtil.getMaskFunction(maskPattern);
		for (let col = _moduleCount - 1; col > 0; col -= 2) {
			if (col == 6) col -= 1;
			while (true) {
				for (let c = 0; c < 2; c += 1) if (_modules[row][col - c] == null) {
					let dark = false;
					if (byteIndex < data.length) dark = (data[byteIndex] >>> bitIndex & 1) == 1;
					if (maskFunc(row, col - c)) dark = !dark;
					_modules[row][col - c] = dark;
					bitIndex -= 1;
					if (bitIndex == -1) {
						byteIndex += 1;
						bitIndex = 7;
					}
				}
				row += inc;
				if (row < 0 || _moduleCount <= row) {
					row -= inc;
					inc = -inc;
					break;
				}
			}
		}
	};
	const createBytes = function(buffer, rsBlocks) {
		let offset = 0;
		let maxDcCount = 0;
		let maxEcCount = 0;
		const dcdata = new Array(rsBlocks.length);
		const ecdata = new Array(rsBlocks.length);
		for (let r = 0; r < rsBlocks.length; r += 1) {
			const dcCount = rsBlocks[r].dataCount;
			const ecCount = rsBlocks[r].totalCount - dcCount;
			maxDcCount = Math.max(maxDcCount, dcCount);
			maxEcCount = Math.max(maxEcCount, ecCount);
			dcdata[r] = new Array(dcCount);
			for (let i = 0; i < dcdata[r].length; i += 1) dcdata[r][i] = 255 & buffer.getBuffer()[i + offset];
			offset += dcCount;
			const rsPoly = QRUtil.getErrorCorrectPolynomial(ecCount);
			const modPoly = qrPolynomial(dcdata[r], rsPoly.getLength() - 1).mod(rsPoly);
			ecdata[r] = new Array(rsPoly.getLength() - 1);
			for (let i = 0; i < ecdata[r].length; i += 1) {
				const modIndex = i + modPoly.getLength() - ecdata[r].length;
				ecdata[r][i] = modIndex >= 0 ? modPoly.getAt(modIndex) : 0;
			}
		}
		let totalCodeCount = 0;
		for (let i = 0; i < rsBlocks.length; i += 1) totalCodeCount += rsBlocks[i].totalCount;
		const data = new Array(totalCodeCount);
		let index = 0;
		for (let i = 0; i < maxDcCount; i += 1) for (let r = 0; r < rsBlocks.length; r += 1) if (i < dcdata[r].length) {
			data[index] = dcdata[r][i];
			index += 1;
		}
		for (let i = 0; i < maxEcCount; i += 1) for (let r = 0; r < rsBlocks.length; r += 1) if (i < ecdata[r].length) {
			data[index] = ecdata[r][i];
			index += 1;
		}
		return data;
	};
	const createData = function(typeNumber, errorCorrectionLevel, dataList) {
		const rsBlocks = QRRSBlock.getRSBlocks(typeNumber, errorCorrectionLevel);
		const buffer = qrBitBuffer();
		for (let i = 0; i < dataList.length; i += 1) {
			const data = dataList[i];
			buffer.put(data.getMode(), 4);
			buffer.put(data.getLength(), QRUtil.getLengthInBits(data.getMode(), typeNumber));
			data.write(buffer);
		}
		let totalDataCount = 0;
		for (let i = 0; i < rsBlocks.length; i += 1) totalDataCount += rsBlocks[i].dataCount;
		if (buffer.getLengthInBits() > totalDataCount * 8) throw "code length overflow. (" + buffer.getLengthInBits() + ">" + totalDataCount * 8 + ")";
		if (buffer.getLengthInBits() + 4 <= totalDataCount * 8) buffer.put(0, 4);
		while (buffer.getLengthInBits() % 8 != 0) buffer.putBit(false);
		while (true) {
			if (buffer.getLengthInBits() >= totalDataCount * 8) break;
			buffer.put(PAD0, 8);
			if (buffer.getLengthInBits() >= totalDataCount * 8) break;
			buffer.put(PAD1, 8);
		}
		return createBytes(buffer, rsBlocks);
	};
	_this.addData = function(data, mode) {
		mode = mode || "Byte";
		let newData = null;
		switch (mode) {
			case "Numeric":
				newData = qrNumber(data);
				break;
			case "Alphanumeric":
				newData = qrAlphaNum(data);
				break;
			case "Byte":
				newData = qr8BitByte(data);
				break;
			case "Kanji":
				newData = qrKanji(data);
				break;
			default: throw "mode:" + mode;
		}
		_dataList.push(newData);
		_dataCache = null;
	};
	_this.isDark = function(row, col) {
		if (row < 0 || _moduleCount <= row || col < 0 || _moduleCount <= col) throw row + "," + col;
		return _modules[row][col];
	};
	_this.getModuleCount = function() {
		return _moduleCount;
	};
	_this.make = function() {
		if (_typeNumber < 1) {
			let typeNumber = 1;
			for (; typeNumber < 40; typeNumber++) {
				const rsBlocks = QRRSBlock.getRSBlocks(typeNumber, _errorCorrectionLevel);
				const buffer = qrBitBuffer();
				for (let i = 0; i < _dataList.length; i++) {
					const data = _dataList[i];
					buffer.put(data.getMode(), 4);
					buffer.put(data.getLength(), QRUtil.getLengthInBits(data.getMode(), typeNumber));
					data.write(buffer);
				}
				let totalDataCount = 0;
				for (let i = 0; i < rsBlocks.length; i++) totalDataCount += rsBlocks[i].dataCount;
				if (buffer.getLengthInBits() <= totalDataCount * 8) break;
			}
			_typeNumber = typeNumber;
		}
		makeImpl(false, getBestMaskPattern());
	};
	_this.createTableTag = function(cellSize, margin) {
		cellSize = cellSize || 2;
		margin = typeof margin == "undefined" ? cellSize * 4 : margin;
		let qrHtml = "";
		qrHtml += "<table style=\"";
		qrHtml += " border-width: 0px; border-style: none;";
		qrHtml += " border-collapse: collapse;";
		qrHtml += " padding: 0px; margin: " + margin + "px;";
		qrHtml += "\">";
		qrHtml += "<tbody>";
		for (let r = 0; r < _this.getModuleCount(); r += 1) {
			qrHtml += "<tr>";
			for (let c = 0; c < _this.getModuleCount(); c += 1) {
				qrHtml += "<td style=\"";
				qrHtml += " border-width: 0px; border-style: none;";
				qrHtml += " border-collapse: collapse;";
				qrHtml += " padding: 0px; margin: 0px;";
				qrHtml += " width: " + cellSize + "px;";
				qrHtml += " height: " + cellSize + "px;";
				qrHtml += " background-color: ";
				qrHtml += _this.isDark(r, c) ? "#000000" : "#ffffff";
				qrHtml += ";";
				qrHtml += "\"/>";
			}
			qrHtml += "</tr>";
		}
		qrHtml += "</tbody>";
		qrHtml += "</table>";
		return qrHtml;
	};
	_this.createSvgTag = function(cellSize, margin, alt, title) {
		let opts = {};
		if (typeof arguments[0] == "object") {
			opts = arguments[0];
			cellSize = opts.cellSize;
			margin = opts.margin;
			alt = opts.alt;
			title = opts.title;
		}
		cellSize = cellSize || 2;
		margin = typeof margin == "undefined" ? cellSize * 4 : margin;
		alt = typeof alt === "string" ? { text: alt } : alt || {};
		alt.text = alt.text || null;
		alt.id = alt.text ? alt.id || "qrcode-description" : null;
		title = typeof title === "string" ? { text: title } : title || {};
		title.text = title.text || null;
		title.id = title.text ? title.id || "qrcode-title" : null;
		const size = _this.getModuleCount() * cellSize + margin * 2;
		let c, mc, r, mr, qrSvg = "", rect;
		rect = "l" + cellSize + ",0 0," + cellSize + " -" + cellSize + ",0 0,-" + cellSize + "z ";
		qrSvg += "<svg version=\"1.1\" xmlns=\"http://www.w3.org/2000/svg\"";
		qrSvg += !opts.scalable ? " width=\"" + size + "px\" height=\"" + size + "px\"" : "";
		qrSvg += " viewBox=\"0 0 " + size + " " + size + "\" ";
		qrSvg += " preserveAspectRatio=\"xMinYMin meet\"";
		qrSvg += title.text || alt.text ? " role=\"img\" aria-labelledby=\"" + escapeXml([title.id, alt.id].join(" ").trim()) + "\"" : "";
		qrSvg += ">";
		qrSvg += title.text ? "<title id=\"" + escapeXml(title.id) + "\">" + escapeXml(title.text) + "</title>" : "";
		qrSvg += alt.text ? "<description id=\"" + escapeXml(alt.id) + "\">" + escapeXml(alt.text) + "</description>" : "";
		qrSvg += "<rect width=\"100%\" height=\"100%\" fill=\"white\" cx=\"0\" cy=\"0\"/>";
		qrSvg += "<path d=\"";
		for (r = 0; r < _this.getModuleCount(); r += 1) {
			mr = r * cellSize + margin;
			for (c = 0; c < _this.getModuleCount(); c += 1) if (_this.isDark(r, c)) {
				mc = c * cellSize + margin;
				qrSvg += "M" + mc + "," + mr + rect;
			}
		}
		qrSvg += "\" stroke=\"transparent\" fill=\"black\"/>";
		qrSvg += "</svg>";
		return qrSvg;
	};
	_this.createDataURL = function(cellSize, margin) {
		cellSize = cellSize || 2;
		margin = typeof margin == "undefined" ? cellSize * 4 : margin;
		const size = _this.getModuleCount() * cellSize + margin * 2;
		const min = margin;
		const max = size - margin;
		return createDataURL(size, size, function(x, y) {
			if (min <= x && x < max && min <= y && y < max) {
				const c = Math.floor((x - min) / cellSize);
				const r = Math.floor((y - min) / cellSize);
				return _this.isDark(r, c) ? 0 : 1;
			} else return 1;
		});
	};
	_this.createImgTag = function(cellSize, margin, alt) {
		cellSize = cellSize || 2;
		margin = typeof margin == "undefined" ? cellSize * 4 : margin;
		const size = _this.getModuleCount() * cellSize + margin * 2;
		let img = "";
		img += "<img";
		img += " src=\"";
		img += _this.createDataURL(cellSize, margin);
		img += "\"";
		img += " width=\"";
		img += size;
		img += "\"";
		img += " height=\"";
		img += size;
		img += "\"";
		if (alt) {
			img += " alt=\"";
			img += escapeXml(alt);
			img += "\"";
		}
		img += "/>";
		return img;
	};
	const escapeXml = function(s) {
		let escaped = "";
		for (let i = 0; i < s.length; i += 1) {
			const c = s.charAt(i);
			switch (c) {
				case "<":
					escaped += "&lt;";
					break;
				case ">":
					escaped += "&gt;";
					break;
				case "&":
					escaped += "&amp;";
					break;
				case "\"":
					escaped += "&quot;";
					break;
				default: escaped += c;
			}
		}
		return escaped;
	};
	const _createHalfASCII = function(margin) {
		const cellSize = 1;
		margin = typeof margin == "undefined" ? 2 : margin;
		const size = _this.getModuleCount() * cellSize + margin * 2;
		const min = margin;
		const max = size - margin;
		let y, x, r1, r2, p;
		const blocks = {
			"██": "█",
			"█ ": "▀",
			" █": "▄",
			"  ": " "
		};
		const blocksLastLineNoMargin = {
			"██": "▀",
			"█ ": "▀",
			" █": " ",
			"  ": " "
		};
		let ascii = "";
		for (y = 0; y < size; y += 2) {
			r1 = Math.floor((y - min) / cellSize);
			r2 = Math.floor((y + 1 - min) / cellSize);
			for (x = 0; x < size; x += 1) {
				p = "█";
				if (min <= x && x < max && min <= y && y < max && _this.isDark(r1, Math.floor((x - min) / cellSize))) p = " ";
				if (min <= x && x < max && min <= y + 1 && y + 1 < max && _this.isDark(r2, Math.floor((x - min) / cellSize))) p += " ";
				else p += "█";
				ascii += margin < 1 && y + 1 >= max ? blocksLastLineNoMargin[p] : blocks[p];
			}
			ascii += "\n";
		}
		if (size % 2 && margin > 0) return ascii.substring(0, ascii.length - size - 1) + Array(size + 1).join("▀");
		return ascii.substring(0, ascii.length - 1);
	};
	_this.createASCII = function(cellSize, margin) {
		cellSize = cellSize || 1;
		if (cellSize < 2) return _createHalfASCII(margin);
		cellSize -= 1;
		margin = typeof margin == "undefined" ? cellSize * 2 : margin;
		const size = _this.getModuleCount() * cellSize + margin * 2;
		const min = margin;
		const max = size - margin;
		let y, x, r, p;
		const white = Array(cellSize + 1).join("██");
		const black = Array(cellSize + 1).join("  ");
		let ascii = "";
		let line = "";
		for (y = 0; y < size; y += 1) {
			r = Math.floor((y - min) / cellSize);
			line = "";
			for (x = 0; x < size; x += 1) {
				p = 1;
				if (min <= x && x < max && min <= y && y < max && _this.isDark(r, Math.floor((x - min) / cellSize))) p = 0;
				line += p ? white : black;
			}
			for (r = 0; r < cellSize; r += 1) ascii += line + "\n";
		}
		return ascii.substring(0, ascii.length - 1);
	};
	_this.renderTo2dContext = function(context, cellSize) {
		cellSize = cellSize || 2;
		const length = _this.getModuleCount();
		for (let row = 0; row < length; row++) for (let col = 0; col < length; col++) {
			context.fillStyle = _this.isDark(row, col) ? "black" : "white";
			context.fillRect(col * cellSize, row * cellSize, cellSize, cellSize);
		}
	};
	return _this;
};
qrcode.stringToBytes = function(s) {
	const bytes = [];
	for (let i = 0; i < s.length; i += 1) {
		const c = s.charCodeAt(i);
		bytes.push(c & 255);
	}
	return bytes;
};
/**
* @param unicodeData base64 string of byte array.
* [16bit Unicode],[16bit Bytes], ...
* @param numChars
*/
qrcode.createStringToBytes = function(unicodeData, numChars) {
	const unicodeMap = function() {
		const bin = base64DecodeInputStream(unicodeData);
		const read = function() {
			const b = bin.read();
			if (b == -1) throw "eof";
			return b;
		};
		let count = 0;
		const unicodeMap = {};
		while (true) {
			const b0 = bin.read();
			if (b0 == -1) break;
			const b1 = read();
			const b2 = read();
			const b3 = read();
			const k = String.fromCharCode(b0 << 8 | b1);
			unicodeMap[k] = b2 << 8 | b3;
			count += 1;
		}
		if (count != numChars) throw count + " != " + numChars;
		return unicodeMap;
	}();
	const unknownChar = "?".charCodeAt(0);
	return function(s) {
		const bytes = [];
		for (let i = 0; i < s.length; i += 1) {
			const c = s.charCodeAt(i);
			if (c < 128) bytes.push(c);
			else {
				const b = unicodeMap[s.charAt(i)];
				if (typeof b == "number") {
					if ((b & 255) == b) bytes.push(b);
					else {
						bytes.push(b >>> 8);
						bytes.push(b & 255);
					}
				} else bytes.push(unknownChar);
			}
		}
		return bytes;
	};
};
const QRMode = {
	MODE_NUMBER: 1,
	MODE_ALPHA_NUM: 2,
	MODE_8BIT_BYTE: 4,
	MODE_KANJI: 8
};
const QRErrorCorrectionLevel = {
	L: 1,
	M: 0,
	Q: 3,
	H: 2
};
const QRMaskPattern = {
	PATTERN000: 0,
	PATTERN001: 1,
	PATTERN010: 2,
	PATTERN011: 3,
	PATTERN100: 4,
	PATTERN101: 5,
	PATTERN110: 6,
	PATTERN111: 7
};
const QRUtil = function() {
	const PATTERN_POSITION_TABLE = [
		[],
		[6, 18],
		[6, 22],
		[6, 26],
		[6, 30],
		[6, 34],
		[
			6,
			22,
			38
		],
		[
			6,
			24,
			42
		],
		[
			6,
			26,
			46
		],
		[
			6,
			28,
			50
		],
		[
			6,
			30,
			54
		],
		[
			6,
			32,
			58
		],
		[
			6,
			34,
			62
		],
		[
			6,
			26,
			46,
			66
		],
		[
			6,
			26,
			48,
			70
		],
		[
			6,
			26,
			50,
			74
		],
		[
			6,
			30,
			54,
			78
		],
		[
			6,
			30,
			56,
			82
		],
		[
			6,
			30,
			58,
			86
		],
		[
			6,
			34,
			62,
			90
		],
		[
			6,
			28,
			50,
			72,
			94
		],
		[
			6,
			26,
			50,
			74,
			98
		],
		[
			6,
			30,
			54,
			78,
			102
		],
		[
			6,
			28,
			54,
			80,
			106
		],
		[
			6,
			32,
			58,
			84,
			110
		],
		[
			6,
			30,
			58,
			86,
			114
		],
		[
			6,
			34,
			62,
			90,
			118
		],
		[
			6,
			26,
			50,
			74,
			98,
			122
		],
		[
			6,
			30,
			54,
			78,
			102,
			126
		],
		[
			6,
			26,
			52,
			78,
			104,
			130
		],
		[
			6,
			30,
			56,
			82,
			108,
			134
		],
		[
			6,
			34,
			60,
			86,
			112,
			138
		],
		[
			6,
			30,
			58,
			86,
			114,
			142
		],
		[
			6,
			34,
			62,
			90,
			118,
			146
		],
		[
			6,
			30,
			54,
			78,
			102,
			126,
			150
		],
		[
			6,
			24,
			50,
			76,
			102,
			128,
			154
		],
		[
			6,
			28,
			54,
			80,
			106,
			132,
			158
		],
		[
			6,
			32,
			58,
			84,
			110,
			136,
			162
		],
		[
			6,
			26,
			54,
			82,
			110,
			138,
			166
		],
		[
			6,
			30,
			58,
			86,
			114,
			142,
			170
		]
	];
	const G15 = 1335;
	const G18 = 7973;
	const G15_MASK = 21522;
	const _this = {};
	const getBCHDigit = function(data) {
		let digit = 0;
		while (data != 0) {
			digit += 1;
			data >>>= 1;
		}
		return digit;
	};
	_this.getBCHTypeInfo = function(data) {
		let d = data << 10;
		while (getBCHDigit(d) - getBCHDigit(G15) >= 0) d ^= G15 << getBCHDigit(d) - getBCHDigit(G15);
		return (data << 10 | d) ^ G15_MASK;
	};
	_this.getBCHTypeNumber = function(data) {
		let d = data << 12;
		while (getBCHDigit(d) - getBCHDigit(G18) >= 0) d ^= G18 << getBCHDigit(d) - getBCHDigit(G18);
		return data << 12 | d;
	};
	_this.getPatternPosition = function(typeNumber) {
		return PATTERN_POSITION_TABLE[typeNumber - 1];
	};
	_this.getMaskFunction = function(maskPattern) {
		switch (maskPattern) {
			case QRMaskPattern.PATTERN000: return function(i, j) {
				return (i + j) % 2 == 0;
			};
			case QRMaskPattern.PATTERN001: return function(i, j) {
				return i % 2 == 0;
			};
			case QRMaskPattern.PATTERN010: return function(i, j) {
				return j % 3 == 0;
			};
			case QRMaskPattern.PATTERN011: return function(i, j) {
				return (i + j) % 3 == 0;
			};
			case QRMaskPattern.PATTERN100: return function(i, j) {
				return (Math.floor(i / 2) + Math.floor(j / 3)) % 2 == 0;
			};
			case QRMaskPattern.PATTERN101: return function(i, j) {
				return i * j % 2 + i * j % 3 == 0;
			};
			case QRMaskPattern.PATTERN110: return function(i, j) {
				return (i * j % 2 + i * j % 3) % 2 == 0;
			};
			case QRMaskPattern.PATTERN111: return function(i, j) {
				return (i * j % 3 + (i + j) % 2) % 2 == 0;
			};
			default: throw "bad maskPattern:" + maskPattern;
		}
	};
	_this.getErrorCorrectPolynomial = function(errorCorrectLength) {
		let a = qrPolynomial([1], 0);
		for (let i = 0; i < errorCorrectLength; i += 1) a = a.multiply(qrPolynomial([1, QRMath.gexp(i)], 0));
		return a;
	};
	_this.getLengthInBits = function(mode, type) {
		if (1 <= type && type < 10) switch (mode) {
			case QRMode.MODE_NUMBER: return 10;
			case QRMode.MODE_ALPHA_NUM: return 9;
			case QRMode.MODE_8BIT_BYTE: return 8;
			case QRMode.MODE_KANJI: return 8;
			default: throw "mode:" + mode;
		}
		else if (type < 27) switch (mode) {
			case QRMode.MODE_NUMBER: return 12;
			case QRMode.MODE_ALPHA_NUM: return 11;
			case QRMode.MODE_8BIT_BYTE: return 16;
			case QRMode.MODE_KANJI: return 10;
			default: throw "mode:" + mode;
		}
		else if (type < 41) switch (mode) {
			case QRMode.MODE_NUMBER: return 14;
			case QRMode.MODE_ALPHA_NUM: return 13;
			case QRMode.MODE_8BIT_BYTE: return 16;
			case QRMode.MODE_KANJI: return 12;
			default: throw "mode:" + mode;
		}
		else throw "type:" + type;
	};
	_this.getLostPoint = function(qrcode) {
		const moduleCount = qrcode.getModuleCount();
		let lostPoint = 0;
		for (let row = 0; row < moduleCount; row += 1) for (let col = 0; col < moduleCount; col += 1) {
			let sameCount = 0;
			const dark = qrcode.isDark(row, col);
			for (let r = -1; r <= 1; r += 1) {
				if (row + r < 0 || moduleCount <= row + r) continue;
				for (let c = -1; c <= 1; c += 1) {
					if (col + c < 0 || moduleCount <= col + c) continue;
					if (r == 0 && c == 0) continue;
					if (dark == qrcode.isDark(row + r, col + c)) sameCount += 1;
				}
			}
			if (sameCount > 5) lostPoint += 3 + sameCount - 5;
		}
		for (let row = 0; row < moduleCount - 1; row += 1) for (let col = 0; col < moduleCount - 1; col += 1) {
			let count = 0;
			if (qrcode.isDark(row, col)) count += 1;
			if (qrcode.isDark(row + 1, col)) count += 1;
			if (qrcode.isDark(row, col + 1)) count += 1;
			if (qrcode.isDark(row + 1, col + 1)) count += 1;
			if (count == 0 || count == 4) lostPoint += 3;
		}
		for (let row = 0; row < moduleCount; row += 1) for (let col = 0; col < moduleCount - 6; col += 1) if (qrcode.isDark(row, col) && !qrcode.isDark(row, col + 1) && qrcode.isDark(row, col + 2) && qrcode.isDark(row, col + 3) && qrcode.isDark(row, col + 4) && !qrcode.isDark(row, col + 5) && qrcode.isDark(row, col + 6)) lostPoint += 40;
		for (let col = 0; col < moduleCount; col += 1) for (let row = 0; row < moduleCount - 6; row += 1) if (qrcode.isDark(row, col) && !qrcode.isDark(row + 1, col) && qrcode.isDark(row + 2, col) && qrcode.isDark(row + 3, col) && qrcode.isDark(row + 4, col) && !qrcode.isDark(row + 5, col) && qrcode.isDark(row + 6, col)) lostPoint += 40;
		let darkCount = 0;
		for (let col = 0; col < moduleCount; col += 1) for (let row = 0; row < moduleCount; row += 1) if (qrcode.isDark(row, col)) darkCount += 1;
		const ratio = Math.abs(100 * darkCount / moduleCount / moduleCount - 50) / 5;
		lostPoint += ratio * 10;
		return lostPoint;
	};
	return _this;
}();
const QRMath = function() {
	const EXP_TABLE = new Array(256);
	const LOG_TABLE = new Array(256);
	for (let i = 0; i < 8; i += 1) EXP_TABLE[i] = 1 << i;
	for (let i = 8; i < 256; i += 1) EXP_TABLE[i] = EXP_TABLE[i - 4] ^ EXP_TABLE[i - 5] ^ EXP_TABLE[i - 6] ^ EXP_TABLE[i - 8];
	for (let i = 0; i < 255; i += 1) LOG_TABLE[EXP_TABLE[i]] = i;
	const _this = {};
	_this.glog = function(n) {
		if (n < 1) throw "glog(" + n + ")";
		return LOG_TABLE[n];
	};
	_this.gexp = function(n) {
		while (n < 0) n += 255;
		while (n >= 256) n -= 255;
		return EXP_TABLE[n];
	};
	return _this;
}();
const qrPolynomial = function(num, shift) {
	if (typeof num.length == "undefined") throw num.length + "/" + shift;
	const _num = function() {
		let offset = 0;
		while (offset < num.length && num[offset] == 0) offset += 1;
		const _num = new Array(num.length - offset + shift);
		for (let i = 0; i < num.length - offset; i += 1) _num[i] = num[i + offset];
		return _num;
	}();
	const _this = {};
	_this.getAt = function(index) {
		return _num[index];
	};
	_this.getLength = function() {
		return _num.length;
	};
	_this.multiply = function(e) {
		const num = new Array(_this.getLength() + e.getLength() - 1);
		for (let i = 0; i < _this.getLength(); i += 1) for (let j = 0; j < e.getLength(); j += 1) num[i + j] ^= QRMath.gexp(QRMath.glog(_this.getAt(i)) + QRMath.glog(e.getAt(j)));
		return qrPolynomial(num, 0);
	};
	_this.mod = function(e) {
		if (_this.getLength() - e.getLength() < 0) return _this;
		const ratio = QRMath.glog(_this.getAt(0)) - QRMath.glog(e.getAt(0));
		const num = new Array(_this.getLength());
		for (let i = 0; i < _this.getLength(); i += 1) num[i] = _this.getAt(i);
		for (let i = 0; i < e.getLength(); i += 1) num[i] ^= QRMath.gexp(QRMath.glog(e.getAt(i)) + ratio);
		return qrPolynomial(num, 0).mod(e);
	};
	return _this;
};
const QRRSBlock = function() {
	const RS_BLOCK_TABLE = [
		[
			1,
			26,
			19
		],
		[
			1,
			26,
			16
		],
		[
			1,
			26,
			13
		],
		[
			1,
			26,
			9
		],
		[
			1,
			44,
			34
		],
		[
			1,
			44,
			28
		],
		[
			1,
			44,
			22
		],
		[
			1,
			44,
			16
		],
		[
			1,
			70,
			55
		],
		[
			1,
			70,
			44
		],
		[
			2,
			35,
			17
		],
		[
			2,
			35,
			13
		],
		[
			1,
			100,
			80
		],
		[
			2,
			50,
			32
		],
		[
			2,
			50,
			24
		],
		[
			4,
			25,
			9
		],
		[
			1,
			134,
			108
		],
		[
			2,
			67,
			43
		],
		[
			2,
			33,
			15,
			2,
			34,
			16
		],
		[
			2,
			33,
			11,
			2,
			34,
			12
		],
		[
			2,
			86,
			68
		],
		[
			4,
			43,
			27
		],
		[
			4,
			43,
			19
		],
		[
			4,
			43,
			15
		],
		[
			2,
			98,
			78
		],
		[
			4,
			49,
			31
		],
		[
			2,
			32,
			14,
			4,
			33,
			15
		],
		[
			4,
			39,
			13,
			1,
			40,
			14
		],
		[
			2,
			121,
			97
		],
		[
			2,
			60,
			38,
			2,
			61,
			39
		],
		[
			4,
			40,
			18,
			2,
			41,
			19
		],
		[
			4,
			40,
			14,
			2,
			41,
			15
		],
		[
			2,
			146,
			116
		],
		[
			3,
			58,
			36,
			2,
			59,
			37
		],
		[
			4,
			36,
			16,
			4,
			37,
			17
		],
		[
			4,
			36,
			12,
			4,
			37,
			13
		],
		[
			2,
			86,
			68,
			2,
			87,
			69
		],
		[
			4,
			69,
			43,
			1,
			70,
			44
		],
		[
			6,
			43,
			19,
			2,
			44,
			20
		],
		[
			6,
			43,
			15,
			2,
			44,
			16
		],
		[
			4,
			101,
			81
		],
		[
			1,
			80,
			50,
			4,
			81,
			51
		],
		[
			4,
			50,
			22,
			4,
			51,
			23
		],
		[
			3,
			36,
			12,
			8,
			37,
			13
		],
		[
			2,
			116,
			92,
			2,
			117,
			93
		],
		[
			6,
			58,
			36,
			2,
			59,
			37
		],
		[
			4,
			46,
			20,
			6,
			47,
			21
		],
		[
			7,
			42,
			14,
			4,
			43,
			15
		],
		[
			4,
			133,
			107
		],
		[
			8,
			59,
			37,
			1,
			60,
			38
		],
		[
			8,
			44,
			20,
			4,
			45,
			21
		],
		[
			12,
			33,
			11,
			4,
			34,
			12
		],
		[
			3,
			145,
			115,
			1,
			146,
			116
		],
		[
			4,
			64,
			40,
			5,
			65,
			41
		],
		[
			11,
			36,
			16,
			5,
			37,
			17
		],
		[
			11,
			36,
			12,
			5,
			37,
			13
		],
		[
			5,
			109,
			87,
			1,
			110,
			88
		],
		[
			5,
			65,
			41,
			5,
			66,
			42
		],
		[
			5,
			54,
			24,
			7,
			55,
			25
		],
		[
			11,
			36,
			12,
			7,
			37,
			13
		],
		[
			5,
			122,
			98,
			1,
			123,
			99
		],
		[
			7,
			73,
			45,
			3,
			74,
			46
		],
		[
			15,
			43,
			19,
			2,
			44,
			20
		],
		[
			3,
			45,
			15,
			13,
			46,
			16
		],
		[
			1,
			135,
			107,
			5,
			136,
			108
		],
		[
			10,
			74,
			46,
			1,
			75,
			47
		],
		[
			1,
			50,
			22,
			15,
			51,
			23
		],
		[
			2,
			42,
			14,
			17,
			43,
			15
		],
		[
			5,
			150,
			120,
			1,
			151,
			121
		],
		[
			9,
			69,
			43,
			4,
			70,
			44
		],
		[
			17,
			50,
			22,
			1,
			51,
			23
		],
		[
			2,
			42,
			14,
			19,
			43,
			15
		],
		[
			3,
			141,
			113,
			4,
			142,
			114
		],
		[
			3,
			70,
			44,
			11,
			71,
			45
		],
		[
			17,
			47,
			21,
			4,
			48,
			22
		],
		[
			9,
			39,
			13,
			16,
			40,
			14
		],
		[
			3,
			135,
			107,
			5,
			136,
			108
		],
		[
			3,
			67,
			41,
			13,
			68,
			42
		],
		[
			15,
			54,
			24,
			5,
			55,
			25
		],
		[
			15,
			43,
			15,
			10,
			44,
			16
		],
		[
			4,
			144,
			116,
			4,
			145,
			117
		],
		[
			17,
			68,
			42
		],
		[
			17,
			50,
			22,
			6,
			51,
			23
		],
		[
			19,
			46,
			16,
			6,
			47,
			17
		],
		[
			2,
			139,
			111,
			7,
			140,
			112
		],
		[
			17,
			74,
			46
		],
		[
			7,
			54,
			24,
			16,
			55,
			25
		],
		[
			34,
			37,
			13
		],
		[
			4,
			151,
			121,
			5,
			152,
			122
		],
		[
			4,
			75,
			47,
			14,
			76,
			48
		],
		[
			11,
			54,
			24,
			14,
			55,
			25
		],
		[
			16,
			45,
			15,
			14,
			46,
			16
		],
		[
			6,
			147,
			117,
			4,
			148,
			118
		],
		[
			6,
			73,
			45,
			14,
			74,
			46
		],
		[
			11,
			54,
			24,
			16,
			55,
			25
		],
		[
			30,
			46,
			16,
			2,
			47,
			17
		],
		[
			8,
			132,
			106,
			4,
			133,
			107
		],
		[
			8,
			75,
			47,
			13,
			76,
			48
		],
		[
			7,
			54,
			24,
			22,
			55,
			25
		],
		[
			22,
			45,
			15,
			13,
			46,
			16
		],
		[
			10,
			142,
			114,
			2,
			143,
			115
		],
		[
			19,
			74,
			46,
			4,
			75,
			47
		],
		[
			28,
			50,
			22,
			6,
			51,
			23
		],
		[
			33,
			46,
			16,
			4,
			47,
			17
		],
		[
			8,
			152,
			122,
			4,
			153,
			123
		],
		[
			22,
			73,
			45,
			3,
			74,
			46
		],
		[
			8,
			53,
			23,
			26,
			54,
			24
		],
		[
			12,
			45,
			15,
			28,
			46,
			16
		],
		[
			3,
			147,
			117,
			10,
			148,
			118
		],
		[
			3,
			73,
			45,
			23,
			74,
			46
		],
		[
			4,
			54,
			24,
			31,
			55,
			25
		],
		[
			11,
			45,
			15,
			31,
			46,
			16
		],
		[
			7,
			146,
			116,
			7,
			147,
			117
		],
		[
			21,
			73,
			45,
			7,
			74,
			46
		],
		[
			1,
			53,
			23,
			37,
			54,
			24
		],
		[
			19,
			45,
			15,
			26,
			46,
			16
		],
		[
			5,
			145,
			115,
			10,
			146,
			116
		],
		[
			19,
			75,
			47,
			10,
			76,
			48
		],
		[
			15,
			54,
			24,
			25,
			55,
			25
		],
		[
			23,
			45,
			15,
			25,
			46,
			16
		],
		[
			13,
			145,
			115,
			3,
			146,
			116
		],
		[
			2,
			74,
			46,
			29,
			75,
			47
		],
		[
			42,
			54,
			24,
			1,
			55,
			25
		],
		[
			23,
			45,
			15,
			28,
			46,
			16
		],
		[
			17,
			145,
			115
		],
		[
			10,
			74,
			46,
			23,
			75,
			47
		],
		[
			10,
			54,
			24,
			35,
			55,
			25
		],
		[
			19,
			45,
			15,
			35,
			46,
			16
		],
		[
			17,
			145,
			115,
			1,
			146,
			116
		],
		[
			14,
			74,
			46,
			21,
			75,
			47
		],
		[
			29,
			54,
			24,
			19,
			55,
			25
		],
		[
			11,
			45,
			15,
			46,
			46,
			16
		],
		[
			13,
			145,
			115,
			6,
			146,
			116
		],
		[
			14,
			74,
			46,
			23,
			75,
			47
		],
		[
			44,
			54,
			24,
			7,
			55,
			25
		],
		[
			59,
			46,
			16,
			1,
			47,
			17
		],
		[
			12,
			151,
			121,
			7,
			152,
			122
		],
		[
			12,
			75,
			47,
			26,
			76,
			48
		],
		[
			39,
			54,
			24,
			14,
			55,
			25
		],
		[
			22,
			45,
			15,
			41,
			46,
			16
		],
		[
			6,
			151,
			121,
			14,
			152,
			122
		],
		[
			6,
			75,
			47,
			34,
			76,
			48
		],
		[
			46,
			54,
			24,
			10,
			55,
			25
		],
		[
			2,
			45,
			15,
			64,
			46,
			16
		],
		[
			17,
			152,
			122,
			4,
			153,
			123
		],
		[
			29,
			74,
			46,
			14,
			75,
			47
		],
		[
			49,
			54,
			24,
			10,
			55,
			25
		],
		[
			24,
			45,
			15,
			46,
			46,
			16
		],
		[
			4,
			152,
			122,
			18,
			153,
			123
		],
		[
			13,
			74,
			46,
			32,
			75,
			47
		],
		[
			48,
			54,
			24,
			14,
			55,
			25
		],
		[
			42,
			45,
			15,
			32,
			46,
			16
		],
		[
			20,
			147,
			117,
			4,
			148,
			118
		],
		[
			40,
			75,
			47,
			7,
			76,
			48
		],
		[
			43,
			54,
			24,
			22,
			55,
			25
		],
		[
			10,
			45,
			15,
			67,
			46,
			16
		],
		[
			19,
			148,
			118,
			6,
			149,
			119
		],
		[
			18,
			75,
			47,
			31,
			76,
			48
		],
		[
			34,
			54,
			24,
			34,
			55,
			25
		],
		[
			20,
			45,
			15,
			61,
			46,
			16
		]
	];
	const qrRSBlock = function(totalCount, dataCount) {
		const _this = {};
		_this.totalCount = totalCount;
		_this.dataCount = dataCount;
		return _this;
	};
	const _this = {};
	const getRsBlockTable = function(typeNumber, errorCorrectionLevel) {
		switch (errorCorrectionLevel) {
			case QRErrorCorrectionLevel.L: return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 0];
			case QRErrorCorrectionLevel.M: return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 1];
			case QRErrorCorrectionLevel.Q: return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 2];
			case QRErrorCorrectionLevel.H: return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 3];
			default: return;
		}
	};
	_this.getRSBlocks = function(typeNumber, errorCorrectionLevel) {
		const rsBlock = getRsBlockTable(typeNumber, errorCorrectionLevel);
		if (typeof rsBlock == "undefined") throw "bad rs block @ typeNumber:" + typeNumber + "/errorCorrectionLevel:" + errorCorrectionLevel;
		const length = rsBlock.length / 3;
		const list = [];
		for (let i = 0; i < length; i += 1) {
			const count = rsBlock[i * 3 + 0];
			const totalCount = rsBlock[i * 3 + 1];
			const dataCount = rsBlock[i * 3 + 2];
			for (let j = 0; j < count; j += 1) list.push(qrRSBlock(totalCount, dataCount));
		}
		return list;
	};
	return _this;
}();
const qrBitBuffer = function() {
	const _buffer = [];
	let _length = 0;
	const _this = {};
	_this.getBuffer = function() {
		return _buffer;
	};
	_this.getAt = function(index) {
		const bufIndex = Math.floor(index / 8);
		return (_buffer[bufIndex] >>> 7 - index % 8 & 1) == 1;
	};
	_this.put = function(num, length) {
		for (let i = 0; i < length; i += 1) _this.putBit((num >>> length - i - 1 & 1) == 1);
	};
	_this.getLengthInBits = function() {
		return _length;
	};
	_this.putBit = function(bit) {
		const bufIndex = Math.floor(_length / 8);
		if (_buffer.length <= bufIndex) _buffer.push(0);
		if (bit) _buffer[bufIndex] |= 128 >>> _length % 8;
		_length += 1;
	};
	return _this;
};
const qrNumber = function(data) {
	const _mode = QRMode.MODE_NUMBER;
	const _data = data;
	const _this = {};
	_this.getMode = function() {
		return _mode;
	};
	_this.getLength = function(buffer) {
		return _data.length;
	};
	_this.write = function(buffer) {
		const data = _data;
		let i = 0;
		while (i + 2 < data.length) {
			buffer.put(strToNum(data.substring(i, i + 3)), 10);
			i += 3;
		}
		if (i < data.length) {
			if (data.length - i == 1) buffer.put(strToNum(data.substring(i, i + 1)), 4);
			else if (data.length - i == 2) buffer.put(strToNum(data.substring(i, i + 2)), 7);
		}
	};
	const strToNum = function(s) {
		let num = 0;
		for (let i = 0; i < s.length; i += 1) num = num * 10 + chatToNum(s.charAt(i));
		return num;
	};
	const chatToNum = function(c) {
		if ("0" <= c && c <= "9") return c.charCodeAt(0) - "0".charCodeAt(0);
		throw "illegal char :" + c;
	};
	return _this;
};
const qrAlphaNum = function(data) {
	const _mode = QRMode.MODE_ALPHA_NUM;
	const _data = data;
	const _this = {};
	_this.getMode = function() {
		return _mode;
	};
	_this.getLength = function(buffer) {
		return _data.length;
	};
	_this.write = function(buffer) {
		const s = _data;
		let i = 0;
		while (i + 1 < s.length) {
			buffer.put(getCode(s.charAt(i)) * 45 + getCode(s.charAt(i + 1)), 11);
			i += 2;
		}
		if (i < s.length) buffer.put(getCode(s.charAt(i)), 6);
	};
	const getCode = function(c) {
		if ("0" <= c && c <= "9") return c.charCodeAt(0) - "0".charCodeAt(0);
		else if ("A" <= c && c <= "Z") return c.charCodeAt(0) - "A".charCodeAt(0) + 10;
		else switch (c) {
			case " ": return 36;
			case "$": return 37;
			case "%": return 38;
			case "*": return 39;
			case "+": return 40;
			case "-": return 41;
			case ".": return 42;
			case "/": return 43;
			case ":": return 44;
			default: throw "illegal char :" + c;
		}
	};
	return _this;
};
const qr8BitByte = function(data) {
	const _mode = QRMode.MODE_8BIT_BYTE;
	const _bytes = qrcode.stringToBytes(data);
	const _this = {};
	_this.getMode = function() {
		return _mode;
	};
	_this.getLength = function(buffer) {
		return _bytes.length;
	};
	_this.write = function(buffer) {
		for (let i = 0; i < _bytes.length; i += 1) buffer.put(_bytes[i], 8);
	};
	return _this;
};
const qrKanji = function(data) {
	const _mode = QRMode.MODE_KANJI;
	const stringToBytes = qrcode.stringToBytes;
	(function(c, code) {
		const test = stringToBytes(c);
		if (test.length != 2 || (test[0] << 8 | test[1]) != code) throw "sjis not supported.";
	})("友", 38726);
	const _bytes = stringToBytes(data);
	const _this = {};
	_this.getMode = function() {
		return _mode;
	};
	_this.getLength = function(buffer) {
		return ~~(_bytes.length / 2);
	};
	_this.write = function(buffer) {
		const data = _bytes;
		let i = 0;
		while (i + 1 < data.length) {
			let c = (255 & data[i]) << 8 | 255 & data[i + 1];
			if (33088 <= c && c <= 40956) c -= 33088;
			else if (57408 <= c && c <= 60351) c -= 49472;
			else throw "illegal char at " + (i + 1) + "/" + c;
			c = (c >>> 8 & 255) * 192 + (c & 255);
			buffer.put(c, 13);
			i += 2;
		}
		if (i < data.length) throw "illegal char at " + (i + 1);
	};
	return _this;
};
const byteArrayOutputStream = function() {
	const _bytes = [];
	const _this = {};
	_this.writeByte = function(b) {
		_bytes.push(b & 255);
	};
	_this.writeShort = function(i) {
		_this.writeByte(i);
		_this.writeByte(i >>> 8);
	};
	_this.writeBytes = function(b, off, len) {
		off = off || 0;
		len = len || b.length;
		for (let i = 0; i < len; i += 1) _this.writeByte(b[i + off]);
	};
	_this.writeString = function(s) {
		for (let i = 0; i < s.length; i += 1) _this.writeByte(s.charCodeAt(i));
	};
	_this.toByteArray = function() {
		return _bytes;
	};
	_this.toString = function() {
		let s = "";
		s += "[";
		for (let i = 0; i < _bytes.length; i += 1) {
			if (i > 0) s += ",";
			s += _bytes[i];
		}
		s += "]";
		return s;
	};
	return _this;
};
const base64EncodeOutputStream = function() {
	let _buffer = 0;
	let _buflen = 0;
	let _length = 0;
	let _base64 = "";
	const _this = {};
	const writeEncoded = function(b) {
		_base64 += String.fromCharCode(encode(b & 63));
	};
	const encode = function(n) {
		if (n < 0) throw "n:" + n;
		else if (n < 26) return 65 + n;
		else if (n < 52) return 97 + (n - 26);
		else if (n < 62) return 48 + (n - 52);
		else if (n == 62) return 43;
		else if (n == 63) return 47;
		else throw "n:" + n;
	};
	_this.writeByte = function(n) {
		_buffer = _buffer << 8 | n & 255;
		_buflen += 8;
		_length += 1;
		while (_buflen >= 6) {
			writeEncoded(_buffer >>> _buflen - 6);
			_buflen -= 6;
		}
	};
	_this.flush = function() {
		if (_buflen > 0) {
			writeEncoded(_buffer << 6 - _buflen);
			_buffer = 0;
			_buflen = 0;
		}
		if (_length % 3 != 0) {
			const padlen = 3 - _length % 3;
			for (let i = 0; i < padlen; i += 1) _base64 += "=";
		}
	};
	_this.toString = function() {
		return _base64;
	};
	return _this;
};
const base64DecodeInputStream = function(str) {
	const _str = str;
	let _pos = 0;
	let _buffer = 0;
	let _buflen = 0;
	const _this = {};
	_this.read = function() {
		while (_buflen < 8) {
			if (_pos >= _str.length) {
				if (_buflen == 0) return -1;
				throw "unexpected end of file./" + _buflen;
			}
			const c = _str.charAt(_pos);
			_pos += 1;
			if (c == "=") {
				_buflen = 0;
				return -1;
			} else if (c.match(/^\s$/)) continue;
			_buffer = _buffer << 6 | decode(c.charCodeAt(0));
			_buflen += 6;
		}
		const n = _buffer >>> _buflen - 8 & 255;
		_buflen -= 8;
		return n;
	};
	const decode = function(c) {
		if (65 <= c && c <= 90) return c - 65;
		else if (97 <= c && c <= 122) return c - 97 + 26;
		else if (48 <= c && c <= 57) return c - 48 + 52;
		else if (c == 43) return 62;
		else if (c == 47) return 63;
		else throw "c:" + c;
	};
	return _this;
};
const gifImage = function(width, height) {
	const _width = width;
	const _height = height;
	const _data = new Array(width * height);
	const _this = {};
	_this.setPixel = function(x, y, pixel) {
		_data[y * _width + x] = pixel;
	};
	_this.write = function(out) {
		out.writeString("GIF87a");
		out.writeShort(_width);
		out.writeShort(_height);
		out.writeByte(128);
		out.writeByte(0);
		out.writeByte(0);
		out.writeByte(0);
		out.writeByte(0);
		out.writeByte(0);
		out.writeByte(255);
		out.writeByte(255);
		out.writeByte(255);
		out.writeString(",");
		out.writeShort(0);
		out.writeShort(0);
		out.writeShort(_width);
		out.writeShort(_height);
		out.writeByte(0);
		const lzwMinCodeSize = 2;
		const raster = getLZWRaster(lzwMinCodeSize);
		out.writeByte(lzwMinCodeSize);
		let offset = 0;
		while (raster.length - offset > 255) {
			out.writeByte(255);
			out.writeBytes(raster, offset, 255);
			offset += 255;
		}
		out.writeByte(raster.length - offset);
		out.writeBytes(raster, offset, raster.length - offset);
		out.writeByte(0);
		out.writeString(";");
	};
	const bitOutputStream = function(out) {
		const _out = out;
		let _bitLength = 0;
		let _bitBuffer = 0;
		const _this = {};
		_this.write = function(data, length) {
			if (data >>> length != 0) throw "length over";
			while (_bitLength + length >= 8) {
				_out.writeByte(255 & (data << _bitLength | _bitBuffer));
				length -= 8 - _bitLength;
				data >>>= 8 - _bitLength;
				_bitBuffer = 0;
				_bitLength = 0;
			}
			_bitBuffer = data << _bitLength | _bitBuffer;
			_bitLength = _bitLength + length;
		};
		_this.flush = function() {
			if (_bitLength > 0) _out.writeByte(_bitBuffer);
		};
		return _this;
	};
	const getLZWRaster = function(lzwMinCodeSize) {
		const clearCode = 1 << lzwMinCodeSize;
		const endCode = (1 << lzwMinCodeSize) + 1;
		let bitLength = lzwMinCodeSize + 1;
		const table = lzwTable();
		for (let i = 0; i < clearCode; i += 1) table.add(String.fromCharCode(i));
		table.add(String.fromCharCode(clearCode));
		table.add(String.fromCharCode(endCode));
		const byteOut = byteArrayOutputStream();
		const bitOut = bitOutputStream(byteOut);
		bitOut.write(clearCode, bitLength);
		let dataIndex = 0;
		let s = String.fromCharCode(_data[dataIndex]);
		dataIndex += 1;
		while (dataIndex < _data.length) {
			const c = String.fromCharCode(_data[dataIndex]);
			dataIndex += 1;
			if (table.contains(s + c)) s = s + c;
			else {
				bitOut.write(table.indexOf(s), bitLength);
				if (table.size() < 4095) {
					if (table.size() == 1 << bitLength) bitLength += 1;
					table.add(s + c);
				}
				s = c;
			}
		}
		bitOut.write(table.indexOf(s), bitLength);
		bitOut.write(endCode, bitLength);
		bitOut.flush();
		return byteOut.toByteArray();
	};
	const lzwTable = function() {
		const _map = {};
		let _size = 0;
		const _this = {};
		_this.add = function(key) {
			if (_this.contains(key)) throw "dup key:" + key;
			_map[key] = _size;
			_size += 1;
		};
		_this.size = function() {
			return _size;
		};
		_this.indexOf = function(key) {
			return _map[key];
		};
		_this.contains = function(key) {
			return typeof _map[key] != "undefined";
		};
		return _this;
	};
	return _this;
};
const createDataURL = function(width, height, getPixel) {
	const gif = gifImage(width, height);
	for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) gif.setPixel(x, y, getPixel(x, y));
	const b = byteArrayOutputStream();
	gif.write(b);
	const base64 = base64EncodeOutputStream();
	const bytes = b.toByteArray();
	for (let i = 0; i < bytes.length; i += 1) base64.writeByte(bytes[i]);
	base64.flush();
	return "data:image/gif;base64," + base64;
};
const stringToBytes = qrcode.stringToBytes;

// src/client/account-menu.ts
/** The rows under the head, in order; plugin info opens DSH's page for the plugin, and Log out ends the menu. */
const MENU_ITEMS = [
	"profile",
	"plugin",
	"star",
	"about"
];
/**
* Where the menu's links go on the account's site. The website's My profile is the community page
* `/@{uid}`, a handle the CLI's sign-in does not carry (only the name, the email and the account id,
* and `/@{id}` is "User not found"), so it opens the profile settings, whose View profile goes on
* to that page. About us is the site's home, as Get credits is its pricing.
*/
function menuLinks(site) {
	return {
		profile: siteUrl(site, "/settings/profile"),
		about: siteUrl(site)
	};
}
/**
* The Meshy site the page's links go to (the avatar menu, the credits pill, the welcome's site and plugins, the footer's docs and website):
* the account's own once signed in, whatever the time zone suggests; before that, the one guessed from it.
*/
function linkSite(auth, guessed) {
	return auth?.authenticated ? auth.region : guessed;
}

// src/client/update-line.ts
/** Where the version whose notice was closed is kept, in the page's local storage. */
const UPDATE_HIDDEN_KEY = "meshy.update.hidden";
/** The newer version to tell of, unless that very version's notice was closed (a later one shows again); null for none. */
function updateToShow(update, hidden) {
	return update && update !== hidden ? update : null;
}
/** The version whose notice was closed; null when none was, or when the storage cannot be read. */
function readHiddenUpdate(store) {
	try {
		return store?.getItem("meshy.update.hidden") ?? null;
	} catch {
		return null;
	}
}
/** Keep `version`'s notice closed; where the storage cannot be written, it is closed for this page only. */
function hideUpdate(store, version) {
	try {
		store?.setItem(UPDATE_HIDDEN_KEY, version);
	} catch {}
}

// src/client/home-icons.tsx
const PATHS = {
	message2: [
		"M8 9h8",
		"M8 13h6",
		"M9 18h-3a3 3 0 0 1 -3 -3v-8a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v8a3 3 0 0 1 -3 3h-3l-3 3l-3 -3z"
	],
	wand: [
		"M6 21l15 -15l-3 -3l-15 15l3 3",
		"M15 6l3 3",
		"M9 3a2 2 0 0 0 2 2a2 2 0 0 0 -2 2a2 2 0 0 0 -2 -2a2 2 0 0 0 2 -2",
		"M19 13a2 2 0 0 0 2 2a2 2 0 0 0 -2 2a2 2 0 0 0 -2 -2a2 2 0 0 0 2 -2"
	],
	download: [
		"M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2 -2v-2",
		"M7 11l5 5l5 -5",
		"M12 4l0 12"
	],
	messageCircle: ["M3 20l1.3 -3.9c-2.324 -3.437 -1.426 -7.872 2.1 -10.374c3.526 -2.501 8.59 -2.296 11.845 .48c3.255 2.777 3.695 7.266 1.029 10.501c-2.666 3.235 -7.615 4.215 -11.574 2.293l-4.7 1"],
	box: [
		"M12 3l8 4.5l0 9l-8 4.5l-8 -4.5l0 -9l8 -4.5",
		"M12 12l8 -4.5",
		"M12 12l0 9",
		"M12 12l-8 -4.5"
	],
	gift: [
		"M3 8m0 1a1 1 0 0 1 1 -1h16a1 1 0 0 1 1 1v2a1 1 0 0 1 -1 1h-16a1 1 0 0 1 -1 -1z",
		"M12 8l0 13",
		"M19 12v7a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-7",
		"M7.5 8a2.5 2.5 0 0 1 0 -5a4.8 8 0 0 1 4.5 5a4.8 8 0 0 1 4.5 -5a2.5 2.5 0 0 1 0 5"
	],
	sparkles: ["M16 18a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2zm0 -12a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2zm-7 12a6 6 0 0 1 6 -6a6 6 0 0 1 -6 -6a6 6 0 0 1 -6 6a6 6 0 0 1 6 6z"],
	arrowRight: [
		"M5 12l14 0",
		"M13 18l6 -6",
		"M13 6l6 6"
	],
	x: ["M18 6l-12 12", "M6 6l12 12"],
	plus: ["M12 5l0 14", "M5 12l14 0"],
	info: [
		"M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0",
		"M12 9h.01",
		"M11 12h1v4h1"
	],
	github: ["M9 19c-4.3 1.4 -4.3 -2.5 -6 -3m12 5v-3.5c0 -1 .1 -1.4 -.5 -2c2.8 -.3 5.5 -1.4 5.5 -6a4.6 4.6 0 0 0 -1.3 -3.2a4.2 4.2 0 0 0 -.1 -3.2s-1.1 -.3 -3.5 1.3a12.3 12.3 0 0 0 -6.2 0c-2.4 -1.6 -3.5 -1.3 -3.5 -1.3a4.2 4.2 0 0 0 -.1 3.2a4.6 4.6 0 0 0 -1.3 3.2c0 4.6 2.7 5.7 5.5 6c-.6 .6 -.6 1.2 -.5 2v3.5"],
	cube: [
		"M21 16.008v-8.018a1.98 1.98 0 0 0 -1 -1.717l-7 -4.008a2.016 2.016 0 0 0 -2 0l-7 4.008c-.619 .355 -1 1.01 -1 1.718v8.018c0 .709 .381 1.363 1 1.717l7 4.008a2.016 2.016 0 0 0 2 0l7 -4.008c.619 -.355 1 -1.01 1 -1.718z",
		"M12 22v-10",
		"M12 12l8.73 -5.04",
		"M3.27 6.96l8.73 5.04"
	],
	photo: [
		"M15 8h.01",
		"M3 6a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v12a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3v-12z",
		"M3 16l5 -5c.928 -.893 2.072 -.893 3 0l5 5",
		"M14 14l1 -1c.928 -.893 2.072 -.893 3 0l3 3"
	],
	gridDots: [
		"M4 5a1 1 0 1 0 2 0a1 1 0 1 0 -2 0",
		"M11 5a1 1 0 1 0 2 0a1 1 0 1 0 -2 0",
		"M18 5a1 1 0 1 0 2 0a1 1 0 1 0 -2 0",
		"M4 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0",
		"M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0",
		"M18 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0",
		"M4 19a1 1 0 1 0 2 0a1 1 0 1 0 -2 0",
		"M11 19a1 1 0 1 0 2 0a1 1 0 1 0 -2 0",
		"M18 19a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"
	],
	loader: ["M12 3a9 9 0 1 0 9 9"],
	refresh: ["M20 11a8.1 8.1 0 0 0 -15.5 -2m-.5 -4v4h4", "M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4"],
	logout: [
		"M14 8v-2a2 2 0 0 0 -2 -2h-7a2 2 0 0 0 -2 2v12a2 2 0 0 0 2 2h7a2 2 0 0 0 2 -2v-2",
		"M9 12h12l-3 -3",
		"M18 15l3 -3"
	],
	puzzle: ["M4 7h3a1 1 0 0 0 1 -1v-1a2 2 0 0 1 4 0v1a1 1 0 0 0 1 1h3a1 1 0 0 1 1 1v3a1 1 0 0 0 1 1h1a2 2 0 0 1 0 4h-1a1 1 0 0 0 -1 1v3a1 1 0 0 1 -1 1h-3a1 1 0 0 1 -1 -1v-1a2 2 0 0 0 -4 0v1a1 1 0 0 1 -1 1h-3a1 1 0 0 1 -1 -1v-3a1 1 0 0 1 1 -1h1a2 2 0 0 0 0 -4h-1a1 1 0 0 1 -1 -1v-3a1 1 0 0 1 1 -1"]
};
/** The ChatGPT app's own filled marks for My assets' Textured and Animation filters. */
const FILLED = {
	textured: ["M19.51 3.08L3.08 19.51C3.17 19.85 3.35 20.16 3.59 20.41C3.84 20.65 4.15 20.83 4.49 20.92L20.93 4.49C20.74 3.8 20.2 3.26 19.51 3.08ZM11.88 3L3 11.88V14.71L14.71 3H11.88ZM5 3C3.9 3 3 3.9 3 5V7L7 3H5ZM19 21C19.55 21 20.05 20.78 20.41 20.41C20.78 20.05 21 19.55 21 19V17L17 21H19ZM9.29 21H12.12L21 12.12V9.29L9.29 21Z"],
	animation: ["M9.06237 18.1625L11.501 15.6364L14.9849 17.0086C15.685 17.2844 16.2673 17.7899 16.6335 18.4399L18.6085 21.9459C18.9014 22.4658 19.5662 22.6531 20.0934 22.3643C20.6205 22.0754 20.8104 21.4198 20.5176 20.8998L18.5425 17.3939C17.9323 16.3106 16.9618 15.468 15.7949 15.0084L12.3319 13.6444C12.3179 13.5413 12.3046 13.426 12.2939 13.3012C12.2466 12.7547 12.2528 12.0846 12.4196 11.4708C12.5673 10.9271 12.984 10.3107 13.4471 9.77536C13.6673 9.52083 13.8767 9.30875 14.0303 9.16105C14.0576 9.13479 14.0831 9.11069 14.1064 9.08887C14.5922 9.44776 15.0674 9.83996 15.4876 10.2073C15.8721 10.5435 16.1979 10.8477 16.4269 11.0672C16.5412 11.1768 16.631 11.2649 16.6914 11.3249C16.7217 11.3548 16.7445 11.3777 16.7594 11.3927L16.7757 11.4092L16.7799 11.4134C17.1282 11.7683 17.6767 11.844 18.1105 11.5971L21.4538 9.6933C21.9761 9.39591 22.1551 8.73727 21.8535 8.22219C21.552 7.7071 20.8842 7.53062 20.3619 7.828L17.7377 9.32224C17.5165 9.11439 17.2441 8.86471 16.9363 8.5956C16.1204 7.88226 15.0038 6.98573 13.9135 6.38854C12.7885 5.77241 11.6073 5.46469 10.73 5.30838C10.2868 5.22942 9.90957 5.1871 9.63974 5.16439C9.50456 5.15302 9.39559 5.1465 9.31791 5.14279C9.27904 5.14093 9.24794 5.13977 9.22524 5.13905L9.19753 5.13828L9.18853 5.13808L9.18527 5.13801L9.18284 5.13797C8.91124 5.13346 8.64769 5.22896 8.44365 5.40581L5.48633 7.96905C5.03334 8.36168 4.98884 9.04213 5.38694 9.4889C5.78504 9.93566 6.47499 9.97954 6.92798 9.58692L9.54503 7.3186C9.7515 7.3382 10.0253 7.37155 10.3418 7.42793C10.8873 7.52512 11.5351 7.68648 12.1756 7.94957C12.0538 8.07662 11.9217 8.22018 11.7857 8.3774C11.2622 8.98252 10.5863 9.89668 10.3101 10.9134C10.053 11.8599 10.0592 12.8053 10.1179 13.4843C10.1308 13.6333 10.1464 13.7723 10.1632 13.8988L10.1531 13.9091L7.48071 16.6774C7.11483 17.0564 6.52565 17.1211 6.08416 16.8308L2.69777 14.6042C2.196 14.2743 1.51804 14.408 1.18352 14.9029C0.84899 15.3977 0.98457 16.0664 1.48634 16.3963L4.87273 18.6229C6.1972 19.4938 7.96473 19.2996 9.06237 18.1625Z", "M16.2874 1.5C15.7082 1.5 15.1527 1.72692 14.7432 2.13085C14.3336 2.53478 14.1035 3.08262 14.1035 3.65385C14.1035 4.22509 14.3336 4.77293 14.7432 5.17686C15.1527 5.58078 15.7082 5.80771 16.2874 5.80771C16.8666 5.80771 17.4221 5.58078 17.8316 5.17686C18.2412 4.77293 18.4713 4.22509 18.4713 3.65385C18.4713 3.08262 18.2412 2.53478 17.8316 2.13085C17.4221 1.72692 16.8666 1.5 16.2874 1.5Z"],
	creator: [
		"M14.7433 1.35386C15.7146 1.02621 16.7324 0.855336 17.6046 1.1563C19.179 1.69964 20.3281 3.24586 21.0711 4.64014C21.826 6.0568 22.2926 7.56777 22.3702 8.3466C22.4012 8.65822 22.2483 8.96017 21.978 9.11854C21.7076 9.2766 21.3692 9.26262 21.1126 9.08288L18.8507 7.49853L19.3181 10.488C19.6484 10.6905 19.9606 10.8969 20.252 11.1067C21.1619 11.762 21.9095 12.4741 22.3933 13.2153C22.8768 13.956 23.1478 14.8121 22.9157 15.6786C22.67 16.5948 21.9426 17.2471 21.074 17.6735C20.3118 18.0476 19.365 18.2877 18.3062 18.3982C17.0523 20.7377 14.8331 22.3899 11.8474 22.3899C7.73683 22.3899 4.385 19.1189 4.11931 15.1505C2.793 14.409 1.73352 13.5845 1.02289 12.7219C0.245004 11.7775 -0.204494 10.6696 0.0919328 9.56281C0.324035 8.6966 0.985705 8.09005 1.77459 7.69031C2.56436 7.29024 3.56915 7.04825 4.68502 6.93572C4.93411 6.91061 5.191 6.89145 5.45503 6.87886C7.31302 5.61926 9.51379 4.06383 11.5399 2.8881C12.6489 2.24461 13.7453 1.69055 14.7433 1.35386ZM17.0091 17.2475C16.0304 19.336 14.2542 20.7121 11.8474 20.7121C8.50163 20.7121 5.77787 17.9217 5.77787 14.6426C5.77777 14.3546 5.63284 14.1006 5.41166 13.9497L5.32782 13.8986C3.91915 13.162 2.9146 12.3782 2.31812 11.6541C1.71413 10.9207 1.61322 10.3652 1.71194 9.99649C1.77729 9.75298 1.99322 9.46092 2.534 9.18696C3.07473 8.91318 3.85551 8.70545 4.8527 8.60488C6.84144 8.40432 9.50865 8.6474 12.3639 9.41247C15.219 10.1775 17.6499 11.3004 19.2719 12.4684C20.0851 13.0541 20.6579 13.6244 20.9892 14.1318C21.3205 14.6394 21.3608 15.0004 21.2957 15.2439C21.2222 15.518 20.9627 15.8599 20.3348 16.1681C19.7917 16.4347 19.0428 16.6377 18.1193 16.7329L17.7135 16.7666L17.6143 16.7801C17.3584 16.8282 17.1281 16.9937 17.0091 17.2475ZM15.2551 2.87268C16.1313 2.57706 16.7243 2.54817 17.0813 2.67126C18.0501 3.00556 18.9523 4.07355 19.6564 5.39473C19.847 5.75239 20.013 6.11156 20.1556 6.45482L18.2282 5.10369C17.9648 4.91951 17.616 4.91069 17.3435 5.08056C17.071 5.2506 16.9258 5.56779 16.9753 5.88526L17.5449 9.52812C16.1425 8.85408 14.5326 8.2564 12.7976 7.7915C11.2013 7.36377 9.64061 7.08635 8.19295 6.95306C9.56718 6.0151 10.9908 5.06052 12.3447 4.27489C13.4161 3.65315 14.4054 3.15939 15.2551 2.87268Z",
		"M13.5724 16.2539C13.5724 16.6967 13.2125 17.0567 12.7697 17.0567C12.3269 17.0564 11.9688 16.6964 11.9688 16.2539V12.9724C11.9692 12.5302 12.3272 12.1719 12.7697 12.1716C13.2121 12.1716 13.572 12.5299 13.5724 12.9724V16.2539Z",
		"M9.35327 16.2539C9.35327 16.6965 8.99413 17.0564 8.55145 17.0567C8.10879 17.0565 7.74964 16.6966 7.74964 16.2539V12.9724C7.75006 12.53 8.10915 12.1718 8.55145 12.1716C8.99377 12.1719 9.35285 12.5301 9.35327 12.9724V16.2539Z"
	]
};
function HomeIcon({ name, size = 16, stroke = 2, className }) {
	if (name in FILLED) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
		className,
		width: size,
		height: size,
		viewBox: "0 0 24 24",
		fill: "currentColor",
		"aria-hidden": "true",
		focusable: "false",
		children: FILLED[name].map((d) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
			d,
			fillRule: "evenodd",
			clipRule: "evenodd"
		}, d))
	});
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
		className,
		width: size,
		height: size,
		viewBox: "0 0 24 24",
		fill: "none",
		stroke: "currentColor",
		strokeWidth: stroke,
		strokeLinecap: "round",
		strokeLinejoin: "round",
		"aria-hidden": "true",
		focusable: "false",
		children: PATHS[name].map((d) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d }, d))
	});
}

// src/client/home.ts
const CDN = {
	global: "https://cdn.meshy.ai",
	cn: "https://cdn.meshy.cn"
};
function mediaUrl(site, name) {
	return `${CDN[site]}/webapp-build-assets/chatgpt-app/media/${name}.webp`;
}
/** The "What can I make?" video the ChatGPT app plays, on the same CDN. */
function introVideoUrl(site) {
	return `${CDN[site]}/open-platform/chatgpt/20260924_meshy_intro.mp4`;
}
const PRESET_FILTERS = [
	"all",
	"gameDev",
	"interior",
	"figurines",
	"productDesign",
	"printing"
];
const PRESETS = [
	{
		id: "gameLowPoly",
		category: "gameDev",
		action: "text",
		cover: "home-preset-low-poly-tree-aa84d8f2a929e52e",
		featured: true,
		fit: "contain"
	},
	{
		id: "gameCharacter",
		category: "gameDev",
		action: "text",
		cover: "home-capability-animate-1-110f7030c2915aa1",
		featured: true
	},
	{
		id: "gameProps",
		category: "gameDev",
		action: "text",
		cover: "home-batch-models-cover-188be3680695da1f",
		featured: true
	},
	{
		id: "gameArmor",
		category: "gameDev",
		action: "text",
		cover: "model_1-7acd109c42027a4a",
		featured: true
	},
	{
		id: "gameWeapon",
		category: "gameDev",
		action: "text",
		cover: "home-preset-greatsword-f6fa25cac5c138b2",
		fit: "contain"
	},
	{
		id: "interiorChair",
		category: "interior",
		action: "text",
		cover: "hero-chair-ar-4ce446979b388f21",
		featured: true
	},
	{
		id: "furniture",
		category: "interior",
		action: "text",
		cover: "home-furniture-cover-57206ddf8724c218"
	},
	{
		id: "interiorVase",
		category: "interior",
		action: "text",
		cover: "vase-4k-f9ec5057aaec015f"
	},
	{
		id: "chibiFigure",
		category: "figurines",
		action: "text",
		cover: "shop-card-chibi-figure-aa6bf0dff2b004ab",
		featured: true
	},
	{
		id: "petKeychain",
		category: "figurines",
		action: "text",
		cover: "shiba-600b7492c02cd5d9"
	},
	{
		id: "photoFigurine",
		category: "figurines",
		action: "photo",
		cover: "figure-hero-person-alpaca-b04a9390a0957194"
	},
	{
		id: "customKeycap",
		category: "figurines",
		action: "text",
		cover: "showcase-f9d2d8deaf9b358f"
	},
	{
		id: "productBottle",
		category: "productDesign",
		action: "text",
		cover: "home-preset-glass-bottle-0b6bc9bf22474c2d",
		featured: true,
		fit: "contain"
	},
	{
		id: "productMug",
		category: "productDesign",
		action: "text",
		cover: "multiview-mug-still-0103049bc7b17b3e",
		featured: true,
		fit: "contain"
	},
	{
		id: "productCan",
		category: "productDesign",
		action: "text",
		cover: "home-preset-soda-can-5a1b3a44af7a30b6",
		fit: "contain"
	},
	{
		id: "productSpeaker",
		category: "productDesign",
		action: "text",
		cover: "home-preset-speaker-91fd5386a3fd2e6b",
		fit: "contain"
	},
	{
		id: "printRobot",
		category: "printing",
		action: "text",
		cover: "feature-cover-3d-printing-e5a095d59cd691b9",
		featured: true
	},
	{
		id: "printPet",
		category: "printing",
		action: "photo",
		cover: "product-card-figure-pet-a10d1f20e3a59934"
	},
	{
		id: "printCouple",
		category: "printing",
		action: "photo",
		cover: "figure-hero-wedding-12f1127476187864"
	},
	{
		id: "catLamp",
		category: "printing",
		action: "text",
		cover: "lamp_header_1-3340552d870fb8a2"
	}
];
/** "All" shows the featured examples; a trade shows every one of its own. */
function filterPresets(presets, filter) {
	return filter === "all" ? presets.filter((p) => p.featured) : presets.filter((p) => p.category === filter);
}
/**
* The cards under the heading, the ChatGPT app's: "What can I make?" plays its video, a photo one
* asks for photos, the rest open a session with their request (two of them a preset's).
*/
const SUGGESTIONS = [
	{
		id: "whatCanIMake",
		cover: "home-batch-models-cover-188be3680695da1f"
	},
	{
		id: "lowPoly",
		cover: "home-preset-low-poly-tree-aa84d8f2a929e52e"
	},
	{
		id: "rigAnimate",
		cover: "home-capability-animate-1-110f7030c2915aa1"
	},
	{
		id: "photoTo3d",
		cover: "home-image-to-3d-cover-bbcf90d8860850ea"
	},
	{
		id: "textTo3d",
		cover: "quick-start-1-2ac610b3c47ef9d3"
	}
];
/** The picture behind "Meet Meshy 3D". */
const BANNER_ART = "quick-start-3-9c837f19517233ee";
/** The usual case: one model, the folder's model-full.glb. */
const ONE_MODEL = [{ id: "full" }];
const WORK_DIR = "meshy-connectors/dsh/works";
/** The Showcase tab: the best work made with Meshy, to show what it can do. Characters, then props and scenes. */
const WORKS = [
	{
		id: "mouseRanger",
		tags: ["meshy7"],
		image: `${WORK_DIR}/mouse-ranger/cover.webp`,
		video: `${WORK_DIR}/mouse-ranger/demo.mp4`,
		film: "",
		models: ONE_MODEL
	},
	{
		id: "iceQueen",
		tags: ["blender"],
		image: `${WORK_DIR}/ice-queen/cover.webp`,
		video: `${WORK_DIR}/ice-queen/demo.mp4`,
		film: `${WORK_DIR}/ice-queen/demo-hd.mp4`,
		models: []
	},
	{
		id: "ladyM",
		tags: ["blender"],
		image: `${WORK_DIR}/lady-m/cover.webp`,
		video: `${WORK_DIR}/lady-m/demo.mp4`,
		film: `${WORK_DIR}/lady-m/demo-hd.mp4`,
		models: []
	},
	{
		id: "girlKnight",
		tags: ["nativeTexture", "bake4k"],
		image: `${WORK_DIR}/girl-knight/cover.webp`,
		video: `${WORK_DIR}/girl-knight/demo.mp4`,
		film: "",
		models: ONE_MODEL
	},
	{
		id: "goblinKid",
		tags: ["blender"],
		image: `${WORK_DIR}/goblin-kid/cover.webp`,
		video: `${WORK_DIR}/goblin-kid/demo.mp4`,
		film: `${WORK_DIR}/goblin-kid/demo-hd.mp4`,
		models: []
	},
	{
		id: "poetMerman",
		tags: ["bake4k"],
		image: `${WORK_DIR}/poet-merman/cover.webp`,
		video: `${WORK_DIR}/poet-merman/demo.mp4`,
		film: "",
		models: ONE_MODEL
	},
	{
		id: "oldWoman",
		tags: ["meshy7"],
		image: `${WORK_DIR}/old-woman/cover.webp`,
		video: `${WORK_DIR}/old-woman/demo.mp4`,
		film: "",
		models: [
			{
				id: "xi",
				thumb: `${WORK_DIR}/old-woman/result-01.webp`
			},
			{
				id: "nu",
				thumb: `${WORK_DIR}/old-woman/result-02.webp`
			},
			{
				id: "ai",
				thumb: `${WORK_DIR}/old-woman/result-03.webp`
			},
			{
				id: "le",
				thumb: `${WORK_DIR}/old-woman/result-04.webp`
			}
		]
	},
	{
		id: "gildedOwl",
		tags: ["meshy7"],
		image: `${WORK_DIR}/gilded-owl/cover.webp`,
		video: `${WORK_DIR}/gilded-owl/demo.mp4`,
		film: "",
		models: ONE_MODEL
	},
	{
		id: "jadeDisc",
		tags: ["meshy7"],
		image: `${WORK_DIR}/jade-disc/cover.webp`,
		video: `${WORK_DIR}/jade-disc/demo.mp4`,
		film: "",
		models: ONE_MODEL
	},
	{
		id: "detectiveRoom",
		tags: ["unreal"],
		image: `${WORK_DIR}/detective-room/cover.webp`,
		video: `${WORK_DIR}/detective-room/demo.mp4`,
		film: `${WORK_DIR}/detective-room/demo-hd.mp4`,
		models: []
	},
	{
		id: "zenCorner",
		tags: ["threejs"],
		image: `${WORK_DIR}/zen-corner/cover.webp`,
		video: `${WORK_DIR}/zen-corner/demo.mp4`,
		film: `${WORK_DIR}/zen-corner/demo-hd.mp4`,
		models: []
	}
];
/**
* The Showcase in two parts, told apart by the data: the works with a model to turn, then those shown by their
* turntable film only. Each keeps the order of WORKS.
*/
const WORK_GROUPS = [{
	id: "models",
	works: WORKS.filter((work) => work.models.length > 0)
}, {
	id: "videos",
	works: WORKS.filter((work) => work.models.length === 0)
}];
/** The model a work's preview opens on (`opensOn`, else its first), or undefined for a work shown by its film. */
function firstModel(work) {
	return work.opensOn ?? work.models[0]?.id;
}
/**
* A work's model names in its own order, as its description lists them (`{models}` in `home.work.<id>.body`): the
* order is kept once, in WORKS, and its buttons and its copy both follow it.
*/
function listModels(work, t) {
	const names = work.models.map((m) => t(`home.work.${work.id}.model.${m.id}`));
	if (names.length < 2) return names.join("");
	return names.slice(0, -1).join(t("home.work.list.sep")) + t("home.work.list.last") + names[names.length - 1];
}
/** A work's still or turntable: a CDN path on the user's site, or a full URL as it is; null when empty. */
function workMediaUrl(site, value) {
	const v = value.trim();
	if (!v) return null;
	return /^https:\/\//.test(v) ? v : `${CDN[site]}/${v.replace(/^\/+/, "")}`;
}
/**
* A use case's opening, naming Meshy: the page has no prompt box of its own, so the request goes to
* a new session's agent, which would otherwise pick its own tool. Photos come first, as mentions.
*/
function opening(action, files, locale) {
	const zh = locale === "zh";
	if (action === "text") return zh ? "用 Meshy 生成一个 3D 模型：" : "Use Meshy to make a 3D model of ";
	return (files.length > 0 ? `${files.map(mention).join(" ")} ` : "") + (files.length > 1 ? zh ? "用 Meshy 把这几张图片生成 3D 模型，它们是同一个物体的不同角度。" : "Use Meshy to make a 3D model from these images. They show the same object from different angles." : zh ? "用 Meshy 把这张图片生成 3D 模型。" : "Use Meshy to make a 3D model from this image.");
}
/** A use case's request: its opening, then the example's own words. */
function useCaseRequest(action, prompt, files, locale) {
	const words = prompt.trim();
	if (action === "photo") return [opening("photo", files, locale), words].filter(Boolean).join(locale === "zh" ? "" : " ");
	return opening("text", [], locale) + (locale === "zh" ? words : words.charAt(0).toLowerCase() + words.slice(1));
}

// src/client/model-queue.ts
/**
* Downloads a work's model files one at a time, so they never split the bandwidth: `first` (the one shown on opening),
* then the rest in their order. Picking one still waiting moves it to the front and cancels the one under way, which
* waits again right behind it. A failure does not stop the others. `load` gets a signal that is aborted when its file
* is put back or the preview closes. Every change of state goes to `onChange`.
*/
function createModelQueue(options) {
	const { ids, first, load, onChange } = options;
	const waiting = [first, ...ids.filter((id) => id !== first)];
	const failed = /* @__PURE__ */ new Set();
	let current;
	let closed = false;
	const next = () => {
		if (closed || current) return;
		const id = waiting.shift();
		if (id === void 0) return;
		const run = {
			id,
			abort: new AbortController()
		};
		current = run;
		onChange(id, { status: "loading" });
		load(id, run.abort.signal, { progress(read, total) {
			if (current === run) onChange(id, {
				status: "loading",
				progress: [read, total]
			});
		} }).then(() => {
			if (current !== run) return;
			current = void 0;
			onChange(id, { status: "ready" });
			next();
		}).catch((error) => {
			if (current !== run) return;
			current = void 0;
			failed.add(id);
			onChange(id, {
				status: "failed",
				error
			});
			next();
		});
	};
	const want = (id) => {
		if (closed || !waiting.includes(id)) return;
		waiting.splice(waiting.indexOf(id), 1);
		waiting.unshift(id);
		if (current) {
			const put = current;
			current = void 0;
			put.abort.abort();
			waiting.splice(1, 0, put.id);
			onChange(put.id, { status: "queued" });
		}
		next();
	};
	for (const id of waiting) onChange(id, { status: "queued" });
	next();
	return {
		want,
		retry(id) {
			if (closed || !failed.delete(id)) return;
			waiting.push(id);
			onChange(id, { status: "queued" });
			want(id);
		},
		close() {
			closed = true;
			waiting.length = 0;
			current?.abort.abort();
			current = void 0;
		}
	};
}
/**
* One model drawn at a time. `show` lets the drawn one go at once and prepares the next only after the one before has
* finished preparing and been let go too, so two are never held together however fast the picks come. `mount` prepares
* and draws one; its result's `dispose` lets it go (GPU data, textures, geometry). Its signal is aborted when that
* model is replaced or the view closes, so it can stop early; one that finishes preparing anyway is let go straight
* away, and never shown as drawn.
*/
function createModelView(options) {
	const { mount, onChange } = options;
	let current;
	let turn = Promise.resolve();
	let closed = false;
	const release = () => {
		if (!current) return;
		current.abort.abort();
		current.view?.dispose();
		current.view = void 0;
		current = void 0;
	};
	return {
		show(id) {
			if (closed || id !== void 0 && current?.id === id) return;
			release();
			onChange({});
			if (id === void 0) return;
			const run = {
				id,
				abort: new AbortController()
			};
			const { signal } = run.abort;
			current = run;
			turn = turn.then(async () => {
				if (signal.aborted) return;
				try {
					const view = await mount(id, signal);
					if (signal.aborted) return view.dispose();
					run.view = view;
					onChange({ drawn: id });
				} catch (error) {
					if (signal.aborted) return;
					if (current === run) current = void 0;
					onChange({ failed: {
						id,
						error
					} });
				}
			});
		},
		close() {
			closed = true;
			release();
		}
	};
}

// src/client/welcome-icons.ts
const BLENDER = "<svg width=\"20\" height=\"20\" viewBox=\"0 0 20 20\" fill=\"none\" xmlns=\"http://www.w3.org/2000/svg\"> <path d=\"M7.54657 11.0043C7.61766 9.7125 8.23736 8.57104 9.1763 7.7645C10.0951 6.97162 11.3292 6.48633 12.6839 6.48633C14.032 6.48633 15.266 6.97094 16.1849 7.7645C17.1238 8.57104 17.7408 9.7125 17.8146 11.0043C17.8857 12.3304 17.3619 13.5675 16.4464 14.4834C15.5075 15.413 14.1795 16.0008 12.6839 16.0008C11.1883 16.0008 9.85369 15.4171 8.92145 14.4834C8.00263 13.5675 7.4795 12.3372 7.55327 11.0112L7.54657 11.0043Z\" fill=\"white\"/> <path d=\"M10.3565 10.8461C10.3931 10.1822 10.7115 9.59566 11.194 9.18119C11.6662 8.77374 12.3004 8.52435 12.9966 8.52435C13.6893 8.52435 14.3235 8.77339 14.7957 9.18119C15.2782 9.59566 15.5952 10.1822 15.6332 10.8461C15.6697 11.5275 15.4005 12.1633 14.9301 12.634C14.4476 13.1117 13.7651 13.4137 12.9966 13.4137C12.228 13.4137 11.5421 13.1138 11.0631 12.634C10.5909 12.1633 10.3221 11.5311 10.36 10.8496L10.3565 10.8461Z\" fill=\"#265787\"/> <path d=\"M6.22078 12.2511C6.22526 12.5111 6.3066 13.0169 6.4286 13.4103C6.68502 14.2462 7.12136 15.019 7.7245 15.6969C8.34487 16.3959 9.10999 16.9579 9.9923 17.3583C10.9194 17.7763 11.9258 17.9906 12.9701 17.9906C14.0144 17.9891 15.0208 17.7714 15.9479 17.3478C16.8302 16.9438 17.5953 16.3818 18.2157 15.6793C18.8223 14.9944 19.2565 14.2216 19.5116 13.3857C19.6408 12.9642 19.7225 12.5356 19.7553 12.1071C19.7873 11.6856 19.7739 11.2606 19.7149 10.8356C19.5998 10.0102 19.3186 9.23389 18.8878 8.53139C18.4949 7.88158 17.9848 7.31607 17.3782 6.83837L17.3796 6.83732L11.2792 2.06031C11.2737 2.0561 11.2692 2.05153 11.2634 2.04767C10.8636 1.73435 10.1881 1.73541 9.75036 2.04942C9.30576 2.36695 9.25406 2.89242 9.65041 3.2226L9.64869 3.22435L12.1957 5.33537L4.441 5.3438H4.43066C3.78961 5.3445 3.17268 5.77233 3.05205 6.31677C2.9266 6.86823 3.36224 7.32836 4.03086 7.32836L4.02983 7.33082L7.95886 7.32309L0.927962 12.8026C0.919001 12.8093 0.90935 12.8163 0.901078 12.823C0.239346 13.3393 0.0256616 14.1999 0.44269 14.7408C0.866612 15.2923 1.76615 15.2958 2.43478 14.7439L6.26042 11.5476C6.26042 11.5476 6.20458 11.9796 6.20906 12.236L6.22078 12.2511ZM16.0778 13.6948C15.2886 14.5132 14.1822 14.9803 12.9897 14.9803C11.7938 14.9824 10.6875 14.5237 9.89822 13.7053C9.51221 13.3049 9.22959 12.8483 9.05382 12.36C8.88253 11.8788 8.81601 11.3695 8.86013 10.8567C8.90183 10.3544 9.04865 9.87317 9.28405 9.44113C9.51427 9.01612 9.83204 8.62975 10.2215 8.30308C10.9901 7.66732 11.9654 7.31958 12.9856 7.31958C14.0092 7.31817 14.9846 7.65994 15.7532 8.29605C16.1426 8.62061 16.4597 9.00558 16.6906 9.43059C16.926 9.86263 17.0732 10.3403 17.1145 10.8461C17.158 11.359 17.0914 11.8683 16.9202 12.3495C16.7451 12.8412 16.4618 13.2979 16.0758 13.6983L16.0778 13.6948Z\" fill=\"#EA7600\"/> </svg>";
const UNITY = "<svg width=\"32\" height=\"32\" viewBox=\"0 0 32 32\" fill=\"none\" xmlns=\"http://www.w3.org/2000/svg\"> <path d=\"M16 29.5697L26.9811 23.2302L22.7925 20.7962L18.4906 23.2868C18.3208 23.4 18.1509 23.2868 18.1509 23.0603V17.1736C18.1509 17.0038 18.2642 16.834 18.3774 16.7774L23.4717 13.834C23.6415 13.7208 23.8113 13.834 23.8113 14.0604V19.0415L28 21.4755V8.73975L16 15.7019V29.5697Z\" fill=\"#565656\"/> <path d=\"M17.0755 2.40002V7.2679L21.3774 9.75844C21.5472 9.87164 21.5472 10.0981 21.3774 10.1547L16.283 13.098C16.1132 13.2112 15.9434 13.1546 15.8302 13.098L10.7358 10.1547C10.566 10.0981 10.566 9.81504 10.7358 9.75844L15.0377 7.2679V2.40002L4 8.73958L16 15.7018L28 8.73958L17.0755 2.40002Z\" fill=\"#BABABA\"/> <path d=\"M13.566 23.2868L9.26415 20.7962L5.07547 23.2302L16.0566 29.5697V15.7019L4 8.73975V21.4189L8.18868 18.9849V14.0038C8.18868 13.834 8.41509 13.7208 8.5283 13.7774L13.6226 16.7208C13.7925 16.834 13.8491 16.9472 13.8491 17.117V23.0037C13.9057 23.2302 13.7358 23.4 13.566 23.2868Z\" fill=\"#7B7B7B\"/> </svg>";
const UNREAL = "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"28\" height=\"28\" viewBox=\"0 0 28 28\" fill=\"none\"> <path fill-rule=\"evenodd\" clip-rule=\"evenodd\" d=\"M21.9217 15.9174C21.6919 17.0261 20.669 19.8699 17.4091 21.4103L16.1008 19.9386L13.8932 22.1593C12.6362 22.1424 11.4001 21.835 10.2816 21.2613C9.16306 20.6876 8.19232 19.8629 7.44526 18.8519C7.68013 18.925 7.92268 18.9705 8.16805 18.9876C8.52945 18.9942 8.92111 18.8617 8.92111 18.2518V12.2625C8.92651 12.1084 8.89569 11.9551 8.83112 11.8151C8.76656 11.6751 8.67004 11.5521 8.54933 11.4561C8.42863 11.3601 8.28709 11.2938 8.1361 11.2625C7.9851 11.2311 7.82886 11.2356 7.67992 11.2756C6.65787 11.5095 5.84022 14.0613 5.84022 14.0613C5.82886 12.8829 6.07429 11.7161 6.55946 10.6422C7.04463 9.56818 7.75789 8.61276 8.64965 7.84232C10.1721 6.55207 11.6594 6.10564 12.7894 5.93066C11.6733 6.56679 11.0453 7.6052 11.0453 8.47681C11.0453 9.87416 11.8892 9.709 12.1394 9.50295V17.5911C12.1816 17.6927 12.2366 17.7886 12.3029 17.8765C12.4147 18.031 12.5619 18.1565 12.7322 18.2425C12.9025 18.3284 13.0909 18.3722 13.2816 18.3703C14.127 18.3703 15.2235 17.4055 15.2235 17.4055V10.8562C15.2235 10.1898 14.7215 9.38439 14.2186 9.10967C14.2186 9.10967 15.1491 8.94614 15.8686 9.49478C16.0036 9.32952 16.1471 9.17149 16.2987 9.02136C17.9716 7.3779 19.5505 6.91184 20.8653 6.67799C20.8653 6.67799 18.472 8.55857 18.472 11.0769C18.472 12.9518 18.5203 17.5232 18.5203 17.5232C19.4107 18.3785 20.7295 17.1438 21.9217 15.9174Z\" fill=\"white\"/> <path fill-rule=\"evenodd\" clip-rule=\"evenodd\" d=\"M14.0005 0.666626C11.3634 0.666788 8.78559 1.44893 6.59302 2.91415C4.40046 4.37937 2.69162 6.46186 1.6826 8.89827C0.673582 11.3347 0.409703 14.0156 0.924331 16.602C1.43896 19.1883 2.70898 21.564 4.57379 23.4286C6.43861 25.2932 8.81446 26.5629 11.4009 27.0772C13.9873 27.5916 16.6682 27.3274 19.1045 26.318C21.5408 25.3087 23.6231 23.5996 25.088 21.4069C26.553 19.2141 27.3348 16.6362 27.3346 13.9991C27.3346 12.2482 26.9897 10.5143 26.3196 8.89663C25.6495 7.27895 24.6673 5.80911 23.4291 4.57105C22.1908 3.33299 20.7209 2.35096 19.1031 1.68103C17.4854 1.01111 15.7515 0.666411 14.0005 0.666626ZM14.0005 26.7994C11.4688 26.7995 8.99393 26.0489 6.88884 24.6425C4.78375 23.2361 3.14298 21.2371 2.17404 18.8981C1.20509 16.5592 0.95149 13.9855 1.4453 11.5024C1.9391 9.01939 3.15814 6.73853 4.94825 4.9483C6.73836 3.15808 9.01915 1.93889 11.5022 1.44493C13.9852 0.95096 16.5589 1.2044 18.8979 2.17319C21.2369 3.14199 23.2361 4.78263 24.6426 6.88763C26.0492 8.99263 26.7999 11.4675 26.7999 13.9991C26.7999 17.3938 25.4514 20.6495 23.0511 23.05C20.6508 25.4505 17.3952 26.7991 14.0005 26.7994Z\" fill=\"white\"/> </svg>";
const url = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
const TOOL_ICONS = {
	blender: url(BLENDER),
	unity: url(UNITY),
	unreal: url(UNREAL)
};

// src/client/welcome-state.ts
/** The announcement shown. Change it only to tell everyone again; the plugin's version is not it. */
const WELCOME_ID = "welcome-1";
const STORE_KEY = "meshy-dsh:announcements";
/** The announcements seen, in localStorage; in memory for this page when storage is off. */
function createSeenStore(storage = () => globalThis.localStorage) {
	const memory = /* @__PURE__ */ new Set();
	const read = () => {
		try {
			const value = JSON.parse(storage()?.getItem(STORE_KEY) ?? "null");
			if (Array.isArray(value)) return value.filter((id) => typeof id === "string");
		} catch {}
		return [];
	};
	return {
		has: (id) => memory.has(id) || read().includes(id),
		add(id) {
			memory.add(id);
			try {
				const seen = read();
				if (!seen.includes(id)) storage()?.setItem(STORE_KEY, JSON.stringify([...seen, id]));
			} catch {}
		}
	};
}
/** A dialog of the host's or another plugin's is open: the welcome waits rather than stacking on it. */
function otherDialogOpen(doc) {
	return doc.querySelector("dialog[open], [aria-modal=\"true\"]:not([aria-hidden=\"true\"])") !== null;
}
/** Whether to open the welcome now: not seen, the page laid out and its tab in front, no dialog open. */
function shouldOffer({ id, seen, node, doc }) {
	if (seen.has(id) || !node?.isConnected || !node.getClientRects().length || doc.hidden) return false;
	return !otherDialogOpen(doc);
}

// src/client/welcome.tsx
const seen = createSeenStore();
/** How soon to look again while another dialog is in the way. */
const RETRY_MS = 1200;
/**
* Whether the welcome is open: by itself once the page is on screen and nothing else is open, or on `show`.
* Any way of closing it counts as seen.
*/
function useWelcome(container) {
	const [visible, setVisible] = (0, react.useState)(false);
	(0, react.useEffect)(() => {
		const node = container.current;
		if (!node || visible || seen.has("welcome-1")) return;
		let onScreen = false;
		let retry;
		const offer = () => {
			clearTimeout(retry);
			if (shouldOffer({
				id: "welcome-1",
				seen,
				node,
				doc: document
			})) setVisible(true);
			else if (onScreen && !document.hidden && !seen.has("welcome-1")) retry = setTimeout(offer, RETRY_MS);
		};
		const observer = typeof IntersectionObserver === "function" ? new IntersectionObserver(([entry]) => {
			onScreen = !!entry?.isIntersecting;
			if (onScreen) offer();
		}) : null;
		if (observer) observer.observe(node);
		else {
			onScreen = true;
			offer();
		}
		document.addEventListener("visibilitychange", offer);
		return () => {
			clearTimeout(retry);
			observer?.disconnect();
			document.removeEventListener("visibilitychange", offer);
		};
	}, [container, visible]);
	const dismiss = () => {
		seen.add(WELCOME_ID);
		setVisible(false);
	};
	return {
		visible,
		show: () => setVisible(true),
		dismiss
	};
}
/**
* What Meshy can do, one card each, with the ChatGPT app's own pictures on Meshy's CDN. Text / image
* to 3D starts a new session with its request in the message box (`onCreate`); the others open the
* example in the Examples tab that shows it best.
*/
const TRIES = [
	{
		id: "create",
		media: "home-image-to-3d-cover-bbcf90d8860850ea"
	},
	{
		id: "games",
		preset: "gameProps",
		media: "home-batch-models-cover-188be3680695da1f"
	},
	{
		id: "print",
		preset: "catLamp",
		media: "lamp_header_1-3340552d870fb8a2"
	}
];
/** Meshy's main plugins for other apps, each on its own integrations page (checked to exist on both sites). */
const TOOLS = [
	{
		id: "blender",
		path: "/integrations/blender",
		icon: TOOL_ICONS.blender
	},
	{
		id: "unity",
		path: "/integrations/unity",
		icon: TOOL_ICONS.unity
	},
	{
		id: "unreal",
		path: "/integrations/unreal-engine",
		icon: TOOL_ICONS.unreal,
		dark: true
	}
];
/** Every plugin: the integrations page. */
const ALL_TOOLS = "/integrations";
/** A picture from the CDN in a box of its final size: without network the box keeps its colour and the picture stays out. */
function Media({ src, className }) {
	const [failed, setFailed] = (0, react.useState)(false);
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
		className,
		children: !failed && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("img", {
			src,
			alt: "",
			draggable: false,
			onError: () => setFailed(true)
		})
	});
}
function StarMark() {
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
		width: 16,
		height: 16,
		viewBox: "0 0 24 24",
		"aria-hidden": "true",
		focusable: "false",
		children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
			d: "M12 3l2.9 5.9 6.6 1-4.8 4.6 1.2 6.5L12 18l-5.9 3 1.2-6.5-4.8-4.6 6.6-1Z",
			fill: "#f9c74f"
		})
	});
}
function WelcomeDialog({ t, site, linkTo, version, signedIn, onDismiss, onSignIn, onCreate, onExample, onShowcase, onStart }) {
	const dialog = (0, react.useRef)(null);
	const pressedBackdrop = (0, react.useRef)(false);
	const close = (0, react.useRef)(null);
	(0, react.useEffect)(() => {
		const node = dialog.current;
		if (!node) return;
		if (!node.open) node.showModal();
		close.current?.focus();
		return () => node.close();
	}, []);
	const then = (run) => () => {
		onDismiss();
		run();
	};
	const signedOut = signedIn === false;
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dialog", {
		ref: dialog,
		className: "meshy-root meshy-welcome",
		"aria-label": t("welcome.title"),
		onCancel: (event) => {
			event.preventDefault();
			onDismiss();
		},
		onPointerDown: (event) => {
			pressedBackdrop.current = event.target === dialog.current;
		},
		onClick: (event) => {
			if (event.target === dialog.current && pressedBackdrop.current) onDismiss();
		},
		children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
			className: "meshy-welcome-sheet",
			children: [
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
					ref: close,
					type: "button",
					className: "meshy-welcome-close",
					onClick: onDismiss,
					"aria-label": t("welcome.close"),
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeIcon, {
						name: "x",
						size: 16
					})
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "meshy-welcome-scroll",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "meshy-welcome-hero",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Media, {
								className: "meshy-welcome-hero-art",
								src: mediaUrl(site, BANNER_ART)
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "meshy-welcome-title",
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Logo, { size: 30 }),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", { children: t("welcome.title") }),
									version && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: ["v", version] })
								]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", { children: t("welcome.lead") }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("a", {
								className: "meshy-welcome-star",
								href: REPO,
								target: "_blank",
								rel: "noreferrer",
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(StarMark, {}),
									t("page.star"),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconRightUpOutlineRegular, { size: 12 })
								]
							})
						]
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "meshy-welcome-body",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "meshy-welcome-row",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", { children: t("welcome.try") }), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
									type: "button",
									className: "meshy-welcome-more",
									onClick: then(onShowcase),
									children: [t("welcome.showcase"), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeIcon, {
										name: "arrowRight",
										size: 15
									})]
								})]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "meshy-welcome-tries",
								children: TRIES.map((item) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
									type: "button",
									className: "meshy-welcome-card",
									"data-kind": item.id,
									onClick: then("preset" in item ? () => onExample(item.preset) : onCreate),
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Media, {
										className: "meshy-welcome-card-media",
										src: mediaUrl(site, item.media)
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
										className: "meshy-welcome-card-copy",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("strong", { children: [t(`welcome.try.${item.id}`), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeIcon, {
											name: "arrowRight",
											size: 15
										})] }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("small", { children: t(`welcome.try.${item.id}.body`) })]
									})]
								}, item.id))
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "meshy-welcome-row",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", { children: t("welcome.tools") }), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("a", {
									className: "meshy-welcome-more",
									href: siteUrl(linkTo, ALL_TOOLS),
									target: "_blank",
									rel: "noreferrer",
									children: [t("welcome.tools.seeAll"), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeIcon, {
										name: "arrowRight",
										size: 15
									})]
								})]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "meshy-welcome-tools",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("a", {
									href: siteUrl(linkTo),
									target: "_blank",
									rel: "noreferrer",
									title: SITES[linkTo].host,
									children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Logo, { size: 28 }),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("strong", { children: t("page.site") }),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconRightUpOutlineRegular, { size: 12 })
									]
								}), TOOLS.map((tool) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("a", {
									href: siteUrl(linkTo, tool.path),
									target: "_blank",
									rel: "noreferrer",
									title: t(`welcome.tools.${tool.id}.detail`),
									children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "meshy-welcome-tool-mark",
											"data-dark": "dark" in tool || void 0,
											children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("img", {
												src: tool.icon,
												alt: "",
												draggable: false
											})
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("strong", { children: t(`welcome.tools.${tool.id}`) }),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconRightUpOutlineRegular, { size: 12 })
									]
								}, tool.id))]
							})
						]
					})]
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "meshy-welcome-foot",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						className: "meshy-welcome-later",
						onClick: onDismiss,
						children: t("welcome.later")
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
						type: "button",
						className: "meshy-welcome-primary",
						onClick: then(signedOut ? onSignIn : onStart),
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
							"aria-hidden": signedOut || void 0,
							"data-off": signedOut || void 0,
							children: [t("welcome.start"), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeIcon, {
								name: "arrowRight",
								size: 15
							})]
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							"aria-hidden": !signedOut || void 0,
							"data-off": !signedOut || void 0,
							children: t("signIn")
						})]
					})]
				})
			]
		})
	});
}
const CSS = `
dialog.meshy-welcome{--mw-ink:var(--dsw-alias-label-primary,#18181b);--mw-muted:var(--dsw-alias-label-secondary,#63636e);--mw-edge:var(--dsw-alias-border-l2,#e4e4e7);--mw-wash:color-mix(in srgb,var(--mw-ink) 5%,transparent);position:fixed;inset:0;box-sizing:border-box;width:min(840px,calc(100vw - 48px));max-width:none;max-height:none;margin:auto;padding:0;overflow:hidden;border:0;border-radius:22px;background:var(--dsw-alias-bg-base,#fff);color:var(--mw-ink);font-family:inherit;font-size:14px;line-height:1.55;text-align:left;box-shadow:0 28px 90px rgb(0 0 0 / .28),0 0 0 1px var(--mw-edge)}
.meshy-welcome::backdrop{background:rgb(10 12 8 / .5);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}
.meshy-welcome *,.meshy-welcome *::before,.meshy-welcome *::after{box-sizing:border-box}
.meshy-welcome :is(h2,h3,p){margin:0;color:inherit}
.meshy-welcome :where(.meshy-welcome-close,.meshy-welcome-star,.meshy-welcome-more,.meshy-welcome-card,.meshy-welcome-tools a,.meshy-welcome-later,.meshy-welcome-primary){appearance:none;display:inline-flex;align-items:center;justify-content:center;gap:7px;margin:0;padding:0;border:0;background:none;color:inherit;font:inherit;text-align:left;text-decoration:none;cursor:pointer;transition:transform .16s,background-color .16s}
.meshy-welcome :is(a,button):focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,#beef54);outline-offset:2px}
.meshy-welcome svg,.meshy-welcome img{display:block;flex-shrink:0}
.meshy-welcome-sheet{display:flex;flex-direction:column;max-height:min(92dvh,900px)}
.meshy-welcome-scroll{min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}
.meshy-welcome-hero{position:relative;isolation:isolate;overflow:hidden;padding:22px 26px 20px;color:#f6f8f2;background:linear-gradient(108deg,#0f110e 0%,#151b0f 52%,#202c12 100%)}
.meshy-welcome-hero-art{position:absolute;top:0;right:0;bottom:0;z-index:-1;width:56%;-webkit-mask-image:linear-gradient(90deg,transparent 0,#000 45%);mask-image:linear-gradient(90deg,transparent 0,#000 45%)}
.meshy-welcome-hero-art img{width:100%;height:100%;object-fit:cover;object-position:center 40%}
.meshy-welcome-title{display:flex;align-items:center;gap:10px}
.meshy-welcome-title .meshy-logo{width:30px;height:30px;border-radius:9px}
.meshy-welcome-title h2{font-size:24px;font-weight:720;line-height:1.3;letter-spacing:-.035em}
.meshy-welcome-title span{padding:1px 7px;border-radius:7px;background:rgb(255 255 255 / .12);color:#d8f59a;font-size:12px;font-weight:600;backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}
.meshy-welcome-hero p{max-width:60%;margin:6px 0 14px;color:#c8cdc2;font-size:14px;line-height:1.5;text-shadow:0 1px 8px rgb(0 0 0 / .4)}
.meshy-welcome .meshy-welcome-star{padding:6px 12px;border-radius:9px;background:rgb(255 255 255 / .1);box-shadow:inset 0 0 0 1px rgb(255 255 255 / .14);color:#fff;font-size:13px;font-weight:600;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}
.meshy-welcome-star svg:last-child{opacity:.75}
.meshy-welcome-star:hover{background:rgb(255 255 255 / .17);transform:translateY(-1px)}
.meshy-welcome .meshy-welcome-close{position:absolute;top:12px;right:12px;z-index:1;width:28px;height:28px;border-radius:50%;corner-shape:round;background:rgb(15 17 14 / .55);color:#f6f8f2;backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);box-shadow:inset 0 0 0 1px rgb(255 255 255 / .16)}
.meshy-welcome-close:hover{background:rgb(15 17 14 / .75)}
.meshy-welcome-body{padding:18px 26px 20px}
.meshy-welcome-body h3{font-size:15px;font-weight:650;line-height:22px}
.meshy-welcome-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px}
.meshy-welcome .meshy-welcome-more{gap:4px;color:var(--mw-ink);font-size:13px;font-weight:550}
.meshy-welcome-more:hover{text-decoration:underline;text-underline-offset:3px}
.meshy-welcome-tries,.meshy-welcome-tools{display:grid;gap:12px;margin-top:10px}
.meshy-welcome-tries{grid-template-columns:repeat(3,minmax(0,1fr));margin-bottom:18px}
.meshy-welcome .meshy-welcome-card{--mw-hue:#86c51d;display:flex;flex-direction:column;align-items:stretch;justify-content:flex-start;gap:0;overflow:hidden;border-radius:14px;background:color-mix(in srgb,var(--mw-hue) 13%,var(--dsw-alias-bg-base,#fff))}
.meshy-welcome-card[data-kind=games]{--mw-hue:#8b6cf0}
.meshy-welcome-card[data-kind=print]{--mw-hue:#e8a332}
.meshy-welcome-card-media{position:relative;display:block;aspect-ratio:4/3;overflow:hidden;background:color-mix(in srgb,var(--mw-hue) 24%,var(--dsw-alias-bg-base,#fff))}
/* As the Examples tab shows these same pictures (.meshy-preset-cover): a 4:3 box the picture fills. */
.meshy-welcome-card-media img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;transition:transform .3s}
.meshy-welcome-card-copy{display:flex;flex-direction:column;gap:2px;padding:9px 12px 11px}
.meshy-welcome-card strong{display:flex;align-items:center;justify-content:space-between;gap:6px;color:var(--mw-ink);font-size:14px;font-weight:600;line-height:20px}
.meshy-welcome-card strong svg{color:color-mix(in srgb,var(--mw-hue) 70%,var(--mw-ink))}
.meshy-welcome-card small{color:var(--mw-muted);font-size:13px;font-weight:400;line-height:20px}
.meshy-welcome-card:hover{transform:translateY(-2px)}
.meshy-welcome-card:hover .meshy-welcome-card-media img{transform:scale(1.03)}
.meshy-welcome-tools{grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.meshy-welcome .meshy-welcome-tools a{justify-content:flex-start;gap:10px;min-width:0;padding:9px 10px;border:1px solid var(--mw-edge);border-radius:12px}
.meshy-welcome-tools a:hover{background:var(--mw-wash)}
.meshy-welcome-tools strong{flex:1;min-width:0;overflow:hidden;font-size:13px;font-weight:600;line-height:20px;text-overflow:ellipsis;white-space:nowrap}
.meshy-welcome-tools a>svg:last-child{color:var(--mw-muted);opacity:0;transition:opacity .16s}
.meshy-welcome-tools a:is(:hover,:focus-visible)>svg:last-child{opacity:1}
.meshy-welcome-tools .meshy-logo{width:28px;height:28px;border-radius:8px}
.meshy-welcome-tool-mark{display:inline-flex;align-items:center;justify-content:center;flex:none;width:28px;height:28px;border-radius:8px;background:#fff;box-shadow:inset 0 0 0 1px rgb(0 0 0 / .08)}
.meshy-welcome-tool-mark img{width:18px;height:18px}
.meshy-welcome-tool-mark[data-dark]{background:#17181c;box-shadow:none}
.meshy-welcome-foot{display:flex;align-items:center;justify-content:flex-end;gap:8px;padding:12px 26px;border-top:1px solid var(--mw-edge)}
.meshy-welcome .meshy-welcome-later,.meshy-welcome .meshy-welcome-primary{padding:8px 15px;border-radius:10px;font-size:13px;font-weight:600;white-space:nowrap}
.meshy-welcome-later:hover{background:var(--mw-wash)}
.meshy-welcome .meshy-welcome-primary{display:inline-grid;background:var(--meshy-accent,#beef54);color:#0d0d0d}
.meshy-welcome-primary:hover{background:var(--meshy-accent-hover,#b1ed30)}
.meshy-welcome-primary>span{grid-area:1/1;display:inline-flex;align-items:center;justify-content:center;gap:6px}
.meshy-welcome-primary>span[data-off]{visibility:hidden}
@media (max-width:760px){.meshy-welcome-tools{grid-template-columns:repeat(2,minmax(0,1fr))}.meshy-welcome-hero p{max-width:62%}}
@media (max-width:690px){.meshy-welcome-title h2{font-size:21px}.meshy-welcome-title{gap:8px}.meshy-welcome-title .meshy-logo{width:26px;height:26px}.meshy-welcome-hero{padding:18px 18px 16px}.meshy-welcome-body{padding:14px 18px 16px}.meshy-welcome-hero p{max-width:60%;margin:6px 0 12px;font-size:13px}.meshy-welcome-hero-art{width:62%}.meshy-welcome-foot{padding:10px 18px}.meshy-welcome-card small{font-size:12px;line-height:18px}.meshy-welcome-tries,.meshy-welcome-tools{gap:8px}.meshy-welcome-tries{margin-bottom:16px}}
@media (max-width:545px){dialog.meshy-welcome{border-radius:18px}.meshy-welcome-tries{grid-template-columns:1fr;margin-bottom:14px}.meshy-welcome .meshy-welcome-card{flex-direction:row;align-items:center}.meshy-welcome-card-media{flex:none;width:104px;align-self:stretch;aspect-ratio:auto}.meshy-welcome-card-copy{flex:1;min-width:0}.meshy-welcome-hero p{max-width:none}.meshy-welcome-hero-art{width:100%;opacity:.35;-webkit-mask-image:none;mask-image:none}}
@media (max-width:385px){.meshy-welcome .meshy-welcome-more{font-size:12px}.meshy-welcome-title span{display:none}.meshy-welcome .meshy-welcome-star{gap:4px;padding:6px 9px;font-size:12px}}
@media (prefers-reduced-motion:reduce){.meshy-welcome :is(button,a),.meshy-welcome-card-media img{transition:none}.meshy-welcome :is(button,a):hover,.meshy-welcome-card:hover .meshy-welcome-card-media img{transform:none}}
.meshy-preset{transition:box-shadow .3s}
.meshy-preset[data-focus]{box-shadow:0 0 0 2px var(--meshy-accent,#beef54)}
button.meshy-textlink{appearance:none;margin:0;padding:0;border:0;background:none;font:inherit;cursor:pointer}
`;
function ensureWelcomeStyles() {
	if (typeof document === "undefined") return;
	const id = "meshy-dsh/welcome.css";
	let tag = document.querySelector(`style[data-plugin-css="${id}"]`);
	if (!tag) {
		tag = document.createElement("style");
		tag.dataset.plugin = "meshy-dsh";
		tag.dataset.pluginCss = id;
		document.head.append(tag);
	}
	if (tag.textContent !== CSS) tag.textContent = CSS;
}
ensureWelcomeStyles();

// src/client/studio-page.tsx
const LOW_CREDITS = 30;
function qr(text) {
	const code = qrcode(0, "M");
	code.addData(text);
	code.make();
	return code.createDataURL(6, 0);
}
function Identity({ t, page, line, pill, bare }) {
	const title = page ? t("accountTitle") : "Meshy";
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		className: bare ? "meshy-head" : "meshy-card meshy-head",
		children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
			className: "meshy-identity",
			children: [!page && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Logo, {}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "meshy-copy",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: "meshy-name",
					children: title
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: "meshy-muted",
					children: line
				})]
			})]
		}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
			className: "meshy-pill meshy-muted",
			children: [pill === "checking" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.StateDot, {
				state: "ongoing",
				size: 12
			}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-dot",
				"data-on": pill === "on" || void 0,
				"data-warn": pill === "warn" || void 0
			}), t(pill === "checking" ? "checking" : pill === "on" ? "signedIn" : pill === "warn" ? "unverified" : "signedOut")]
		})]
	});
}
function Alert({ children, action }) {
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		className: "meshy-alert",
		role: "alert",
		children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconWarningOutlineRegular, { size: 14 }),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "meshy-copy",
				style: { flex: 1 },
				children
			}),
			action
		]
	});
}
function UpdateNotice({ t, plugin, here }) {
	const openBundle = getOpenBundle();
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		className: "meshy-card meshy-update",
		children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
			className: "meshy-copy",
			children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
				className: "meshy-name meshy-pill",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: "meshy-dot",
					"data-on": true
				}), t("update.title", { version: plugin.update })]
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-muted meshy-small",
				children: t(here ? "update.hintHere" : "update.hint", { current: plugin.version })
			})]
		}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
			className: "meshy-actions",
			children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("a", {
				className: "meshy-link",
				href: `${RELEASES}/v${plugin.update}`,
				target: "_blank",
				rel: "noreferrer",
				children: [t("update.notes"), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconRightUpOutlineRegular, { size: 12 })]
			}), !here && openBundle && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				variant: "outline",
				onClick: () => openBundle("meshy-dsh"),
				children: t("update.open")
			})]
		})]
	});
}
/**
* A newer plugin release, told in one line above the Meshy page's bar, centred in the space already there: what is out,
* and "Update plugin", which opens the plugin page (where it is updated: uninstall, then add it again; that is its
* tooltip, and the plugin page says it in full). Laid over that space, so the page sits where it does with or without
* it. Closing it hides this version's notice until a later one is out.
*/
function UpdateLine({ t, plugin }) {
	const [hidden, setHidden] = (0, react.useState)(() => readHiddenUpdate(globalThis.localStorage));
	const version = updateToShow(plugin?.update, hidden);
	const openBundle = getOpenBundle();
	if (!version || !plugin) return null;
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		className: "meshy-update-line",
		children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-dot",
				"data-on": true,
				"aria-hidden": "true"
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-update-line-title",
				children: t("update.title", { version })
			}),
			openBundle && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				"aria-hidden": "true",
				children: "·"
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
				type: "button",
				title: t("update.hint", { current: plugin.version }),
				onClick: () => openBundle("meshy-dsh"),
				children: t("update.action")
			})] }),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
				type: "button",
				className: "meshy-update-line-close",
				"aria-label": t("update.hide"),
				title: t("update.hide"),
				onClick: () => {
					hideUpdate(globalThis.localStorage, version);
					setHidden(version);
				},
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeIcon, {
					name: "x",
					size: 12,
					stroke: 2
				})
			})
		]
	});
}
/** Settings -> Meshy and Plugins -> Meshy account & sign-in panel. */
let lastStatus;
const BALANCE_STORE = "meshy-dsh:balance";
function savedBalance() {
	try {
		const value = localStorage.getItem(BALANCE_STORE);
		return value !== null && Number.isFinite(Number(value)) ? Number(value) : null;
	} catch {
		return null;
	}
}
function rememberStatus(next) {
	lastStatus = next;
	try {
		const auth = next.cli ? next.auth : void 0;
		if (auth?.authenticated && typeof auth.balance === "number") localStorage.setItem(BALANCE_STORE, String(auth.balance));
		else if (auth && !auth.authenticated) localStorage.removeItem(BALANCE_STORE);
	} catch {}
}
function MeshyPanel({ t, view, place }) {
	const [status, setStatus] = (0, react.useState)(lastStatus);
	const [checking, setChecking] = (0, react.useState)(false);
	const plugin = usePlugin();
	const site = useSite();
	const [flow, setFlow] = (0, react.useState)();
	const [busy, setBusy] = (0, react.useState)(false);
	const [problem, setProblem] = (0, react.useState)(lastStatus && !lastStatus.cli ? { kind: "cli" } : void 0);
	const [copied, setCopied] = (0, react.useState)(false);
	const [confirmOut, setConfirmOut] = (0, react.useState)(false);
	const polling = (0, react.useRef)(0);
	(0, react.useEffect)(() => {
		if (status?.auth?.authenticated) setSite(status.auth.region);
	}, [status]);
	const refresh = (0, react.useCallback)(async () => {
		setChecking(true);
		readPlugin();
		let next;
		let problem;
		try {
			const read = await readForSignIn(authRevisionNow, () => api("meshy.status"));
			if (!read) return refresh();
			next = read.data;
			if (!next.cli) problem = { kind: "cli" };
			rememberStatus(next);
		} catch (err) {
			next = { cli: null };
			problem = {
				kind: "generic",
				message: String(err)
			};
		}
		setStatus(next);
		setProblem(problem);
		setChecking(false);
	}, []);
	(0, react.useEffect)(() => {
		if (view !== "summary") refresh();
		return () => {
			polling.current++;
		};
	}, [refresh, view]);
	if (view === "summary") return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("summary") });
	const signIn = async () => {
		setBusy(true);
		setProblem(void 0);
		try {
			const { status: code, data } = await api("meshy.login", { region: site });
			if (code !== 200) throw new Error(data.error ?? String(code));
			setFlow(data);
			const run = ++polling.current;
			const deadline = Date.now() + (data.expires_in ?? 600) * 1e3;
			while (run === polling.current) {
				if (Date.now() > deadline) {
					setFlow(void 0);
					setProblem({ kind: "expired" });
					return;
				}
				const done = await api("meshy.login.finish", { flow_id: data.flow_id });
				if (run !== polling.current) return;
				if (done.status === 202) continue;
				if (done.status !== 200) {
					setFlow(void 0);
					setProblem(/expir/i.test(done.data.error ?? "") ? { kind: "expired" } : {
						kind: "generic",
						message: done.data.error ?? String(done.status)
					});
					return;
				}
				setFlow(void 0);
				await refresh();
				notifyAuthChanged();
				return;
			}
		} catch (err) {
			setFlow(void 0);
			setProblem({
				kind: "generic",
				message: String(err?.message ?? err)
			});
		} finally {
			setBusy(false);
		}
	};
	const cancel = () => {
		polling.current++;
		setFlow(void 0);
		setBusy(false);
	};
	const signOut = async () => {
		setConfirmOut(false);
		setBusy(true);
		try {
			const { status: code, data } = await api("meshy.logout", {});
			if (code !== 200) throw new Error(data.error ?? String(code));
			await refresh();
			notifyAuthChanged();
		} catch (err) {
			setProblem({
				kind: "generic",
				message: String(err?.message ?? err)
			});
		} finally {
			setBusy(false);
		}
	};
	const copy = async () => {
		if (flow && await (0, _deepseek_ai_dsh_client_ui_primitives.writeClipboard)(flow.user_code)) {
			setCopied(true);
			setTimeout(() => setCopied(false), 1500);
		}
	};
	const auth = status?.auth;
	const signedIn = !!auth?.authenticated;
	const shownSite = auth?.region ?? site;
	const problemText = problem && (problem.kind === "expired" ? t("error.expired") : problem.kind === "cli" ? t("error.cli") : t("error.generic", { message: problem.message ?? "" }));
	const low = auth?.balance != null && auth.balance < LOW_CREDITS;
	const identity = status && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Identity, {
		t,
		page: view === "page",
		bare: Boolean(status.cli) && signedIn,
		line: signedIn ? `${t(`site.${shownSite}`)} · ${SITES[shownSite].host}` : t(view === "page" ? "summary" : "tagline"),
		pill: checking ? "checking" : !status.cli ? "off" : !signedIn ? "off" : auth.verified ? "on" : "warn"
	});
	const notice = plugin?.update ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(UpdateNotice, {
		t,
		plugin,
		here: view === "page" && place !== "sidebar"
	}) : null;
	const problemAlert = problem && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Alert, {
		action: problem.kind === "cli" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
			variant: "outline",
			size: "sm",
			onClick: refresh,
			children: t("refresh")
		}) : problem.kind === "expired" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
			variant: "outline",
			size: "sm",
			onClick: signIn,
			children: t("retry")
		}) : void 0,
		children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: problemText }), problem.kind === "cli" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
			className: "meshy-muted meshy-small",
			children: t("error.cliHint")
		})]
	});
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
		className: "meshy-root meshy-section",
		"aria-label": t("nav"),
		children: [
			notice,
			!status ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "meshy-card meshy-rows",
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Identity, {
					t,
					page: view === "page",
					bare: true,
					line: "\xA0",
					pill: "checking"
				})
			}) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
				!(status.cli && signedIn) && identity,
				problemAlert,
				status.cli && signedIn && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "meshy-card meshy-rows",
					children: [
						identity,
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", { className: "meshy-divider" }),
						!auth.verified && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Alert, { children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("unverified.hint") }) }),
						auth.account && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "meshy-row",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("account") }), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
								className: "meshy-account",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: auth.account.name ?? auth.account.email }), auth.account.name && auth.account.email && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "meshy-muted meshy-small",
									children: auth.account.email
								})]
							})]
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", { className: "meshy-divider" })] }),
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "meshy-row",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("credits") }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "meshy-amount",
								children: auth.balance === null ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "meshy-muted meshy-small",
									children: "—"
								}) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(CreditIcon, {}), auth.balance.toLocaleString()] })
							})]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", { className: "meshy-divider" }),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "meshy-row",
							style: { justifyContent: "flex-end" },
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "meshy-actions",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
									variant: "outline",
									disabled: busy,
									onClick: () => setConfirmOut(true),
									children: t("signOut")
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("a", {
									className: low ? "meshy-link meshy-accent" : "meshy-link",
									href: siteUrl(shownSite, "/pricing"),
									target: "_blank",
									rel: "noreferrer",
									children: [t("credits.get"), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconRightUpOutlineRegular, { size: 12 })]
								})]
							})
						})
					]
				}),
				status.cli && !signedIn && !flow && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "meshy-card meshy-rows",
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "meshy-row",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("site") }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.SegmentedControl, {
								id: "meshy-site",
								label: t("site"),
								value: site,
								disabled: busy,
								onChange: (value) => setSite(value),
								options: [{
									value: "global",
									label: `${t("site.global")} · meshy.ai`
								}, {
									value: "cn",
									label: `${t("site.cn")} · meshy.cn`
								}]
							})]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", { className: "meshy-divider" }),
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "meshy-row",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "meshy-muted",
								children: t("signIn.hint")
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
								variant: "primary",
								className: "meshy-accent",
								disabled: busy,
								onClick: signIn,
								children: t("signIn")
							})]
						})
					]
				}),
				flow && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "meshy-card meshy-signin",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("img", {
						className: "meshy-qr",
						src: qr(tagged(flow.verification_url)),
						alt: ""
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "meshy-copy",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "meshy-name",
								children: t("signIn.scan")
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "meshy-muted",
								children: t("signIn.scanHint", { host: SITES[site].host })
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
								className: "meshy-code",
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "meshy-muted",
										children: t("signIn.code")
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("code", { children: flow.user_code }),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
										label: copied ? t("copied") : t("copy"),
										side: "top",
										children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
											variant: "ghost",
											size: "sm",
											"aria-label": t("copy"),
											icon: copied ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconCheckOutlineRegular, { size: 14 }) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconCopyOutlineRegular, { size: 14 }),
											onClick: copy
										})
									})
								]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
								className: "meshy-waiting",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.StateDot, {
									state: "ongoing",
									size: 12
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.TextShimmer, {
									active: true,
									children: t("signIn.waiting")
								})]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "meshy-actions",
								style: { justifyContent: "flex-start" },
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("a", {
									className: "meshy-link meshy-accent",
									href: tagged(flow.verification_url),
									target: "_blank",
									rel: "noreferrer",
									children: [t("signIn.open"), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconRightUpOutlineRegular, { size: 12 })]
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
									variant: "outline",
									onClick: cancel,
									children: t("cancel")
								})]
							})
						]
					})]
				}),
				status.cli && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "meshy-foot meshy-muted meshy-small",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: plugin ? t("versions", {
						plugin: plugin.version,
						cli: status.cli.version
					}) : t("cli", { version: status.cli.version }) }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
						label: t("refresh"),
						side: "top",
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
							variant: "ghost",
							size: "sm",
							"aria-label": t("refresh"),
							disabled: busy || checking,
							icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconRefreshOutlineRegular, { size: 14 }),
							onClick: refresh
						})
					})]
				})
			] }),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Modal, {
				open: confirmOut,
				onClose: () => setConfirmOut(false),
				title: t("signOut.title"),
				closeLabel: t("close"),
				description: t("signOut.body"),
				footer: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "outline",
					onClick: () => setConfirmOut(false),
					children: t("cancel")
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "primary",
					onClick: signOut,
					children: t("signOut")
				})] })
			})
		]
	});
}
const PAGE_TABS = [
	"explore",
	"examples",
	"showcase",
	"assets"
];
/** How soon coming back to the window reads the account again. */
const STATUS_REFOCUS_MS = 15e3;
/**
* The account's status for the page: the last one read at once, read again whenever the
* sign-in changes, on `reload`, and on coming back to the window (credits bought on the website
* show then), at most once in STATUS_REFOCUS_MS.
*/
function usePageStatus() {
	const authRev = useAuthRevision();
	const [reads, setReads] = (0, react.useState)(0);
	const [status, setStatus] = (0, react.useState)(lastStatus);
	const readAt = (0, react.useRef)(0);
	(0, react.useEffect)(() => {
		const back = () => {
			if (document.visibilityState === "visible" && Date.now() - readAt.current > STATUS_REFOCUS_MS) setReads((n) => n + 1);
		};
		window.addEventListener("focus", back);
		document.addEventListener("visibilitychange", back);
		return () => {
			window.removeEventListener("focus", back);
			document.removeEventListener("visibilitychange", back);
		};
	}, []);
	(0, react.useEffect)(() => {
		readAt.current = Date.now();
		let live = true;
		readForSignIn(authRevisionNow, () => api("meshy.status")).then((read) => {
			if (!read) return;
			rememberStatus(read.data);
			if (live) setStatus(read.data);
		}).catch(() => {
			if (live) setStatus({ cli: null });
		});
		return () => {
			live = false;
		};
	}, [authRev, reads]);
	return [status, (0, react.useCallback)(() => setReads((n) => n + 1), [])];
}
/**
* The signed-in account behind the avatar, as the website header's avatar menu:
* who (the avatar, the name, the email), the rows in grey outline icons (account-menu.ts), then a secondary Log out button.
*/
function AvatarMenu({ t, auth, linkTo, plugin, onSettings, onSignOut }) {
	const [open, setOpen] = (0, react.useState)(false);
	const rootRef = (0, react.useRef)(null);
	const leaving = (0, react.useRef)(void 0);
	const show = () => {
		clearTimeout(leaving.current);
		setOpen(true);
	};
	const hide = () => {
		clearTimeout(leaving.current);
		leaving.current = setTimeout(() => setOpen(false), 160);
	};
	(0, react.useEffect)(() => () => clearTimeout(leaving.current), []);
	(0, react.useEffect)(() => {
		if (!open) return;
		const onKey = (event) => {
			if (event.key === "Escape") setOpen(false);
		};
		const onPointer = (event) => {
			if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false);
		};
		window.addEventListener("keydown", onKey);
		document.addEventListener("pointerdown", onPointer);
		return () => {
			window.removeEventListener("keydown", onKey);
			document.removeEventListener("pointerdown", onPointer);
		};
	}, [open]);
	const name = auth.account?.name ?? auth.account?.email ?? t("accountTitle");
	const email = auth.account?.name ? auth.account.email : null;
	const links = menuLinks(linkTo);
	const openBundle = getOpenBundle();
	const openPlugin = openBundle ? () => openBundle(PACKAGE) : onSettings;
	const attention = !auth.verified || Boolean(plugin?.update);
	const act = (run) => () => {
		setOpen(false);
		run();
	};
	const close = () => setOpen(false);
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		ref: rootRef,
		className: "meshy-avatar-menu",
		onPointerEnter: show,
		onPointerLeave: hide,
		children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
			type: "button",
			className: "meshy-avatar",
			"aria-label": t("accountTitle"),
			"aria-haspopup": "menu",
			"aria-expanded": open,
			onClick: () => setOpen((v) => !v),
			children: [name.charAt(0).toUpperCase(), attention && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-avatar-dot",
				"data-warn": !auth.verified || void 0
			})]
		}), open && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
			className: "meshy-menu",
			role: "menu",
			"aria-label": t("accountTitle"),
			children: [
				/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "meshy-menu-head",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "meshy-menu-avatar",
						"aria-hidden": "true",
						children: name.charAt(0).toUpperCase()
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
						className: "meshy-menu-who",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: "meshy-menu-name",
							children: name
						}), email && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: "meshy-menu-sub",
							children: email
						})]
					})]
				}),
				!auth.verified && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("p", {
					className: "meshy-menu-note",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "meshy-dot",
						"data-warn": true
					}), t("unverified.hint")]
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: "meshy-menu-group",
					children: MENU_ITEMS.map((item) => {
						switch (item) {
							case "profile": return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("a", {
								role: "menuitem",
								className: "meshy-menu-item",
								href: links.profile,
								target: "_blank",
								rel: "noreferrer",
								onClick: close,
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeIcon, {
										name: "creator",
										size: 18
									}),
									t("menu.profile"),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconRightUpOutlineRegular, { size: 12 })
								]
							}, item);
							case "plugin": return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
								type: "button",
								role: "menuitem",
								className: "meshy-menu-item",
								onClick: act(openPlugin),
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeIcon, {
										name: "puzzle",
										size: 18,
										stroke: 1.5
									}),
									t("menu.plugin"),
									attention && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "meshy-dot",
										"data-on": auth.verified || void 0,
										"data-warn": !auth.verified || void 0
									})
								]
							}, item);
							case "star": return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("a", {
								role: "menuitem",
								className: "meshy-menu-item",
								href: "https://github.com/meshy-dev/meshy-dsh",
								target: "_blank",
								rel: "noreferrer",
								onClick: close,
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeIcon, {
										name: "github",
										size: 18,
										stroke: 1.5
									}),
									t("page.star"),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconRightUpOutlineRegular, { size: 12 })
								]
							}, item);
							case "about": return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("a", {
								role: "menuitem",
								className: "meshy-menu-item",
								href: links.about,
								target: "_blank",
								rel: "noreferrer",
								onClick: close,
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeIcon, {
										name: "info",
										size: 18,
										stroke: 1.5
									}),
									t("menu.about"),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconRightUpOutlineRegular, { size: 12 })
								]
							}, item);
						}
					})
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: "meshy-menu-foot",
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
						type: "button",
						role: "menuitem",
						className: "meshy-menu-out",
						onClick: act(onSignOut),
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeIcon, {
							name: "logout",
							size: 14,
							stroke: 1.5
						}), t("signOut")]
					})
				})
			]
		})]
	});
}
function PageHeader({ t, tab, onTab, onAccount, onSignOut, status, linkTo, plugin }) {
	const auth = status?.auth;
	const [lastBalance] = (0, react.useState)(savedBalance);
	let account;
	if (!status) account = /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
		className: "meshy-bar-credits",
		"aria-hidden": "true",
		children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)(CreditIcon, {}),
			lastBalance === null ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-skeleton",
				style: {
					width: "3ch",
					height: 18
				}
			}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-credit-num",
				children: lastBalance.toLocaleString()
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-credit-plus",
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeIcon, {
					name: "plus",
					size: 16
				})
			})
		]
	}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
		className: "meshy-skeleton",
		"data-round": true,
		"aria-hidden": "true",
		style: {
			width: 32,
			height: 32
		}
	})] });
	else if (status.cli && auth?.authenticated) account = /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("a", {
		className: "meshy-bar-credits",
		href: siteUrl(linkTo, "/pricing"),
		target: "_blank",
		rel: "noreferrer",
		title: t("credits.get"),
		children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)(CreditIcon, {}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-credit-num",
				children: auth.balance === null ? "—" : auth.balance.toLocaleString()
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-credit-plus",
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeIcon, {
					name: "plus",
					size: 16
				})
			})
		]
	}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(AvatarMenu, {
		t,
		auth,
		linkTo,
		plugin,
		onSettings: onAccount,
		onSignOut
	})] });
	else account = /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
		type: "button",
		className: "meshy-bar-text",
		onClick: onAccount,
		children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
			className: "meshy-dot",
			"data-warn": !status.cli || void 0
		}), t(status.cli ? "signedOut" : "error.cli")]
	}), status.cli && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
		type: "button",
		className: "meshy-bar-primary",
		onClick: onAccount,
		children: t("signIn")
	})] });
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("header", {
		className: "meshy-bar",
		children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)(UpdateLine, {
				t,
				plugin
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
				className: "meshy-bar-brand",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Logo, {}), "Meshy"]
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("nav", {
				className: "meshy-bar-tabs",
				"aria-label": t("nav"),
				children: PAGE_TABS.map((id) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
					type: "button",
					"data-label": t(`tabs.${id}`),
					"aria-current": tab === id ? "page" : void 0,
					onClick: () => onTab(id),
					children: t(`tabs.${id}`)
				}, id))
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "meshy-bar-account",
				children: account
			})
		]
	});
}
const RETENTION_DAYS = 3;
function expired(item, now, days) {
	if (typeof item.expiresAt === "number" && item.expiresAt > 0) return item.expiresAt <= now;
	const at = item.createdAt ?? 0;
	return at > 0 && now - at >= days * 864e5;
}
/**
* A motion clip's line on its card: its type and length (`Text to motion · 3 s`), or only its length
* when the title already names the type (a video to motion has no prompt). Null for other tasks.
*/
function libraryMotion(item, title, locale) {
	if (!item.motion) return null;
	return title.startsWith(resourceLabel(item.resource, locale)) ? motionLength(item.motion, locale) : motionLabel(item, locale);
}
/** A library title; tasks with no prompt or name (image to 3D, rigging) get their time to tell them apart. */
function libraryTitle(item, maxLen, locale) {
	const title = titleOf(item, maxLen, locale);
	const at = item.createdAt ?? item.finishedAt;
	if (!at || title !== resourceLabel(item.resource, locale)) return title;
	return `${title} · ${new Date(at).toLocaleString(locale === "zh" ? "zh-CN" : "en-US", {
		month: "short",
		day: "numeric",
		hour: "2-digit",
		minute: "2-digit"
	})}`;
}
function LibraryThumb({ src, title }) {
	const [failed, setFailed] = (0, react.useState)(false);
	if (!src || failed) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MeshyGlyph, { size: 28 });
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("img", {
		src,
		alt: title,
		loading: "lazy",
		draggable: false,
		onError: () => setFailed(true)
	});
}
/** While one of them runs, the list is read again this often, for at most `RECENT_POLL_FOR_MS`. */
const RECENT_POLL_MS = 6e3;
const RECENT_POLL_FOR_MS = 6e5;
const ASSET_SECTIONS = ["models", "images"];
const SECTION_ICONS = {
	models: "cube",
	images: "photo"
};
const MODEL_TABS = [
	"all",
	"untextured",
	"textured",
	"animation"
];
const MODEL_TAB_ICONS = {
	all: "gridDots",
	untextured: "cube",
	textured: "textured",
	animation: "animation"
};
/** Six rows of the widest grid, as the ChatGPT app pages them. */
const ASSETS_PAGE_SIZE = 24;
/** The last list read and the sign-in it was read under, shown at once when My assets opens while it is read afresh. */
let lastLibrary;
/**
* Read the account's recent generations and keep them as `lastLibrary`; undefined, with nothing
* kept, when the sign-in changed while they were read (they are the previous account's).
*/
async function readLibrary(forceRefresh = false) {
	const qs = new URLSearchParams({ limit: "30" });
	if (forceRefresh) qs.set("refresh", "1");
	const authRev = authRevisionNow();
	const read = await readForSignIn(authRevisionNow, () => api(`meshy.library?${qs.toString()}`));
	if (!read) return void 0;
	const { status, data } = read;
	if (status !== 200) throw new Error(data?.error ?? String(status));
	lastLibrary = {
		authRev,
		items: Array.isArray(data?.items) ? data.items : [],
		authenticated: data?.authenticated !== false,
		days: typeof data?.retentionDays === "number" && data.retentionDays > 0 ? data.retentionDays : RETENTION_DAYS
	};
	return lastLibrary;
}
/**
* The model filter a task falls under, as near as the task list tells: rigging, animation and
* motion clips (text or video to motion) are animations, a Text to 3D preview is untextured, every
* other model is textured.
*/
function modelTabOf(item) {
	if (item.resource === "rig" || item.resource === "animate" || item.motion) return "animation";
	return item.type === "text-to-3d-preview" ? "untextured" : "textured";
}
/**
* My assets, as the ChatGPT app's: Models or Images, the
* model filters, then square tiles with their title, state and date, newest first, a page at a
* time. The list is the account's recent generations, which Meshy keeps for a few days. A finished
* one opens its preview, and offers to start a new session with it.
*/
function MyAssets({ t, onCreate }) {
	const locale = detectLocale(t);
	const authRev = useAuthRevision();
	const [cached] = (0, react.useState)(() => lastLibrary?.authRev === authRev ? lastLibrary : void 0);
	const [items, setItems] = (0, react.useState)(cached?.items ?? []);
	const [days, setDays] = (0, react.useState)(cached?.days ?? RETENTION_DAYS);
	const [authenticated, setAuthenticated] = (0, react.useState)(cached?.authenticated ?? true);
	const [loading, setLoading] = (0, react.useState)(true);
	const [loaded, setLoaded] = (0, react.useState)(Boolean(cached));
	const [error, setError] = (0, react.useState)(false);
	const [preview, setPreview] = (0, react.useState)(null);
	const [copiedId, setCopiedId] = (0, react.useState)(null);
	const [shownAt] = (0, react.useState)(() => Date.now());
	const [section, setSection] = (0, react.useState)("models");
	const [tab, setTab] = (0, react.useState)("all");
	const [page, setPage] = (0, react.useState)(1);
	const loadLibrary = (0, react.useCallback)(async (forceRefresh = false) => {
		setLoading(true);
		setError(false);
		try {
			const next = await readLibrary(forceRefresh);
			if (!next) return;
			setAuthenticated(next.authenticated);
			setItems(next.items);
			setDays(next.days);
		} catch {
			setError(true);
		} finally {
			setLoading(false);
			setLoaded(true);
		}
	}, []);
	(0, react.useEffect)(() => {
		loadLibrary(false);
	}, [loadLibrary, authRev]);
	const live = (0, react.useMemo)(() => {
		const now = Date.now();
		const seen = /* @__PURE__ */ new Set();
		return items.filter((it) => {
			if (seen.has(it.taskId)) return false;
			seen.add(it.taskId);
			return kindOf(it) && !expired(it, now, days) && phaseOf({ status: it.status }) !== "canceled";
		});
	}, [items, days]);
	const assets = live.filter((it) => kindOf(it) === (section === "models" ? "model" : "image") && (section === "images" || tab === "all" || modelTabOf(it) === tab));
	const pages = Math.max(1, Math.ceil(assets.length / ASSETS_PAGE_SIZE));
	const shownPage = Math.min(page, pages);
	const shown = assets.slice((shownPage - 1) * ASSETS_PAGE_SIZE, shownPage * ASSETS_PAGE_SIZE);
	const running = live.some((it) => phaseOf({ status: it.status }) === "active");
	const plan = usePlan(live.some((it) => it.withheld));
	const opens = (item) => modelAccess(item.withheld, plan) === "open";
	const signInAsked = useSignInAsked();
	(0, react.useEffect)(() => {
		if (signInAsked) setPreview(null);
	}, [signInAsked]);
	(0, react.useEffect)(() => {
		if (!running || loading || Date.now() - shownAt > RECENT_POLL_FOR_MS) return;
		const timer = setTimeout(() => {
			loadLibrary(true);
		}, RECENT_POLL_MS);
		return () => clearTimeout(timer);
	}, [
		running,
		loading,
		shownAt,
		loadLibrary
	]);
	const useInNewSession = async (item) => {
		const target = {
			taskId: item.taskId,
			resource: item.resource,
			title: titleOf(item, 56, locale)
		};
		const prompt = actionPrompt(kindOf(item) === "image" ? "imageTo3d" : item.motion ? "applyMotion" : "useInSession", target, locale);
		const startSession = getStartSession();
		if (startSession) {
			startSession(prompt);
			return;
		}
		if (await (0, _deepseek_ai_dsh_client_ui_primitives.writeClipboard)(prompt)) {
			setCopiedId(item.taskId);
			setTimeout(() => setCopiedId((cur) => cur === item.taskId ? null : cur), 1600);
		}
	};
	const previewKind = preview ? kindOf(preview) : null;
	const dateOf = (at) => new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : "en-US", { dateStyle: "medium" }).format(at);
	const pick = (next) => {
		next();
		setPage(1);
	};
	let body;
	if (!loaded) body = /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
		className: "meshy-assets-wait",
		children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeIcon, {
			name: "loader",
			size: 20,
			className: "meshy-spin"
		})
	});
	else if (error) body = /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
		className: "meshy-assets-error",
		children: t("assets.error")
	});
	else if (!authenticated || assets.length === 0) body = /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		className: "meshy-assets-empty",
		children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-assets-empty-icon",
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeIcon, {
					name: SECTION_ICONS[section],
					size: 24,
					stroke: 1.5
				})
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
				className: "meshy-assets-empty-title",
				children: t("assets.emptyTitle")
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
				className: "meshy-assets-empty-body",
				children: t(!authenticated ? "assets.signedOut" : section === "models" ? "assets.emptyModels" : "assets.emptyImages")
			}),
			authenticated && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PillButton, {
				primary: true,
				onClick: onCreate,
				children: t("home.banner.start")
			})
		]
	});
	else body = /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
		/* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
			className: "meshy-recent meshy-assets-grid",
			children: shown.map((item) => {
				const phase = phaseOf({ status: item.status });
				const title = libraryTitle(item, 48, locale);
				const state = phase === "done" ? null : phase === "active" && typeof item.progress === "number" ? `${t("sidebar.status.active")} ${Math.round(item.progress)}%` : t(`sidebar.status.${phase}`);
				const motion = libraryMotion(item, title, locale);
				const use = item.motion ? t("action.applyMotion") : t("library.use");
				return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", {
					className: "meshy-recent-tile",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						className: "meshy-recent-open",
						"aria-label": title,
						disabled: phase !== "done",
						onClick: () => setPreview(item),
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(LibraryThumb, {
							src: item.thumbnail,
							title
						})
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "meshy-recent-info",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
							className: "meshy-recent-text",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "meshy-recent-title",
								children: title
							}), (state || motion || item.createdAt) && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "meshy-recent-meta",
								children: [
									state,
									motion,
									item.createdAt ? dateOf(item.createdAt) : null
								].filter(Boolean).join(" · ")
							})]
						}), phase === "done" && opens(item) && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							className: "meshy-recent-action",
							"aria-label": copiedId === item.taskId ? t("copied") : use,
							title: copiedId === item.taskId ? t("copied") : use,
							onClick: () => {
								useInNewSession(item);
							},
							children: copiedId === item.taskId ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconCheckOutlineRegular, { size: 16 }) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconNewChatOutlineRegular, { size: 16 })
						})]
					})]
				}, `${item.resource}:${item.taskId}`);
			})
		}),
		pages > 1 && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
			className: "meshy-assets-pager",
			children: [
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(PillButton, {
					onClick: () => setPage(shownPage - 1),
					disabled: shownPage <= 1,
					children: t("assets.previous")
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("assets.page", {
					page: shownPage,
					pages
				}) }),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(PillButton, {
					onClick: () => setPage(shownPage + 1),
					disabled: shownPage >= pages,
					children: t("assets.next")
				})
			]
		}),
		/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
			className: "meshy-assets-count",
			children: `${t(assets.length === 1 ? "assets.countOne" : "assets.count", { count: assets.length })} · ${t("assets.retention", { days })}`
		})
	] });
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
		className: "meshy-assets",
		"aria-labelledby": "meshy-assets-title",
		children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", {
				id: "meshy-assets-title",
				className: "meshy-sr-only",
				children: t("tabs.assets")
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "meshy-asset-pills",
				children: [ASSET_SECTIONS.map((item) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
					type: "button",
					className: "meshy-asset-pill",
					"aria-pressed": item === section,
					onClick: () => pick(() => setSection(item)),
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeIcon, {
						name: SECTION_ICONS[item],
						size: 16,
						stroke: 1.8
					}), t(`assets.${item}`)]
				}, item)), section === "models" && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: "meshy-asset-pills-sep",
					"aria-hidden": "true"
				}), MODEL_TABS.map((item) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
					type: "button",
					className: "meshy-asset-pill",
					"aria-pressed": item === tab,
					onClick: () => pick(() => setTab(item)),
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeIcon, {
						name: MODEL_TAB_ICONS[item],
						size: 16,
						stroke: 1.8
					}), t(`assets.${item}`)]
				}, item))] })]
			}),
			body,
			preview && previewKind === "image" && preview.thumbnail && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.ImageLightbox, {
				src: preview.thumbnail,
				alt: libraryTitle(preview, 80, locale),
				labels: {
					dialog: libraryTitle(preview, 80, locale),
					close: t("close")
				},
				onClose: () => setPreview(null)
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Modal, {
				open: preview !== null && previewKind === "model",
				onClose: () => setPreview(null),
				title: preview ? libraryTitle(preview, 80, locale) : t("library.modalTitle"),
				closeLabel: t("close"),
				className: "meshy-root meshy-modal",
				footer: preview && opens(preview) ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "outline",
					onClick: () => setPreview(null),
					children: t("close")
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					className: "meshy-accent",
					onClick: () => {
						const target = preview;
						setPreview(null);
						useInNewSession(target);
					},
					children: preview.motion ? t("action.applyMotion") : t("library.use")
				})] }) : void 0,
				children: preview && previewKind === "model" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: "meshy-modal-viewer",
					children: !opens(preview) ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(WithheldStage, {
						t,
						taskId: preview.taskId,
						resource: preview.resource,
						onAvailable: () => {
							setPreview({
								...preview,
								withheld: false
							});
							loadLibrary(true);
						}
					}) : motionWithoutModel(preview) ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "meshy-overlay",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: "meshy-name",
							children: motionLabel(preview, locale)
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: "meshy-small meshy-muted",
							children: t("motion.note")
						})]
					}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(StageViewer, {
						source: {
							kind: "task",
							resource: preview.resource,
							taskId: preview.taskId
						},
						variants: preview.variants,
						t
					})
				})
			})
		]
	});
}
function HomeSuggestions({ t, site, onUse }) {
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
		className: "meshy-suggest",
		children: SUGGESTIONS.map(({ id, cover }) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("li", { children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
			type: "button",
			className: "meshy-suggest-item",
			onClick: () => onUse(id),
			children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-suggest-cover",
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("img", {
					src: mediaUrl(site, cover),
					alt: "",
					draggable: false
				})
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t(`home.suggest.${id}`) })]
		}) }, id))
	});
}
/**
* The ChatGPT app's video layer: the page dimmed around what it shows, with a close button on it.
* Escape, the close button or a click on the dimmed page closes it.
*/
function MediaLayer({ t, label, onClose, children }) {
	const closeRef = (0, react.useRef)(null);
	const pressedBackdrop = (0, react.useRef)(false);
	(0, react.useEffect)(() => {
		const back = document.activeElement;
		closeRef.current?.focus();
		const onKey = (event) => {
			if (event.key === "Escape") onClose();
		};
		window.addEventListener("keydown", onKey);
		return () => {
			window.removeEventListener("keydown", onKey);
			back?.focus?.();
		};
	}, [onClose]);
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
		className: "meshy-video-layer",
		role: "dialog",
		"aria-modal": "true",
		"aria-label": label,
		onPointerDown: (event) => {
			pressedBackdrop.current = event.target === event.currentTarget;
		},
		onClick: (event) => {
			if (event.target === event.currentTarget && pressedBackdrop.current) onClose();
		},
		children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
			className: "meshy-video",
			children: [children, /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
				ref: closeRef,
				type: "button",
				className: "meshy-video-close",
				"aria-label": t("close"),
				onClick: onClose,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeIcon, {
					name: "x",
					size: 20
				})
			})]
		})
	});
}
/** The intro video in the media layer, muted and playing on its own. */
function VideoPanel({ t, src, label, onClose }) {
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MediaLayer, {
		t,
		label,
		onClose,
		children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("video", {
			src,
			autoPlay: true,
			muted: true,
			playsInline: true,
			controls: true
		})
	});
}
/** A section's heading, and the line under it where it has one. */
function HomeHeading({ id, title, subtitle }) {
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		className: "meshy-home-heading",
		children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", {
			id,
			className: "meshy-h2",
			children: title
		}), subtitle && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", { children: subtitle })]
	});
}
const STEP_ICONS = {
	1: "message2",
	2: "wand",
	3: "download"
};
/** Three numbered cards: what to ask, what the agent does, where the model goes. */
function HomeSteps({ t }) {
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
		className: "meshy-block",
		"aria-labelledby": "meshy-how",
		children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeHeading, {
			id: "meshy-how",
			title: t("home.how")
		}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("ol", {
			className: "meshy-steps",
			children: [
				1,
				2,
				3
			].map((n) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", {
				className: "meshy-step",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: "meshy-step-n",
					children: n
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
					className: "meshy-step-copy",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
						className: "meshy-step-title",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeIcon, {
							name: STEP_ICONS[n],
							stroke: 1.8
						}), t(`home.how.${n}.title`)]
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "meshy-step-body",
						children: t(`home.how.${n}.body`)
					})]
				})]
			}, n))
		})]
	});
}
/** The ChatGPT app's pill button: lime for the one thing to do, outlined for the rest. */
function PillButton({ primary, icon, disabled, onClick, children }) {
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
		type: "button",
		className: "meshy-pill-btn",
		"data-primary": primary || void 0,
		disabled,
		onClick,
		children: [icon, children]
	});
}
function HomeBanner({ t, site, onStart, onExamples }) {
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
		className: "meshy-start",
		children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("img", {
			src: mediaUrl(site, BANNER_ART),
			alt: "",
			loading: "lazy",
			draggable: false
		}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
			className: "meshy-start-copy",
			children: [
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: "meshy-start-eyebrow",
					children: t("home.banner.eyebrow")
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", { children: t("home.banner.title") }),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", { children: t("home.banner.body") }),
				/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "meshy-start-actions",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(PillButton, {
						primary: true,
						icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeIcon, { name: "arrowRight" }),
						onClick: onStart,
						children: t("home.banner.start")
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PillButton, {
						onClick: onExamples,
						children: t("home.banner.examples")
					})]
				})
			]
		})]
	});
}
/**
* The example gallery: a category rail (sticky beside the cards on a wide page, a chip row on a
* narrow one) and one card per example, whose button starts it.
*/
function HomePresets({ t, site, onUse, sectionRef, focus }) {
	const [filter, setFilter] = (0, react.useState)(() => {
		const preset = PRESETS.find((p) => p.id === focus);
		return !preset || "featured" in preset && preset.featured ? "all" : preset.category;
	});
	(0, react.useEffect)(() => {
		const card = focus && sectionRef.current?.querySelector(`[data-preset="${focus}"]`);
		if (!card) return;
		card.scrollIntoView({
			block: "center",
			behavior: reducedMotion() ? "auto" : "smooth"
		});
		card.dataset.focus = "";
		const done = setTimeout(() => {
			delete card.dataset.focus;
		}, 2400);
		return () => clearTimeout(done);
	}, [focus, sectionRef]);
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
		ref: sectionRef,
		className: "meshy-block meshy-presets",
		"aria-labelledby": "meshy-presets",
		children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeHeading, {
			id: "meshy-presets",
			title: t("home.presets")
		}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
			className: "meshy-presets-body",
			children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
				className: "meshy-rail",
				"aria-label": t("home.presets.filter"),
				children: PRESET_FILTERS.map((item) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("li", { children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
					type: "button",
					className: "meshy-rail-item",
					"aria-pressed": item === filter,
					onClick: () => setFilter(item),
					children: t(`home.cat.${item}`)
				}) }, item))
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
				className: "meshy-preset-list",
				children: filterPresets(PRESETS, filter).map((preset) => {
					const title = t(`home.preset.${preset.id}.title`);
					return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", {
						className: "meshy-preset",
						"data-preset": preset.id,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: "meshy-preset-cover",
							"data-fit": "fit" in preset ? preset.fit : void 0,
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("img", {
								src: mediaUrl(site, preset.cover),
								alt: title,
								loading: "lazy",
								draggable: false
							})
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
							className: "meshy-preset-text",
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", { children: title }),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", { children: t(`home.preset.${preset.id}.body`) }),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "meshy-tag",
									children: t(`home.cat.${preset.category}`)
								}) }),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "meshy-preset-cta",
									children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PillButton, {
										primary: true,
										icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeIcon, { name: "sparkles" }),
										onClick: () => onUse(preset),
										children: t("home.presets.tryThis")
									})
								})
							]
						})]
					}, preset.id);
				})
			})]
		})]
	});
}
const TIP_ICONS = {
	skills: "messageCircle",
	formats: "box",
	credits: "gift"
};
const TIP_VALUES = {
	credits: 100,
	models: 5
};
/** Three short tips, each a line or two. */
function HomeTips({ t }) {
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
		className: "meshy-block",
		"aria-labelledby": "meshy-tips",
		children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeHeading, {
			id: "meshy-tips",
			title: t("home.tips")
		}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
			className: "meshy-tips",
			children: [
				"skills",
				"formats",
				"credits"
			].map((id) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", {
				className: "meshy-tip",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeIcon, {
					name: TIP_ICONS[id],
					size: 20,
					stroke: 1.8
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
					className: "meshy-step-copy",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "meshy-tip-title",
						children: t(`home.tips.${id}.title`, TIP_VALUES)
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "meshy-step-body",
						children: t(`home.tips.${id}.body`, TIP_VALUES)
					})]
				})]
			}, id))
		})]
	});
}
/**
* The Showcase tab: the best work made with Meshy, as DrawAI shows its own: a picture and its name,
* the turntable on hover, and a click opens it large. Nothing here asks for one like it. The works with a
* model come first, then those shown by their film only (WORK_GROUPS).
*/
function HomeShowcase({ t, site }) {
	const [open, setOpen] = (0, react.useState)();
	const close = (0, react.useCallback)(() => setOpen(void 0), []);
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
		/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", {
			id: "meshy-showcase-title",
			className: "meshy-sr-only",
			children: t("tabs.showcase")
		}),
		WORK_GROUPS.map((group) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
			className: "meshy-block",
			"aria-labelledby": `meshy-works-${group.id}`,
			children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeHeading, {
				id: `meshy-works-${group.id}`,
				title: t(`home.work.group.${group.id}`)
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
				className: "meshy-works",
				children: group.works.map((work) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(WorkCard, {
					t,
					site,
					work,
					onOpen: () => setOpen(work)
				}, work.id))
			})]
		}, group.id)),
		open && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(WorkPreview, {
			t,
			site,
			work: open,
			onClose: close
		})
	] });
}
const reducedMotion = () => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** A work's still, in a box of its final size whether or not the picture is published or loaded yet. */
function WorkStill({ site, work, alt }) {
	const image = workMediaUrl(site, work.image);
	return image ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("img", {
		src: image,
		alt,
		loading: "lazy",
		draggable: false
	}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MeshyGlyph, { size: 28 });
}
/** DrawAI's play and pause marks (its creatorIcon, filled, as on its cards). */
const PLAY_MARKS = {
	play: "M7 4v16l12-8z",
	pause: "M7 5h3v14H7zM14 5h3v14h-3z"
};
function PlayMark({ name }) {
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
		width: 11,
		height: 11,
		viewBox: "0 0 24 24",
		fill: "currentColor",
		stroke: "currentColor",
		strokeWidth: 1.8,
		strokeLinecap: "round",
		strokeLinejoin: "round",
		"aria-hidden": "true",
		focusable: "false",
		children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: PLAY_MARKS[name] })
	});
}
/** Seconds as DrawAI's player shows them: m:ss. */
const clock = (seconds) => {
	const s = Math.max(0, Math.floor(seconds || 0));
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
/** Each turntable's length, read once from its own metadata (a few KB: the files start with it). */
const videoLengths = /* @__PURE__ */ new Map();
function useVideoLength(src) {
	const [length, setLength] = (0, react.useState)(() => src ? videoLengths.get(src) : void 0);
	(0, react.useEffect)(() => {
		if (!src) return;
		const known = videoLengths.get(src);
		if (known !== void 0) {
			setLength(known);
			return;
		}
		const probe = document.createElement("video");
		probe.preload = "metadata";
		probe.muted = true;
		const stop = () => {
			probe.removeAttribute("src");
			probe.load();
		};
		const read = () => {
			if (Number.isFinite(probe.duration) && probe.duration > 0) {
				videoLengths.set(src, probe.duration);
				setLength(probe.duration);
			}
			stop();
		};
		probe.addEventListener("loadedmetadata", read, { once: true });
		probe.src = src;
		return () => {
			probe.removeEventListener("loadedmetadata", read);
			stop();
		};
	}, [src]);
	return length;
}
/**
* One work: only its still, and the turntable over it while the pointer is on it. A work with a model shows no
* player control (it is not a video to watch, its preview turns the model); a film's card keeps DrawAI's.
*/
function WorkCard({ t, site, work, onOpen }) {
	const title = t(`home.work.${work.id}.title`);
	const video = workMediaUrl(site, work.video);
	const hasModel = work.models.length > 0;
	const control = !!video && !hasModel;
	const length = useVideoLength(control ? video : null);
	const [playing, setPlaying] = (0, react.useState)(false);
	const videoRef = (0, react.useRef)(null);
	const fillRef = (0, react.useRef)(null);
	/** How far it has played, m:ss; the page renders again only when the second changes. */
	const [elapsed, setElapsed] = (0, react.useState)("0:00");
	(0, react.useEffect)(() => {
		if (!playing || !control) return;
		let frame = 0;
		const tick = () => {
			const v = videoRef.current;
			if (v && v.duration > 0) {
				if (fillRef.current) fillRef.current.style.transform = `scaleX(${Math.min(1, v.currentTime / v.duration)})`;
				setElapsed(clock(v.currentTime));
			}
			frame = requestAnimationFrame(tick);
		};
		frame = requestAnimationFrame(tick);
		return () => {
			cancelAnimationFrame(frame);
			if (fillRef.current) fillRef.current.style.transform = "";
			setElapsed("0:00");
		};
	}, [playing, control]);
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("li", { children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
		type: "button",
		className: "meshy-work-open",
		"aria-label": hasModel ? t("home.work.withModel", { title }) : video ? t("home.work.withTurntable", { title }) : title,
		onClick: () => {
			setPlaying(false);
			onOpen();
		},
		onPointerEnter: video ? (e) => {
			if (e.pointerType === "mouse" && !reducedMotion()) setPlaying(true);
		} : void 0,
		onPointerLeave: video ? () => setPlaying(false) : void 0,
		children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
			className: "meshy-work-cover",
			children: [
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(WorkStill, {
					site,
					work,
					alt: title
				}),
				playing && video && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("video", {
					ref: videoRef,
					src: video,
					muted: true,
					loop: true,
					autoPlay: true,
					playsInline: true,
					disablePictureInPicture: true,
					disableRemotePlayback: true,
					"aria-hidden": "true",
					onError: () => setPlaying(false)
				}),
				control && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: "meshy-work-play",
					"data-on": playing ? "" : void 0,
					"aria-hidden": "true",
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
						className: "meshy-work-pill",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
								className: "meshy-work-mark",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(PlayMark, { name: "play" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PlayMark, { name: "pause" })]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "meshy-work-track",
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { ref: fillRef })
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
								className: "meshy-work-time",
								style: length === void 0 ? { visibility: "hidden" } : void 0,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "meshy-work-elapsed",
									children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [elapsed, "\xA0/\xA0"] })
								}), clock(length ?? 0)]
							})
						]
					})
				})
			]
		}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
			className: "meshy-work-caption",
			children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("strong", { children: title })
		})]
	}) });
}
/**
* A work opened large: its model to turn, else its turntable looping, else its still, with what it is and how it was
* made. A work with several models opens on its first, with a row along the bottom to switch; all their files come
* down while it is open, one model drawn at a time (WorkModel), and the row shows where each file stands.
*/
function WorkPreview({ t, site, work, onClose }) {
	const title = t(`home.work.${work.id}.title`);
	const models = work.models;
	const [shown, setShown] = (0, react.useState)(() => firstModel(work));
	const [states, setStates] = (0, react.useState)({});
	const onState = (0, react.useCallback)((id, state) => setStates((all) => ({
		...all,
		[id]: state
	})), []);
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MediaLayer, {
		t,
		label: title,
		onClose,
		children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
			className: "meshy-work-preview",
			children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "meshy-work-preview-media",
				children: [shown ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(WorkModel, {
					t,
					site,
					work,
					shown,
					states,
					onState,
					title
				}) : work.film ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(WorkFilm, {
					t,
					site,
					work,
					title
				}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(WorkBackdrop, {
					site,
					work,
					title
				}), shown && models.length > 1 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ModelPicker, {
					t,
					site,
					work: work.id,
					models,
					states,
					picked: shown,
					onPick: setShown
				})]
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "meshy-work-preview-text",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", { children: title }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", { children: t(`home.work.${work.id}.body`, { models: listModels(work, t) }) })]
			})]
		})
	});
}
/** A small clock: a model waiting its turn to come down. */
function WaitMark() {
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("svg", {
		width: 10,
		height: 10,
		viewBox: "0 0 24 24",
		fill: "none",
		stroke: "currentColor",
		strokeWidth: 2.6,
		strokeLinecap: "round",
		strokeLinejoin: "round",
		"aria-hidden": "true",
		focusable: "false",
		children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", {
			cx: "12",
			cy: "12",
			r: "9"
		}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M12 7v5l3 2" })]
	});
}
/**
* The row to switch between a work's models, along the bottom of its preview: each model's still only (its name is
* its accessible name and tooltip), the shown one ringed. Where each one's file stands shows on its still: in colour
* once it is down; grey with a bar filling while it comes down; grey with a clock while it waits; grey with "!" if it
* failed (and said to screen readers). It stays above the loading overlay (later in the media box), so a model can
* be switched while one loads.
*/
function ModelPicker({ t, site, work, models, states, picked, onPick }) {
	const uid = (0, react.useId)();
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
		className: "meshy-model-picker",
		role: "group",
		"aria-label": t(`home.work.${work}.models`),
		children: models.map((m) => {
			const thumb = m.thumb ? workMediaUrl(site, m.thumb) : null;
			const word = t(`home.work.${work}.model.${m.id}`);
			const name = word.charAt(0).toLocaleUpperCase() + word.slice(1);
			const state = states[m.id] ?? { status: "queued" };
			const share = state.status === "loading" && state.progress && state.progress[1] > 0 ? Math.min(1, state.progress[0] / state.progress[1]) : 0;
			const note = state.status === "loading" ? t("home.work.modelLoading", { percent: Math.round(share * 100) }) : t(`home.work.model.${state.status}`);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
				type: "button",
				"aria-pressed": m.id === picked,
				"aria-label": name,
				title: name,
				"aria-describedby": `${uid}-${m.id}`,
				"data-status": state.status,
				onClick: () => onPick(m.id),
				children: [
					thumb && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("img", {
						src: thumb,
						alt: "",
						draggable: false
					}),
					state.status === "loading" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "meshy-model-bar",
						"aria-hidden": "true",
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { style: { transform: `scaleX(${share})` } })
					}),
					state.status === "queued" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "meshy-model-mark",
						"aria-hidden": "true",
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(WaitMark, {})
					}),
					state.status === "failed" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "meshy-model-mark",
						"aria-hidden": "true",
						children: "!"
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						id: `${uid}-${m.id}`,
						className: "meshy-sr-only",
						children: note
					})
				]
			}, m.id);
		})
	});
}
/**
* A work's turntable as a background: muted, looping, no controls, and out of the pointer's way, so a click or
* right-click does nothing to it and Edge puts no picture-in-picture button on it; nor can it cast. Its still
* shows until the first frame.
*/
function WorkBackdrop({ site, work, title, gone, onGone, videoRef }) {
	const video = workMediaUrl(site, work.video);
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		className: "meshy-work-backdrop",
		"data-gone": gone ? "" : void 0,
		onTransitionEnd: gone ? onGone : void 0,
		children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(WorkStill, {
			site,
			work,
			alt: title
		}), video && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("video", {
			ref: videoRef,
			src: video,
			autoPlay: true,
			muted: true,
			loop: true,
			playsInline: true,
			disablePictureInPicture: true,
			disableRemotePlayback: true,
			tabIndex: -1,
			"aria-hidden": "true"
		})]
	});
}
/**
* A work without a model, large: its turntable in high quality, framed as the light one, in the browser's own
* player, as DrawAI shows its films (sound on, full screen, a timeline to drag; no sound button when the film has
* no sound). The light turntable, likely cached from the card, plays underneath while the film comes down whole,
* with the 3D preview's own loading overlay over it; then the film takes over from the same moment (scaled, as a
* light one may run faster), the overlay fades out and the film fades in. Should that fail, the film streams.
*/
function WorkFilm({ t, site, work, title }) {
	const light = (0, react.useRef)(null);
	const player = (0, react.useRef)(null);
	/** The film, whole, at a local address; or its CDN address when that could not be had. */
	const [src, setSrc] = (0, react.useState)();
	const [progress, setProgress] = (0, react.useState)();
	const [ready, setReady] = (0, react.useState)(false);
	/** The film has faded in over the light turntable, which can go. */
	const [shown, setShown] = (0, react.useState)(false);
	(0, react.useEffect)(() => {
		const abort = new AbortController();
		let local;
		fetchModelBytes({
			kind: "film",
			work: work.id,
			site
		}, abort.signal, (read, total) => setProgress([read, total])).then(({ data }) => {
			if (abort.signal.aborted) return;
			local = URL.createObjectURL(new Blob([data], { type: "video/mp4" }));
			setSrc(local);
		}).catch(() => {
			if (!abort.signal.aborted) setSrc(workMediaUrl(site, work.film) ?? void 0);
		});
		return () => {
			abort.abort();
			if (local) URL.revokeObjectURL(local);
		};
	}, [work.id, site]);
	(0, react.useEffect)(() => {
		const v = player.current;
		if (!v || !src) return;
		let started = false;
		const start = () => {
			if (started) return;
			started = true;
			const under = light.current;
			const at = under && under.duration > 0 && v.duration > 0 ? under.currentTime / under.duration * v.duration : 0;
			const show = () => {
				v.play().catch(() => {
					v.muted = true;
					return v.play();
				}).catch(() => {});
				setReady(true);
				if (reducedMotion()) setShown(true);
			};
			if (at > .05) {
				v.addEventListener("seeked", show, { once: true });
				v.currentTime = at;
			} else show();
		};
		v.addEventListener("canplay", start);
		if (v.readyState >= 3) start();
		return () => v.removeEventListener("canplay", start);
	}, [src]);
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
		!shown && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(WorkBackdrop, {
			site,
			work,
			title,
			videoRef: light
		}),
		!shown && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
			className: "meshy-work-fade",
			"data-gone": ready ? "" : void 0,
			children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ViewerLoading, {
				t,
				preparing: false,
				progress,
				label: t("home.work.loadingFilm")
			})
		}),
		src && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("video", {
			ref: player,
			className: "meshy-work-film",
			"data-ready": ready ? "" : void 0,
			src,
			preload: "auto",
			controls: true,
			playsInline: true,
			disablePictureInPicture: true,
			disableRemotePlayback: true,
			"aria-label": title,
			onTransitionEnd: ready ? () => setShown(true) : void 0
		})
	] });
}
/** The largest a Showcase model's texture is drawn at, on a side: its 8K and 4K maps are brought down to this (texture-cap.ts). */
const WORK_TEXTURE_LIMIT = 2048;
/**
* A work's model, turning slowly and by dragging. Its files come down one at a time while the preview is open
* (model-queue.ts): the shown one first, then the rest in order, kept as bytes; one picked before its turn jumps the
* queue. Only one model is prepared and drawn at a time: a switch lets the drawn one go (GPU data, textures, geometry)
* before the next is prepared from its bytes, with textures brought down to WORK_TEXTURE_LIMIT. Until the shown one is
* drawn its turntable plays behind the 3D preview's own loading and failure overlays (stage.tsx), dimmed so they read;
* then the turntable fades out over the model. Closing the preview cancels the download under way and lets every
* file and the drawn model go.
*/
function WorkModel({ t, site, work, shown, states, onState, title }) {
	const host = (0, react.useRef)(null);
	const queue = (0, react.useRef)(void 0);
	const view = (0, react.useRef)(void 0);
	const [drawn, setDrawn] = (0, react.useState)({});
	const [again, setAgain] = (0, react.useState)(0);
	const shownRef = (0, react.useRef)(shown);
	shownRef.current = shown;
	(0, react.useEffect)(() => {
		const kept = /* @__PURE__ */ new Map();
		const single = work.models.length === 1;
		const models = createModelView({
			async mount(id, signal) {
				const data = kept.get(id);
				const el = host.current;
				if (!data || !el) throw new Error("model not available");
				const mod = await loadViewer();
				signal.throwIfAborted();
				const viewer = await mod.mountViewer(el, data, { autoRotate: true }, {
					textureLimit: WORK_TEXTURE_LIMIT,
					signal
				});
				if (single) kept.delete(id);
				return viewer;
			},
			onChange: setDrawn
		});
		const loads = createModelQueue({
			ids: work.models.map((m) => m.id),
			first: shownRef.current,
			async load(id, signal, report) {
				const { data } = await fetchModelBytes({
					kind: "work",
					work: work.id,
					model: id,
					site
				}, signal, report.progress);
				signal.throwIfAborted();
				kept.set(id, data);
			},
			onChange: onState
		});
		view.current = models;
		queue.current = loads;
		return () => {
			loads.close();
			models.close();
			kept.clear();
			queue.current = void 0;
			view.current = void 0;
		};
	}, [
		work.id,
		site,
		onState
	]);
	const state = states[shown];
	const down = state?.status === "ready";
	(0, react.useEffect)(() => {
		queue.current?.want(shown);
	}, [shown]);
	(0, react.useEffect)(() => {
		view.current?.show(down ? shown : void 0);
	}, [
		shown,
		down,
		again
	]);
	const ready = drawn.drawn === shown;
	const failure = state?.status === "failed" ? state.error : drawn.failed?.id === shown ? drawn.failed.error : void 0;
	/** The backdrop has faded out over the shown model and can go. */
	const [faded, setFaded] = (0, react.useState)(false);
	(0, react.useEffect)(() => {
		if (!ready) setFaded(false);
		else if (reducedMotion()) setFaded(true);
	}, [shown, ready]);
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
		/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
			ref: host,
			className: "meshy-work-model",
			role: "img",
			"aria-label": title
		}),
		!faded && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(WorkBackdrop, {
			site,
			work,
			title,
			gone: ready,
			onGone: () => setFaded(true)
		}),
		!ready && failure === void 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ViewerLoading, {
			t,
			preparing: down,
			progress: state?.status === "loading" ? state.progress : void 0
		}),
		failure !== void 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ViewerFailed, {
			t,
			error: viewerError(failure, t),
			onRetry: () => state?.status === "failed" ? queue.current?.retry(shown) : setAgain((n) => n + 1)
		})
	] });
}
/** Left-sidebar Meshy page. */
function MeshyPage({ t }) {
	const site = useSite();
	const locale = detectLocale(t);
	const [notice, setNotice] = (0, react.useState)();
	const [video, setVideo] = (0, react.useState)(false);
	const [tab, setTab] = (0, react.useState)("explore");
	const pageRef = (0, react.useRef)(null);
	const [settings, setSettings] = (0, react.useState)(false);
	const [status] = usePageStatus();
	const signInAsked = useSignInAsked();
	(0, react.useEffect)(() => {
		if (!signInAsked) return;
		setSettings(true);
		signInShown();
	}, [signInAsked]);
	const linkTo = linkSite(status?.auth, site);
	const [confirmOut, setConfirmOut] = (0, react.useState)(false);
	const plugin = usePlugin();
	const authRev = useAuthRevision();
	(0, react.useEffect)(() => {
		readLibrary().catch(() => {});
	}, [authRev]);
	const closeVideo = (0, react.useCallback)(() => setVideo(false), []);
	const presetsRef = (0, react.useRef)(null);
	const [focus, setFocus] = (0, react.useState)();
	const focusSeq = (0, react.useRef)(0);
	const openTab = (next, example) => {
		setTab(next);
		setFocus(example && {
			id: example,
			seq: ++focusSeq.current
		});
		pageRef.current?.scrollTo({ top: 0 });
	};
	const welcome = useWelcome(pageRef);
	const signedIn = status ? !!(status.cli && status.auth?.authenticated) : void 0;
	const tell = (next) => setNotice((prev) => ({
		...next,
		seq: (prev?.seq ?? 0) + 1
	}));
	const signOut = async () => {
		setConfirmOut(false);
		try {
			const { status: code, data } = await api("meshy.logout", {});
			if (code !== 200) throw new Error(data.error ?? String(code));
		} catch (err) {
			tell({
				text: t("error.generic", { message: String(err?.message ?? err) }),
				warn: true
			});
		}
		notifyAuthChanged();
	};
	/** Ask for the example's photos, if any, then open a new session with its request filled in. */
	const run = async ({ request, photos = 0 }) => {
		let images = [];
		if (photos > 0) {
			images = await pickImages(photos > 1);
			if (images.length === 0) return;
			if (images.length > photos) return tell({
				text: t("entry.tooMany", { count: photos }),
				warn: true
			});
		}
		const start = getStartSession();
		if (!start) {
			if (images.length > 0) return tell({
				text: t("entry.noChat"),
				warn: true
			});
			if (await (0, _deepseek_ai_dsh_client_ui_primitives.writeClipboard)(request([]))) tell({ text: t("copied") });
			return;
		}
		const result = await handOffToNewSession(start, images, request, t);
		if (result.status === "failed") tell({
			text: t("home.failed", { message: result.message }),
			warn: true
		});
	};
	const describe = (prompt) => run({ request: () => useCaseRequest("text", prompt, [], locale) });
	const startPreset = (preset) => {
		const prompt = t(`home.preset.${preset.id}.prompt`);
		run({
			request: (files) => useCaseRequest(preset.action, prompt, files, locale),
			photos: preset.action === "photo" ? 1 : 0
		});
	};
	const startSuggestion = (id) => {
		switch (id) {
			case "whatCanIMake": return setVideo(true);
			case "lowPoly":
				describe(t("home.preset.gameLowPoly.prompt"));
				return;
			case "rigAnimate":
				describe(t("home.preset.gameCharacter.prompt"));
				return;
			case "photoTo3d":
				run({
					request: (files) => useCaseRequest("photo", "", files, locale),
					photos: 4
				});
				return;
			case "textTo3d":
				describe(t("home.suggest.textTo3d.prompt"));
				return;
		}
	};
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		ref: pageRef,
		className: "meshy-root meshy-page",
		children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "meshy-page-inner",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(PageHeader, {
						t,
						tab,
						onTab: openTab,
						onAccount: () => setSettings(true),
						onSignOut: () => setConfirmOut(true),
						status,
						linkTo,
						plugin
					}),
					tab === "explore" && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
							className: "meshy-home-hero",
							"aria-labelledby": "meshy-home-heading",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", {
								id: "meshy-home-heading",
								children: t("home.heading")
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeSuggestions, {
								t,
								site,
								onUse: startSuggestion
							})]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeBanner, {
							t,
							site,
							onStart: () => {
								run({ request: () => useCaseRequest("text", "", [], locale) });
							},
							onExamples: () => openTab("examples")
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeSteps, { t }),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeTips, { t })
					] }),
					tab === "examples" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomePresets, {
						t,
						site,
						onUse: startPreset,
						sectionRef: presetsRef,
						focus: focus?.id
					}, focus?.seq),
					tab === "showcase" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(HomeShowcase, {
						t,
						site
					}),
					tab === "assets" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MyAssets, {
						t,
						onCreate: () => openTab("explore")
					}, authRev),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("footer", {
						className: "meshy-links meshy-small",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("a", {
								className: "meshy-textlink",
								href: docsUrl(linkTo),
								target: "_blank",
								rel: "noreferrer",
								children: [t("page.docs"), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconRightUpOutlineRegular, { size: 12 })]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("a", {
								className: "meshy-textlink",
								href: siteUrl(linkTo),
								target: "_blank",
								rel: "noreferrer",
								children: [t("page.site"), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconRightUpOutlineRegular, { size: 12 })]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: "meshy-textlink",
								onClick: welcome.show,
								children: t("menu.welcome")
							})
						]
					})
				]
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Modal, {
				open: settings,
				onClose: () => setSettings(false),
				title: t("page.settings"),
				closeLabel: t("close"),
				className: "meshy-root meshy-settings-modal",
				children: settings && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MeshyPanel, { t })
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Modal, {
				open: confirmOut,
				onClose: () => setConfirmOut(false),
				title: t("signOut.title"),
				closeLabel: t("close"),
				description: t("signOut.body"),
				footer: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "outline",
					onClick: () => setConfirmOut(false),
					children: t("cancel")
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "primary",
					onClick: () => {
						signOut();
					},
					children: t("signOut")
				})] })
			}),
			welcome.visible && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(WelcomeDialog, {
				t,
				site,
				linkTo,
				version: plugin?.version,
				signedIn,
				onDismiss: welcome.dismiss,
				onSignIn: () => setSettings(true),
				onCreate: () => {
					run({ request: () => t("welcome.try.create.prompt") });
				},
				onExample: (id) => openTab("examples", id),
				onShowcase: () => openTab("showcase"),
				onStart: () => openTab("examples")
			}),
			video && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(VideoPanel, {
				t,
				src: introVideoUrl(site),
				label: t("home.suggest.whatCanIMake"),
				onClose: closeVideo
			}),
			notice && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(NoticeToast, {
				notice,
				onDone: () => setNotice(void 0)
			}, notice.seq)
		]
	});
}

// src/client/toolviews.tsx
const MESHY_TOOL_NAMES = [
	"meshy",
	"meshy_sign_in",
	"meshy_preview_model"
];
/** Tools whose result is one model or image the card shows (`meshy` decides per run). */
const ASSET_TOOLS = { meshy_preview_model: "model" };
const noop = () => void 0;
const REMOTE_FRESH_MS = 216e6;
function argsOf(argsRaw) {
	if (!argsRaw) return {};
	try {
		const parsed = JSON.parse(argsRaw);
		const argv = Array.isArray(parsed.args) ? parsed.args.filter((a) => typeof a === "string") : [];
		return {
			prompt: typeof parsed.title === "string" && parsed.title.trim() ? parsed.title : void 0,
			command: argv.length ? argv.join(" ") : void 0
		};
	} catch {
		return {};
	}
}
/** The command a `meshy` card ran, without the leading `meshy`. */
function commandOf(card, argsRaw) {
	return (card?.command ?? argsOf(argsRaw).command ?? "").replace(/^meshy\s+/, "");
}
/** The card data of a `meshy` run, as the result card reads it: its last task stands for the run. */
function runCard(card) {
	if (!card) return null;
	const task = card.tasks?.at(-1);
	const status = card.status === "started" ? "submitted" : card.status === "failed" ? "FAILED" : task?.status ?? "SUCCEEDED";
	return {
		...card,
		status,
		taskId: task?.taskId,
		resource: task?.resource,
		kind: task?.kind ?? (card.file && /\.(png|jpe?g|webp)$/i.test(card.file) ? "image" : "model"),
		thumbnail: task?.thumbnail ?? card.thumbnail
	};
}
/** The CLI's envelope, indented for reading, and cut for the row. */
function envelopeBody(text) {
	let out = text;
	try {
		out = JSON.stringify(JSON.parse(text), null, 2);
	} catch {}
	return out.length > 6e3 ? `${out.slice(0, 6e3)}…` : out;
}
function flattenContent(block) {
	const parts = [];
	for (const item of block.content ?? []) if (item.type === "text" && typeof item.text === "string") parts.push(item.text);
	if (parts.length === 0 && block.error) parts.push(block.error.message ?? `${block.error.name ?? "Error"}: ${block.error.code ?? ""}`.trim());
	return parts.join("\n");
}
function firstLine(text) {
	const idx = text.indexOf("\n");
	return (idx === -1 ? text : text.slice(0, idx)).trim();
}
function toolTitle(t, toolName) {
	const key = `tool.name.${toolName}`;
	const label = t(key);
	return label === key ? toolName : label;
}
/** A card status (`submitted`, API statuses) as a lifecycle phase. */
function cardPhase(status) {
	const s = (status ?? "").toLowerCase();
	if (s === "submitted" || s === "pending" || s === "in_progress" || s === "queued" || s === "running") return "active";
	return phaseOf({ status: status ?? "SUCCEEDED" });
}
function InspectButton({ inspect, t }) {
	if (!inspect) return null;
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
		label: t("tool.inspect"),
		side: "top",
		portal: true,
		children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
			variant: "ghost",
			size: "sm",
			"aria-label": t("tool.inspect"),
			icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconInspectOutlineRegular, { size: 14 }),
			onClick: inspect
		})
	});
}
/** Full access: the first card to show the chat's credits past another 100 says so. */
function SpendNotice({ card, t }) {
	if (!card?.fullAccess || typeof card.fullAccessSpent !== "number") return null;
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
		className: "meshy-tool-status",
		"data-warn": "",
		children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconWarningOutlineRegular, { size: 13 }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
			className: "meshy-ellipsis",
			children: t("tool.fullAccessSpent", { count: card.fullAccessSpent })
		})]
	});
}
function AssetCard({ toolName, label, callId, sessionId, cwd, card, argsRaw, settled, inspect, openFile, inputActions, draftEmpty, t }) {
	const locale = detectLocale(t);
	const live = useTask(sessionId, callId, card?.taskId);
	const [toast, setToast] = (0, react.useState)();
	const args = argsOf(argsRaw);
	const kind = kindOf({
		kind: card?.kind ?? live?.kind,
		resource: card?.resource ?? live?.resource
	}) ?? ASSET_TOOLS[toolName] ?? "model";
	const phase = live ? phaseOf(live) : settled ? cardPhase(card?.status) : "active";
	const file = live?.localFile ?? card?.file ?? null;
	const relFile = file ? displayPath(file, cwd) : "";
	const taskId = card?.taskId ?? live?.taskId ?? null;
	const resource = card?.resource ?? live?.resource ?? null;
	const title = live?.title || card?.title ? titleOf({ title: live?.title ?? card?.title }, 240, locale) : args.prompt ? titleOf({ prompt: args.prompt }, 240, locale) : toolTitle(t, toolName);
	const remote = live?.thumbnail ?? card?.thumbnail ?? null;
	const at = live?.finishedAt ?? live?.createdAt ?? live?.startedAt ?? null;
	const remoteFresh = Boolean(remote) && (at === null || Date.now() - at < REMOTE_FRESH_MS);
	const localImage = useWorkspaceImage(sessionId, kind === "image" && phase === "done" && !remoteFresh ? file : null, remote);
	const thumb = kind === "image" ? localImage : remote;
	const pct = typeof live?.progress === "number" ? Math.max(0, Math.min(100, Math.round(live.progress))) : null;
	const credits = live?.credits ?? card?.credits;
	const isPreview = card?.stage === "preview" || live?.stage === "preview";
	const error = live?.error ?? card?.error ?? null;
	const target = taskId || file ? {
		taskId,
		resource,
		file
	} : null;
	const view = () => {
		if (openStudio(sessionId, target)) return;
		if (file) openFile?.(file);
	};
	const next = phase !== "done" ? null : kind === "image" ? "imageTo3d" : isPreview && taskId ? "refine" : null;
	const runNext = async () => {
		if (!next) return;
		const outcome = await insertPrompt(actionPrompt(next, {
			taskId,
			resource,
			file: relFile || null,
			title
		}, locale), {
			inputActions,
			draftEmpty
		});
		if (outcome === "composer") setToast(t("sidebar.composerAdded"));
		else if (outcome === "copied") setToast(t("sidebar.composerCopied"));
	};
	const status = phase === "active" ? pct ? t("studio.generatingPct", { pct }) : settled ? t("tool.background") : t("tool.running") : phase === "failed" ? error ? firstLine(error) : t("tool.failed") : phase === "canceled" ? t("studio.canceled") : null;
	const meta = [
		label ?? toolTitle(t, toolName),
		typeof credits === "number" && credits > 0 ? t("tool.creditsSpent", { count: credits }) : phase === "active" && typeof card?.estimate === "number" ? t("tool.estimate", { count: card.estimate }) : null,
		card?.fullAccess && typeof card.fullAccessSpent !== "number" ? t("tool.fullAccess") : null,
		phase === "done" && card?.format ? card.format.toUpperCase() : null,
		phase === "done" && live?.finishedAt ? agoText(live.finishedAt, Date.now(), locale) : null
	].filter(Boolean);
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		className: "meshy-root meshy-tool",
		"data-tool": toolName,
		"data-phase": phase,
		children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
			className: "meshy-tool-card",
			children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
				type: "button",
				className: "meshy-tool-thumb",
				"data-clickable": target ? "" : void 0,
				disabled: !target,
				"aria-label": t("tool.view"),
				onClick: view,
				children: thumb ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("img", {
					src: thumb,
					alt: "",
					loading: "lazy",
					draggable: false
				}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MeshyGlyph, { size: 22 })
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "meshy-tool-body",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "meshy-tool-title",
						title,
						children: phase === "active" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.TextShimmer, {
							active: true,
							children: title
						}) : title
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "meshy-meta",
						children: meta.map((m) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: m }, m))
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SpendNotice, {
						card,
						t
					}),
					status && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "meshy-tool-status",
						role: phase === "failed" ? "alert" : void 0,
						children: phase === "active" ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: "meshy-progress",
							"data-indeterminate": pct ? void 0 : "",
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { style: { width: `${pct ?? 0}%` } })
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: status })] }) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconWarningOutlineRegular, { size: 13 }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: "meshy-ellipsis",
							children: status
						})] })
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
						className: "meshy-tool-actions",
						children: [
							target && (phase === "done" || phase === "active") && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
								variant: "outline",
								size: "sm",
								onClick: view,
								children: t("tool.view")
							}),
							next && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
								variant: "outline",
								size: "sm",
								onClick: () => {
									runNext();
								},
								children: t(`action.${next}`)
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "meshy-spacer" }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(InspectButton, {
								inspect,
								t
							})
						]
					})
				]
			})]
		}), toast && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Toast, {
			text: toast,
			tone: "success",
			onDone: () => setToast(void 0)
		})]
	});
}
function SignInCard({ card, inspect, t }) {
	const [copied, setCopied] = (0, react.useState)(false);
	const copyCode = async () => {
		if (card?.userCode && await (0, _deepseek_ai_dsh_client_ui_primitives.writeClipboard)(card.userCode)) {
			setCopied(true);
			setTimeout(() => setCopied(false), 1600);
		}
	};
	const mins = typeof card?.expiresIn === "number" ? Math.max(1, Math.round(card.expiresIn / 60)) : null;
	if (card?.authenticated && !card.userCode) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(UtilityRow, {
		toolName: "meshy_sign_in",
		summary: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
			className: "meshy-small meshy-muted",
			children: [t("signedIn"), card.accountName ? ` · ${card.accountName}` : ""]
		}),
		inspect,
		t
	});
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
		className: "meshy-root meshy-tool",
		"data-tool": "meshy_sign_in",
		children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
			className: "meshy-tool-card",
			children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-tool-thumb",
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MeshyGlyph, { size: 22 })
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "meshy-tool-body",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "meshy-tool-title",
						children: t("tool.name.meshy_sign_in")
					}),
					mins !== null && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "meshy-meta",
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("tool.expiresIn", { minutes: mins }) })
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
						className: "meshy-tool-actions",
						children: [
							card?.userCode && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
								className: "meshy-code",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("code", { children: card.userCode }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
									label: copied ? t("copied") : t("copy"),
									side: "top",
									portal: true,
									children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
										variant: "ghost",
										size: "sm",
										"aria-label": t("copy"),
										icon: copied ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconCheckOutlineRegular, { size: 13 }) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconCopyOutlineRegular, { size: 13 }),
										onClick: () => {
											copyCode();
										}
									})
								})]
							}),
							card?.verificationUrl?.startsWith("https://") && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("a", {
								className: "meshy-link meshy-link-sm meshy-accent",
								href: tagged(card.verificationUrl),
								target: "_blank",
								rel: "noreferrer",
								children: [t("signIn.open"), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconRightUpOutlineRegular, { size: 12 })]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "meshy-spacer" }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(InspectButton, {
								inspect,
								t
							})
						]
					})
				]
			})]
		})
	});
}
function UtilityRow({ toolName, summary, children, after, inspect, t }) {
	const [open, setOpen] = (0, react.useState)(false);
	const expandable = Boolean(children || inspect);
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		className: "meshy-root meshy-tool",
		"data-tool": toolName,
		children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(_deepseek_ai_dsh_client_ui_primitives.DisclosureRow, {
			title: toolTitle(t, toolName),
			icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MeshyGlyph, { size: 14 }),
			open: open && expandable,
			expandable,
			expandOnRowClick: true,
			keepContentWhenOpen: true,
			onToggle: () => setOpen((v) => !v),
			collapsedContent: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-summary",
				children: summary
			}),
			children: [children, inspect && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				variant: "ghost",
				size: "sm",
				icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconInspectOutlineRegular, { size: 13 }),
				onClick: inspect,
				children: t("tool.inspect")
			})]
		}), after]
	});
}
/** A `meshy` command that made nothing to show: the command, and the CLI's envelope when expanded. */
function CommandRow({ card, argsRaw, body, inspect, t }) {
	const failed = card?.status === "failed";
	const summary = /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
		className: "meshy-inline meshy-small",
		children: [
			failed && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconWarningOutlineRegular, {
				size: 13,
				className: "meshy-err"
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("code", {
				className: "meshy-ellipsis",
				children: commandOf(card, argsRaw)
			}),
			failed && card?.error && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-muted meshy-ellipsis",
				children: card.error
			})
		]
	});
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(UtilityRow, {
		toolName: "meshy",
		summary,
		after: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SpendNotice, {
			card,
			t
		}),
		inspect,
		t,
		children: body && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("pre", {
			className: "meshy-tool-pre",
			children: envelopeBody(body)
		})
	});
}
function ErrorRow({ toolName, state, body, inspect, t }) {
	const [open, setOpen] = (0, react.useState)(false);
	const summary = state === "stopped" ? t("tool.stopped") : t("tool.failed");
	const expandable = Boolean(body || inspect);
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
		className: "meshy-root meshy-tool",
		"data-tool": toolName,
		"data-state": state,
		children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(_deepseek_ai_dsh_client_ui_primitives.DisclosureRow, {
			title: toolTitle(t, toolName),
			icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconWarningOutlineRegular, {
				size: 14,
				className: state === "error" ? "meshy-err" : void 0
			}),
			open: open && expandable,
			expandable,
			expandOnRowClick: true,
			keepContentWhenOpen: true,
			onToggle: () => setOpen((v) => !v),
			collapsedContent: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-summary meshy-ellipsis",
				children: summary
			}),
			children: [body && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("pre", {
				className: "meshy-tool-pre",
				children: body
			}), inspect && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				variant: "ghost",
				size: "sm",
				icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconInspectOutlineRegular, { size: 13 }),
				onClick: inspect,
				children: t("tool.inspect")
			})]
		})
	});
}
/** The entry registered for every `meshy_*` `tool.call.toolview` key. */
function MeshyToolView(props) {
	const { phase, toolName, callId, sessionId, cwd, block, openFile, inspect, inputActions, t } = props;
	const draftEmpty = props.useInput ? props.useInput((s) => !s.draft.trim()) : void 0;
	const live = useTask(sessionId, toolName === "meshy" ? callId : null, null);
	(0, react.useEffect)(() => {
		if (toolName !== "meshy_sign_in") checkSession(sessionId);
	}, [
		sessionId,
		toolName,
		callId,
		phase
	]);
	if (phase === "preparing") return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
		className: "meshy-root meshy-tool",
		"data-tool": toolName,
		children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.DisclosureRow, {
			title: toolTitle(t, toolName),
			icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MeshyGlyph, { size: 14 }),
			open: false,
			expandable: false,
			onToggle: noop,
			running: true,
			collapsedContent: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "meshy-summary",
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.TextShimmer, {
					active: true,
					children: t("tool.preparing")
				})
			})
		})
	});
	const settled = phase === "result" && "kind" in block;
	const result = settled ? block : void 0;
	const argsRaw = result?.call?.argsRaw ?? block.argsRaw;
	const raw = result ? flattenContent(result) : "";
	const { card, body } = result ? cardOf(result.meta, raw) : {
		card: null,
		body: ""
	};
	const state = result?.error?.code === "interrupted" ? "stopped" : result?.isError ? "error" : "ok";
	if (state !== "ok") return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorRow, {
		toolName,
		state,
		body: body || raw,
		inspect,
		t
	});
	const run = toolName === "meshy" ? runCard(card) : null;
	const makes = toolName === "meshy" && Boolean(live || run?.status === "submitted" || run?.taskId || (card?.files?.length ?? 0) > 0);
	if (ASSET_TOOLS[toolName] || makes) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(AssetCard, {
		toolName,
		label: toolName === "meshy" ? commandOf(card, argsRaw).split(" ").slice(0, 2).join(" ") : void 0,
		callId,
		sessionId,
		cwd,
		card: run ?? card,
		argsRaw,
		settled,
		inspect,
		openFile,
		inputActions,
		draftEmpty,
		t
	});
	if (!settled) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
		className: "meshy-root meshy-tool",
		"data-tool": toolName,
		children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.DisclosureRow, {
			title: toolTitle(t, toolName),
			icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MeshyGlyph, { size: 14 }),
			open: false,
			expandable: false,
			onToggle: noop,
			running: true,
			collapsedContent: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
				className: "meshy-summary meshy-inline",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.StateDot, {
					state: "ongoing",
					size: 10
				}), t("tool.running")]
			})
		})
	});
	if (toolName === "meshy_sign_in") return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SignInCard, {
		card,
		inspect,
		t
	});
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(CommandRow, {
		card,
		argsRaw,
		body: body || raw,
		inspect,
		t
	});
}

// src/client/index.tsx
const name = "meshy-dsh-client";
const inject = ["slots", "locale"];
function followMountedSession(sidebarRight, watch = followSession) {
	const mounted = sidebarRight.mounted;
	if (!mounted) return () => {};
	let current;
	let release = () => {};
	const follow = () => {
		const next = mounted.getSnapshot();
		if (next === current) return;
		release();
		current = next;
		release = next ? watch(next) : () => {};
	};
	const unsubscribe = mounted.subscribe(follow);
	follow();
	return () => {
		unsubscribe();
		release();
	};
}
function MeshyGuideIcon() {
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MeshyGlyph, { size: 16 });
}
function apply(ctx) {
	ensureStyles();
	ctx.effect(() => ctx.locale.register(NS, {
		zh,
		en
	}), "meshy-dsh: dictionaries");
	ctx.effect(() => ctx.slots.inject("settings.section", () => ctx.slots.register({
		name: "settings.section",
		id: "meshy",
		order: 40,
		label: () => ctx.locale.bind(NS)("nav"),
		locale: NS
	}, MeshyPanel)), "meshy-dsh: settings section");
	ctx.effect(() => ctx.slots.inject("plugins.bundle.config", () => ctx.slots.register({
		name: "plugins.bundle.config",
		key: "meshy-dsh",
		locale: NS
	}, MeshyPanel)), "meshy-dsh: bundle page");
	ctx.inject([
		"layout",
		"slots",
		"locale"
	], (c) => {
		c.effect(() => {
			setSelectPanel((id) => c.layout.selectPanel(id));
			return () => setSelectPanel(void 0);
		}, "meshy-dsh: open the Meshy page");
		c.effect(() => c.slots.inject("main", () => c.slots.register({
			name: "main",
			key: PAGE_ID,
			locale: NS
		}, MeshyPage)), "meshy-dsh: page");
		c.effect(() => c.slots.inject("sidebar.panellist", () => c.slots.register({
			name: "sidebar.panellist",
			id: PAGE_ID,
			order: 20,
			label: "Meshy"
		}, MeshyIcon)), "meshy-dsh: sidebar entry");
	});
	ctx.effect(() => ctx.slots.inject("conversation.input.overlay", () => ctx.slots.register({
		name: "conversation.input.overlay",
		id: "meshy-composer",
		order: 90,
		locale: NS,
		inject: (sessionId) => ({ meshySession: sessionId })
	}, ComposerTracker)), "meshy-dsh: composer handoff");
	ctx.inject(["commandUi", "locale"], (c) => {
		const t = c.locale.bind(NS);
		c.effect(() => c.commandUi.register({
			name: "meshy",
			label: () => "Meshy",
			description: () => t("entry.command"),
			available: () => true,
			ui: {
				kind: "popupSelect",
				options: async () => COMMAND_ENTRIES.map((e) => ({
					id: e.id,
					label: t(`entry.${e.id}`),
					detail: t(`entry.${e.id}.detail`)
				})),
				onSelect: (option, session) => {
					const entry = COMMAND_ENTRIES.find((e) => e.id === option.id);
					if (entry) handOffFromCommand(session.sessionId, entry, detectLocale(t), t);
				}
			}
		}), "meshy-dsh: /meshy command");
	});
	ctx.inject(["uiWorkspace"], (c) => {
		c.effect(() => {
			setStartSession((prompt) => c.uiWorkspace.startSession(void 0, {
				prompt,
				whenDraftExists: "replace"
			}));
			return () => setStartSession(void 0);
		}, "meshy-dsh: start session");
	});
	ctx.effect(() => {
		readPlugin();
		const timer = setInterval(readPlugin, UPDATE_POLL_MS);
		return () => clearInterval(timer);
	}, "meshy-dsh: update check");
	ctx.inject(["pluginNavigation"], (c) => {
		c.effect(() => {
			setOpenBundle((packageName) => c.pluginNavigation.openBundle(packageName));
			return () => setOpenBundle(void 0);
		}, "meshy-dsh: open plugin page");
	});
	ctx.inject([
		"documentPreviews",
		"slots",
		"locale",
		"remote",
		"remote.workspaceFiles"
	], (c) => {
		c.effect(() => {
			setWorkspaceFiles(c.remote.workspaceFiles);
			return () => setWorkspaceFiles(void 0);
		}, "meshy-dsh: workspace file reads");
		c.effect(() => c.documentPreviews.register({
			id: GLB_ID,
			extensions: [...MODEL_EXTENSIONS],
			binaryExtensions: [
				"glb",
				"3mf",
				"fbx",
				"stl"
			],
			priority: "extension",
			title: () => c.locale.bind(NS)("viewer.title"),
			loading: "renderer"
		}), "meshy-dsh: glb preview");
		c.effect(() => c.slots.inject("sidebar.right.tab.document", () => c.slots.register({
			name: "sidebar.right.tab.document",
			key: GLB_ID,
			locale: NS
		}, GlbBody)), "meshy-dsh: glb body");
	});
	ctx.inject([
		"sidebarRightTabs",
		"sidebarRight",
		"slots",
		"locale"
	], (c) => {
		const t = c.locale.bind(NS);
		c.effect(() => {
			setSidebarRight(c.sidebarRight);
			return () => setSidebarRight(void 0);
		}, "meshy-dsh: sidebar opener");
		c.effect(() => c.sidebarRightTabs.register({
			id: TASKS_ID,
			kind: TASKS_KIND,
			title: () => t("sidebar.title"),
			guide: [{
				id: "tasks",
				order: 60,
				title: () => t("sidebar.title"),
				description: () => t("sidebar.guide"),
				icon: MeshyGuideIcon
			}]
		}), "meshy-dsh: sidebar tab type");
		c.effect(() => c.slots.inject("sidebar.right.pane.tab", () => c.slots.register({
			name: "sidebar.right.pane.tab",
			key: TASKS_ID,
			locale: NS
		}, MeshyStudioTab)), "meshy-dsh: sidebar tab body");
		c.effect(() => c.slots.inject("sidebar.right.pane.tab.title", () => c.slots.register({
			name: "sidebar.right.pane.tab.title",
			key: TASKS_ID,
			locale: NS
		}, MeshyTabTitle)), "meshy-dsh: sidebar tab title");
		c.effect(() => followMountedSession(c.sidebarRight), "meshy-dsh: follow the on-screen session");
	});
	ctx.inject(["jobs", "sidebarRight"], (c) => {
		const { jobs, sidebarRight } = c;
		if (!jobs.watchRows || !jobs.state?.subscribe || !jobs.state.getSnapshot) return;
		c.effect(() => followMountedSession(sidebarRight, (sessionId) => {
			const release = jobs.watchRows(sessionId);
			let previous = "";
			const update = () => {
				const current = (jobs.state.getSnapshot().rows[sessionId] ?? []).filter((row) => row.kind === "meshy").map((row) => row.id + ":" + row.status).join(",");
				if (current !== previous) checkSession(sessionId);
				previous = current;
			};
			const unsubscribe = jobs.state.subscribe(update);
			update();
			return () => {
				unsubscribe();
				release();
			};
		}), "meshy-dsh: observe background jobs");
	});
	for (const toolName of MESHY_TOOL_NAMES) ctx.effect(() => ctx.slots.inject("tool.call.toolview", () => ctx.slots.register({
		name: "tool.call.toolview",
		key: toolName,
		locale: NS
	}, MeshyToolView)), `meshy-dsh: toolview ${toolName}`);
	const service = {
		version: 1,
		openTab: (target) => openStudio(mountedSession(), target ?? null),
		openStudioPage: openMeshyPage
	};
	ctx.provide?.("meshyUi", service);
}

exports.apply = apply;
exports.inject = inject;
exports.name = name;
return module.exports; } });