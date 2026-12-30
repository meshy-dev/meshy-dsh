// Offline unit tests for the pure client logic: tool cards (result.meta and the legacy trailer),
// Studio assets, titles, prompts, the Meshy entries' handoff to the composer, composer insertion,
// addresses and EN/ZH locale parity.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  actionPrompt, agoText, assetsOf, cardOf, COMMAND_ENTRIES, displayPath, ENTRIES, entryPrompt, fileAddress, findAsset,
  kindOf, libraryShows, mention, MOTION_STEPS, MOTION_VIDEO, motionLabel, motionLead, motionLength, motionWithoutModel, parseMeshyCard, phaseOf, putInComposer, runEntry, sessionFileOf, titleOf,
} from '../src/client/workbench.ts'
import { en, zh, NS } from '../src/client/locales.ts'

test('locales: en and zh have exact key parity and non-empty strings', () => {
  assert.equal(NS, 'meshy')
  const enKeys = Object.keys(en).sort()
  const zhKeys = Object.keys(zh).sort()
  assert.deepEqual(zhKeys, enKeys, 'zh and en must expose identical keys')
  for (const key of enKeys) {
    assert.ok(typeof en[key] === 'string' && en[key].length > 0, `en.${key} must be non-empty`)
    assert.ok(typeof zh[key] === 'string' && zh[key].length > 0, `zh.${key} must be non-empty`)
  }
  // The three tools have localized titles, and every entry a label and a detail line.
  for (const tool of ['meshy', 'meshy_sign_in', 'meshy_preview_model']) {
    assert.ok(`tool.name.${tool}` in en, `missing key for ${tool}`)
  }
  for (const { id } of COMMAND_ENTRIES) {
    assert.ok(`entry.${id}` in en && `entry.${id}.detail` in en, `missing entry strings for ${id}`)
  }
  // Every Studio next step has a label.
  for (const id of ['uvUnwrap', 'printMenu', 'printCheck', 'printRepair', 'multiColor', 'splitParts', 'resize', 'slicer', 'rig', 'rigBiped', 'rigQuadruped', 'animate', 'motionText', 'motionVideo', 'applyMotion']) {
    assert.ok(`action.${id}` in en, `missing action label for ${id}`)
  }
  assert.equal(zh['entry.tooBig'], '{name} 超过 {max} MB')
  assert.equal(en['entry.tooBig'], '{name} is over {max} MB')
  // A video entry's notices name a video, not images.
  assert.equal(en['entry.tooManyVideos'], 'Pick one video')
  assert.equal(zh['entry.tooManyVideos'], '只能选一个视频')
  for (const key of ['entry.uploadingVideo', 'entry.videoFailed', 'entry.tooManyVideos']) {
    assert.doesNotMatch(en[key], /image/i, key)
    assert.doesNotMatch(zh[key], /图片/, key)
  }
  assert.ok(!Object.keys(en).some((k) => k.startsWith('create.')), 'the chat tab is gone, and its strings with it')
})

test('entries: four requests in the UI language, saved images named first, never a CLI option', () => {
  assert.deepEqual(ENTRIES.map((e) => [e.id, e.images?.max ?? 0]), [['imageTo3d', 4], ['textTo3d', 0], ['textToImage', 0], ['editImage', 5]])
  assert.equal(entryPrompt('imageTo3d', ['meshy_input/fox.png'], 'zh'), '@meshy_input/fox.png 用这张图片生成 3D 模型。')
  assert.equal(entryPrompt('imageTo3d', ['meshy_input/a.png', 'meshy_input/b.png'], 'zh'), '@meshy_input/a.png @meshy_input/b.png 用这几张图片生成 3D 模型，它们是同一个物体的不同角度。')
  assert.equal(entryPrompt('imageTo3d', ['meshy_input/fox.png'], 'en'), '@meshy_input/fox.png Make a 3D model from this image.')
  assert.equal(entryPrompt('imageTo3d', ['a.png', 'b.png', 'c.png'], 'en'), '@a.png @b.png @c.png Make a 3D model from these images. They show the same object from different angles.')
  assert.equal(entryPrompt('textTo3d', [], 'zh'), '生成一个 3D 模型：')
  assert.equal(entryPrompt('textTo3d', [], 'en'), 'Make a 3D model of ')
  assert.equal(entryPrompt('textToImage', [], 'zh'), '生成一张图片：')
  assert.equal(entryPrompt('textToImage', [], 'en'), 'Make an image of ')
  assert.equal(entryPrompt('editImage', ['meshy_input/cat.webp'], 'zh'), '@meshy_input/cat.webp 修改这张图片：')
  assert.equal(entryPrompt('editImage', ['meshy_input/cat.webp'], 'en'), '@meshy_input/cat.webp Edit this image: ')
  assert.equal(mention('meshy_input/my cat.png'), '@"meshy_input/my cat.png"')
  for (const { id } of ENTRIES) {
    for (const locale of ['en', 'zh']) assert.doesNotMatch(entryPrompt(id, ['x.png'], locale), /--|meshy-\d|credits|积分/)
  }
})

test('entries: images are picked, saved, then named; nothing is put in the composer on cancel or failure', async () => {
  const file = (name) => ({ name, size: 10 })
  const run = async (entry, picked, { failSave = false } = {}) => {
    const log = []
    const result = await runEntry(entry, 'zh', {
      pick: async (multiple) => { log.push(['pick', multiple]); return picked },
      save: async (f) => { if (failSave) throw new Error('disk full'); log.push(['save', f.name]); return `meshy_input/${f.name}` },
      put: async (text) => { log.push(['put', text]); return 'composer' },
      onSaving: () => log.push(['saving']),
    })
    return { result, log }
  }
  const [imageTo3d, textTo3d, , editImage] = ENTRIES
  const one = await run(imageTo3d, [file('fox.png')])
  assert.deepEqual(one.result, { status: 'composer' })
  assert.deepEqual(one.log, [['pick', true], ['saving'], ['save', 'fox.png'], ['put', '@meshy_input/fox.png 用这张图片生成 3D 模型。']])
  const views = await run(imageTo3d, [file('front.png'), file('side.png')])
  assert.match(views.log.at(-1)[1], /^@meshy_input\/front\.png @meshy_input\/side\.png 用这几张图片/)
  assert.deepEqual((await run(imageTo3d, [])).result, { status: 'cancelled' })
  assert.deepEqual((await run(imageTo3d, [1, 2, 3, 4, 5].map((n) => file(`${n}.png`)))).result, { status: 'tooMany', max: 4 })
  const failed = await run(editImage, [file('cat.png')], { failSave: true })
  assert.deepEqual(failed.result, { status: 'failed', message: 'disk full' })
  assert.ok(!failed.log.some(([step]) => step === 'put'))
  // A text entry asks for no image.
  const text = await run(textTo3d, [])
  assert.deepEqual(text.log, [['put', '生成一个 3D 模型：']])
})

test('entries: a motion from a video picks one video, saves it, then names it and the rigged character', async () => {
  const file = (name) => ({ name, size: 10 })
  const run = async (picked, { failSave = false } = {}) => {
    const log = []
    const result = await runEntry(MOTION_VIDEO, 'zh', {
      pick: async (multiple, media) => { log.push(['pick', multiple, media]); return picked },
      save: async (f) => { if (failSave) throw new Error('disk full'); log.push(['save', f.name]); return `meshy_input/${f.name}` },
      put: async (text) => { log.push(['put', text]); return 'composer' },
      onSaving: () => log.push(['saving']),
    }, { taskId: 'rig1', file: 'meshy_output/hero-rigged.glb' })
    return { result, log }
  }
  assert.ok(!ENTRIES.includes(MOTION_VIDEO) && !COMMAND_ENTRIES.includes(MOTION_VIDEO), 'it starts from a character, not a menu')
  const one = await run([file('dance.mp4')])
  assert.deepEqual(one.result, { status: 'composer' })
  assert.deepEqual(one.log, [
    ['pick', false, 'video'], ['saving'], ['save', 'dance.mp4'],
    ['put', '照着视频 meshy_input/dance.mp4 里人物的动作，给绑好骨骼的 meshy_output/hero-rigged.glb (任务 rig1) 做一个动作。'],
  ])
  assert.deepEqual((await run([])).result, { status: 'cancelled' })
  assert.deepEqual((await run([file('a.mp4'), file('b.mp4')])).result, { status: 'tooMany', max: 1 })
  const failed = await run([file('dance.mov')], { failSave: true })
  assert.deepEqual(failed.result, { status: 'failed', message: 'disk full' })
  assert.ok(!failed.log.some(([step]) => step === 'put'))
  // The video is named as a path for the CLI, not as a file mention; no option or price.
  const en = entryPrompt('motionVideo', ['meshy_input/dance.mp4'], 'en', { taskId: 'rig1' })
  assert.equal(en, 'Make the rigged task rig1 move like the person in the video meshy_input/dance.mp4.')
  for (const locale of ['en', 'zh']) assert.doesNotMatch(entryPrompt('motionVideo', ['meshy_input/dance.mp4'], locale, { taskId: 'rig1' }), /@|--|credits|积分/)
  // The image entries still pick images.
  const log = []
  await runEntry(ENTRIES[0], 'en', { pick: async (multiple, media) => { log.push(media); return [] }, save: async () => '', put: async () => 'none' })
  assert.deepEqual(log, ['image'])
})

test('entries: /meshy adds Creative Lab (one photo) to the Studio\'s four; its request asks the agent to offer the products', () => {
  assert.deepEqual(COMMAND_ENTRIES.map((e) => e.id), [...ENTRIES.map((e) => e.id), 'creativeLab'])
  assert.ok(!ENTRIES.some((e) => e.id === 'creativeLab'), 'Creative Lab is not in the Studio')
  assert.equal(COMMAND_ENTRIES.at(-1).images.max, 1)
  assert.equal(entryPrompt('creativeLab', ['meshy_input/cat.jpg'], 'zh'), '@meshy_input/cat.jpg 用这张照片在 Meshy 创意工坊做一个可以打印的小物件：先列出可以做哪些，再问我选哪个。')
  assert.match(entryPrompt('creativeLab', ['meshy_input/cat.jpg'], 'en'), /^@meshy_input\/cat\.jpg Make a printable keepsake from this photo with Meshy Creative Lab/)
})

test('actionPrompt: the print steps, UV unwrap and the slicer are requests naming the model', () => {
  const target = { taskId: '0190abc', file: 'meshy_output/chest.glb' }
  for (const kind of ['uvUnwrap', 'printCheck', 'printRepair', 'multiColor', 'splitParts', 'resize', 'slicer']) {
    for (const locale of ['en', 'zh']) {
      const prompt = actionPrompt(kind, target, locale)
      assert.match(prompt, /meshy_output\/chest\.glb/, `${kind} ${locale}`)
      assert.doesNotMatch(prompt, /--|credit|积分/, `${kind} ${locale} names no option or price`)
    }
  }
  assert.equal(actionPrompt('multiColor', target, 'en'), 'Make a multi-color 3MF of meshy_output/chest.glb (task 0190abc) for printing, with this many colors: ')
})

test('actionPrompt: export is a request for the agent, with or without a format', () => {
  const target = { taskId: '0190abc', file: 'meshy_output/chest.glb' }
  assert.equal(actionPrompt('export', { ...target, format: 'fbx' }, 'zh'), '把 meshy_output/chest.glb (任务 0190abc) 导出为 FBX 格式，保存到工作区。')
  assert.equal(actionPrompt('export', { ...target, format: 'fbx' }, 'en'), 'Export meshy_output/chest.glb (task 0190abc) as FBX and save it to the workspace.')
  assert.equal(actionPrompt('export', { ...target, format: '' }, 'zh'), '把 meshy_output/chest.glb (任务 0190abc) 转换为其他格式：')
  assert.equal(actionPrompt('convert', target, 'zh'), '把 meshy_output/chest.glb (任务 0190abc) 转换为其他格式：')
  assert.equal(actionPrompt('convert', target, 'en'), 'Convert meshy_output/chest.glb (task 0190abc) to ')
})

test('parseMeshyCard: extracts structured JSON trailer and strips it from body', () => {
  const raw = [
    'Generated 3D preview for "Wooden chest".',
    'Saved GLB to meshy_output/chest.glb (20 credits).',
    'MESHY_CARD: {"tool":"meshy_text_to_3d_preview","status":"succeeded","resource":"text-to-3d","stage":"preview","taskId":"0190-abc","title":"Wooden chest","file":"meshy_output/chest.glb","credits":20}',
  ].join('\n')
  const { card, body } = parseMeshyCard(raw)
  assert.ok(card)
  assert.equal(card.tool, 'meshy_text_to_3d_preview')
  assert.equal(card.taskId, '0190-abc')
  assert.equal(card.stage, 'preview')
  assert.equal(card.credits, 20)
  assert.equal(card.file, 'meshy_output/chest.glb')
  assert.ok(!body.includes('MESHY_CARD:'), 'trailer must be stripped from human body')
  assert.equal(body, 'Generated 3D preview for "Wooden chest".\nSaved GLB to meshy_output/chest.glb (20 credits).')
})

test('parseMeshyCard: safely falls back on missing or malformed trailer', () => {
  const plain = parseMeshyCard('Just plain output text.')
  assert.equal(plain.card, null)
  assert.equal(plain.body, 'Just plain output text.')

  const malformed = parseMeshyCard('Line 1\nMESHY_CARD: {not valid json')
  assert.equal(malformed.card, null)
  assert.equal(malformed.body, 'Line 1\nMESHY_CARD: {not valid json')

  const arrayTrailer = parseMeshyCard('Line 1\nMESHY_CARD: [1, 2, 3]')
  assert.equal(arrayTrailer.card, null)

  const empty = parseMeshyCard('')
  assert.equal(empty.card, null)
  assert.equal(empty.body, '')
})

test('phaseOf: classifies task lifecycle statuses accurately', () => {
  assert.equal(phaseOf({ status: 'PENDING', submitError: null }), 'active')
  assert.equal(phaseOf({ status: 'IN_PROGRESS', submitError: null }), 'active')
  assert.equal(phaseOf({ status: null, submitError: null }), 'active')
  assert.equal(phaseOf({ status: 'SUCCEEDED', submitError: null }), 'done')
  assert.equal(phaseOf({ status: 'FAILED', submitError: null }), 'failed')
  assert.equal(phaseOf({ status: 'EXPIRED', submitError: null }), 'failed')
  assert.equal(phaseOf({ status: 'SUCCEEDED', submitError: 'network' }), 'failed')
  assert.equal(phaseOf({ status: 'PENDING', journal: 'failed' }), 'failed')
  assert.equal(phaseOf({ status: 'CANCELED', submitError: null }), 'canceled')
  assert.equal(phaseOf({ status: 'CANCELLED', submitError: null }), 'canceled')
})

test('titleOf: picks title or name, saved file name, truncated prompt, resource label, or taskId', () => {
  assert.equal(titleOf({ name: '  Treasure Chest  ', resource: 'text-to-3d', taskId: 'abc' }), 'Treasure Chest')
  assert.equal(titleOf({ title: 'Knight', name: 'other' }), 'Knight')
  assert.equal(titleOf({ localFile: 'meshy_output/round-shield.glb', prompt: 'a shield' }), 'round-shield')
  const longPrompt = 'A very detailed ornate medieval wooden treasure chest with iron bands and gold coins spilling out'
  const truncated = titleOf({ prompt: longPrompt, resource: 'text-to-3d', taskId: 'abc' }, 30)
  assert.ok(truncated.length <= 30)
  assert.ok(truncated.endsWith('…'))
  assert.equal(titleOf({ resource: 'retexture', taskId: 'abc' }), 'Retexture')
  assert.equal(titleOf({ resource: 'text-to-image', taskId: 'abc' }, 56, 'zh'), '文生图')
  assert.equal(titleOf({ resource: '', taskId: '01901234567890' }), '019012345678')
})

test('agoText: formats compact relative times in English and Chinese', () => {
  const now = 1_700_000_000_000
  assert.equal(agoText(now - 10_000, now, 'en'), 'just now')
  assert.equal(agoText(now - 10_000, now, 'zh'), '刚刚')
  assert.equal(agoText(now - 5 * 60_000, now, 'en'), '5m ago')
  assert.equal(agoText(now - 5 * 60_000, now, 'zh'), '5 分钟前')
  assert.equal(agoText(now - 3 * 3600_000, now, 'en'), '3h ago')
  assert.equal(agoText(now - 3 * 3600_000, now, 'zh'), '3 小时前')
  assert.equal(agoText(now - 4 * 86_400_000, now, 'en'), '4d ago')
  assert.equal(agoText(now - 4 * 86_400_000, now, 'zh'), '4 天前')
  assert.equal(agoText(null, now, 'en'), '')
})

test('actionPrompt: produces context-aware EN and ZH prompts referencing task/file', () => {
  const refineEn = actionPrompt('refine', { taskId: '0190-prev', resource: 'text-to-3d' }, 'en')
  assert.match(refineEn, /0190-prev/)
  assert.match(refineEn, /Refine/i)

  const refineZh = actionPrompt('refine', { taskId: '0190-prev', resource: 'text-to-3d' }, 'zh')
  assert.match(refineZh, /0190-prev/)
  assert.match(refineZh, /Refine/)

  const imgEn = actionPrompt('imageTo3d', { taskId: 'img-1', file: 'meshy_output/hero.png' }, 'en')
  assert.match(imgEn, /meshy_output\/hero\.png/)
  assert.match(imgEn, /img-1/)

  const libZh = actionPrompt('useInSession', { taskId: '0190-lib', resource: 'image-to-3d', title: 'Shiba' }, 'zh')
  assert.match(libZh, /0190-lib/)
  assert.match(libZh, /Shiba/)
})

test('actionPrompt: rigging names the skeleton, a humanoid with fingers or a four-legged animal; a motion is described', () => {
  const target = { taskId: '0190abc', file: 'meshy_output/hero.glb' }
  assert.equal(actionPrompt('rigBiped', target, 'zh'), '给人形角色 meshy_output/hero.glb (任务 0190abc) 绑定骨骼，带手指。')
  assert.equal(actionPrompt('rigBiped', target, 'en'), 'Rig the humanoid character meshy_output/hero.glb (task 0190abc), with finger bones.')
  assert.equal(actionPrompt('rigQuadruped', target, 'zh'), '给四足动物 meshy_output/hero.glb (任务 0190abc) 绑定骨骼。')
  assert.equal(actionPrompt('rigQuadruped', target, 'en'), 'Rig the four-legged animal meshy_output/hero.glb (task 0190abc).')
  assert.equal(actionPrompt('motionText', { taskId: 'rig1' }, 'zh'), '给绑好骨骼的 任务 rig1 做一个动作：')
  assert.equal(actionPrompt('motionText', { taskId: 'rig1' }, 'en'), 'Make the rigged task rig1 do this motion: ')
  // No step promises a clip it does not make, names a CLI option or a price.
  for (const kind of ['rigBiped', 'rigQuadruped', 'animate', 'motionText']) {
    for (const locale of ['en', 'zh']) assert.doesNotMatch(actionPrompt(kind, target, locale), /walk|走路|--|credit|积分/)
  }
})

test('putInComposer: replaces only an empty draft, inserts otherwise, falls back to the clipboard', async () => {
  const calls = []
  const actions = {
    setDraft(text) { calls.push(['setDraft', text]) },
    captureInsertion() { return 'span' },
    insertText(text, span) { calls.push(['insertText', text, span]); return true },
  }
  assert.equal(await putInComposer({ inputActions: actions, draftEmpty: true }, 'Refine task 123'), 'composer')
  assert.deepEqual(calls.pop(), ['setDraft', 'Refine task 123'])

  assert.equal(await putInComposer({ inputActions: actions, draftEmpty: false }, 'Remesh it'), 'composer')
  assert.deepEqual(calls.pop(), ['insertText', '\nRemesh it', 'span'])

  // Unknown draft state never overwrites: insert at the caret without a leading newline.
  assert.equal(await putInComposer({ inputActions: actions }, 'Rig it'), 'composer')
  assert.deepEqual(calls.pop(), ['insertText', 'Rig it', 'span'])

  let copied = ''
  const viaClipboard = await putInComposer(
    { inputActions: { setDraft() { throw new Error('gone') } }, draftEmpty: true, copy: async (text) => { copied = text; return true } },
    'Remesh model',
  )
  assert.equal(viaClipboard, 'copied')
  assert.equal(copied, 'Remesh model')

  assert.equal(await putInComposer({}, 'Nothing available'), 'none')
})

test('sessionFileOf and displayPath: parse resource addresses and normalize paths', () => {
  assert.deepEqual(
    sessionFileOf('dsh-resource://file/session/abc%201/meshy_output/my%20model.glb'),
    { sessionId: 'abc 1', path: 'meshy_output/my model.glb' },
  )
  assert.equal(sessionFileOf('https://example.com/a.glb'), undefined)
  assert.equal(displayPath('/work/proj/meshy_output/chest.glb', '/work/proj'), 'meshy_output/chest.glb')
  assert.equal(displayPath('./meshy_output\\chest.glb'), 'meshy_output/chest.glb')
})

test('cardOf: prefers result.meta and strips a legacy trailer from the text', () => {
  const meta = { tool: 'meshy_image_to_3d', status: 'submitted', taskId: 't1', jobId: 'j1' }
  assert.deepEqual(cardOf(meta, 'Submitted.'), { card: meta, body: 'Submitted.' })
  const legacy = cardOf(undefined, 'Done.\nMESHY_CARD: {"tool":"meshy_retexture","taskId":"t2"}')
  assert.equal(legacy.card?.taskId, 't2')
  assert.equal(legacy.body, 'Done.')
  assert.deepEqual(cardOf({ unrelated: true }, 'plain'), { card: null, body: 'plain' })
})

test('kindOf: what a task produced, a guess from its name while it runs, and reports left out', () => {
  assert.equal(kindOf({ resource: 'image-to-3d' }), 'model')
  assert.equal(kindOf({ resource: 'multi-image-to-3d' }), 'model')
  assert.equal(kindOf({ resource: 'text-to-image' }), 'image')
  assert.equal(kindOf({ resource: 'image-to-image' }), 'image')
  assert.equal(kindOf({ kind: 'image', resource: 'text-to-3d' }), 'image')
  // A finished printability check has no model or image: the Studio leaves it out.
  assert.equal(kindOf({ kind: 'none', resource: 'analyze-printability' }), null)
  // A multi-color print's 3MF is a model.
  assert.equal(kindOf({ kind: 'model', resource: 'multi-color-print' }), 'model')
  assert.equal(kindOf({}), null)
})

test('assetsOf: splits models from images, expands multi-image tasks, keeps workspace models to this session', () => {
  const T0 = 1_700_000_000_000
  const now = T0 + 3_600_000
  const tasks = [
    { id: 'a', resource: 'text-to-3d', taskId: 'm1', type: 'text-to-3d-preview', status: 'SUCCEEDED', progress: 100, startedAt: T0 + 10, createdAt: T0 + 10, localFile: 'meshy_output/chest.glb' },
    { id: 'b', resource: 'text-to-image', taskId: 'i1', status: 'SUCCEEDED', progress: 100, startedAt: T0 + 20, createdAt: T0 + 20, localFile: 'meshy_output/hero.png', files: ['meshy_output/hero.png', 'meshy_output/hero-2.png'] },
    { id: 'c', resource: 'image-to-3d', taskId: 'm2', status: 'IN_PROGRESS', progress: 42.4, startedAt: T0 + 5, createdAt: T0 + 5 },
    { id: 'd', resource: 'image-to-3d', taskId: 'm3', status: 'PENDING', progress: 0, startedAt: T0 + 4, createdAt: T0 + 4, stale: true },
    { id: 'e', resource: 'analyze-printability', kind: 'none', taskId: 'p1', status: 'SUCCEEDED', progress: 100, startedAt: T0 + 30, createdAt: T0 + 30 },
    { id: 'f', resource: 'retexture', taskId: null, status: null, progress: null, startedAt: T0 },
    { id: 'g', resource: 'retexture', taskId: 'gone', status: null, progress: null, startedAt: T0 + 6, readError: 'meshy api 404 on /retexture/gone: Task not found' },
  ]
  // A task the API no longer knows leaves its saved model as a file the Studio opens, even as the
  // session's only task.
  const kept = assetsOf([{ id: 'h', resource: 'text-to-3d', taskId: 'gone2', status: null, progress: null, startedAt: T0 + 7, stale: true, localFile: 'meshy_output/kept.glb', readError: 'GET /v2/tasks/gone2 returned 404: Task not found' }], [{ file: 'meshy_output/kept.glb', size: 10, mtimeMs: T0 + 8 }], 'en', { now })
  assert.deepEqual(kept.map((a) => [a.key, a.file, a.phase]), [['file:meshy_output/kept.glb', 'meshy_output/kept.glb', 'done']])
  // A chat card naming that task and its file still opens the file.
  assert.equal(findAsset(kept, { taskId: 'gone2', file: 'meshy_output/kept.glb' })?.key, 'file:meshy_output/kept.glb')
  // Each GLB or 3MF the task saved that the workspace listing still has opens, `.meshy/models` too;
  // one deleted since (in the index, not in the listing) does not show.
  const gone = { id: 'i', resource: 'rig', taskId: 'gone3', status: null, progress: null, startedAt: T0 + 7, localFile: 'meshy_output/rig/deleted.glb', files: ['meshy_output/rig/deleted.glb', '.meshy/models/gone3.glb', 'meshy_output/rig/walk.fbx'], readError: 'GET /v2/rigging/gone3 returned 404: Task not found' }
  const listing = [{ file: '.meshy/models/gone3.glb', size: 10, mtimeMs: T0 + 10 }, { file: 'meshy_output/shared.glb', size: 10, mtimeMs: T0 + 11 }]
  assert.deepEqual(assetsOf([gone], listing, 'en', { now }).map((a) => [a.key, a.phase]), [['file:.meshy/models/gone3.glb', 'done']])
  // A file a live task also saved shows once, under that task, whichever row comes first.
  const live = { id: 'j', resource: 'text-to-3d', taskId: 'live1', status: 'SUCCEEDED', progress: 100, startedAt: T0 + 8, createdAt: T0 + 8, localFile: 'meshy_output/shared.glb' }
  const shared = { ...gone, files: ['meshy_output/shared.glb'], localFile: 'meshy_output/shared.glb' }
  for (const rows of [[live, shared], [shared, live]]) {
    assert.deepEqual(assetsOf(rows, listing, 'en', { now }).map((a) => [a.key, a.file]), [['task:live1', 'meshy_output/shared.glb']], rows[0].id)
  }
  const models = [
    { file: 'meshy_output/chest.glb', size: 10, mtimeMs: T0 + 11 },
    { file: 'props/barrel.glb', size: 10, mtimeMs: T0 + 15 },
    { file: 'other-session/old.glb', size: 10, mtimeMs: T0 - 86_400_000 },
    { file: '.cache/scratch.glb', size: 10, mtimeMs: T0 + 40 },
  ]
  const assets = assetsOf(tasks, models, 'en', { now })
  assert.deepEqual(assets.map((a) => a.key), ['task:m2', 'task:i1', 'task:i1#1', 'file:props/barrel.glb', 'task:m1'])
  const running = assets[0]
  assert.equal(running.phase, 'active')
  assert.equal(running.progress, 42)
  assert.equal(assets.find((a) => a.key === 'task:m1').stage, 'preview')
  assert.deepEqual(assets.filter((a) => a.kind === 'image').map((a) => a.file), ['meshy_output/hero.png', 'meshy_output/hero-2.png'])

  // A file opened explicitly counts even when it predates the session or is hidden.
  const withOld = assetsOf(tasks, models, 'en', { now, include: new Set(['other-session/old.glb']) })
  assert.ok(withOld.some((a) => a.key === 'file:other-session/old.glb'))
  assert.ok(!withOld.some((a) => a.key === 'file:.cache/scratch.glb'))
  // With no Meshy task in the session, only explicitly opened files show.
  assert.deepEqual(assetsOf([], models, 'en', { now }).map((a) => a.key), [])

  assert.equal(findAsset(assets, { taskId: 'i1', file: 'meshy_output/hero-2.png' })?.key, 'task:i1#1')
  assert.equal(findAsset(assets, { taskId: 'i1' })?.key, 'task:i1')
  assert.equal(findAsset(assets, { file: './props/barrel.glb' })?.key, 'file:props/barrel.glb')
  assert.equal(findAsset(assets, { taskId: 'nope' }), undefined)
})

test('assetsOf: a restricted model stays restricted even with a matching workspace file', () => {
  const T0 = 1_700_000_000_000
  // As the host reads such a task: a model with its preview, no formats, nothing to fetch.
  const row = { id: 'w', resource: 'image-to-3d', kind: 'model', taskId: 'free1', status: 'SUCCEEDED', progress: 100, startedAt: T0, createdAt: T0, thumbnail: 'https://assets.meshy.ai/preview.png', model: false, withheld: true, formats: [] }
  const [unsaved] = assetsOf([row], [], 'en', { now: T0 + 60_000 })
  assert.deepEqual([unsaved.key, unsaved.kind, unsaved.phase, unsaved.withheld, unsaved.file, unsaved.thumbnail], ['task:free1', 'model', 'done', true, null, 'https://assets.meshy.ai/preview.png'])
  const [saved] = assetsOf([{ ...row, localFile: 'meshy_output/free1.glb' }], [{ file: 'meshy_output/free1.glb', size: 1, mtimeMs: T0 + 10 }], 'en', { now: T0 + 60_000 })
  assert.deepEqual([saved.key, saved.file], ['task:free1', 'meshy_output/free1.glb'])
  assert.equal(saved.withheld, true)
})

test('fileAddress: round-trips through sessionFileOf', () => {
  const address = fileAddress('abc 1', './meshy_output/my model.glb')
  assert.equal(address, 'dsh-resource://file/session/abc%201/meshy_output/my%20model.glb')
  assert.deepEqual(sessionFileOf(address), { sessionId: 'abc 1', path: 'meshy_output/my model.glb' })
})

test('assetsOf: a rig shows its source model name and picture and is marked animated', () => {
  const T0 = 1_700_000_000_000
  const tasks = [
    { id: 'm', resource: 'image-to-3d', taskId: 'src1', status: 'SUCCEEDED', progress: 100, startedAt: T0, createdAt: T0, title: 'Husky', thumbnail: 'https://assets.meshy.ai/husky.png' },
    { id: 'r', resource: 'rigging', taskId: 'rig1', status: 'SUCCEEDED', progress: 100, startedAt: T0 + 10, createdAt: T0 + 10, parentTaskId: 'src1', variants: ['rigged', 'walking', 'running'] },
  ]
  const rig = assetsOf(tasks, [], 'en', { now: T0 + 60_000 }).find((a) => a.taskId === 'rig1')
  assert.equal(rig.title, 'Husky · Rigging')
  assert.equal(rig.thumbnail, 'https://assets.meshy.ai/husky.png')
  assert.equal(rig.animated, true)
  assert.deepEqual(rig.variants, ['rigged', 'walking', 'running'])
  // A rig's walking GLB saved beside the rigged one opens the rig in the Studio.
  const saved = assetsOf([tasks[0], { ...tasks[1], localFile: 'meshy_output/husky-rigged.glb', files: ['meshy_output/husky-rigged.glb', 'meshy_output/husky-walk.glb'] }], [
    { file: 'meshy_output/husky-rigged.glb', size: 1, mtimeMs: T0 + 20 },
    { file: 'meshy_output/husky-walk.glb', size: 1, mtimeMs: T0 + 20 },
  ], 'en', { now: T0 + 60_000 })
  assert.equal(findAsset(saved, { file: 'meshy_output/husky-walk.glb' })?.key, 'task:rig1')
  assert.equal(findAsset(saved, { file: './meshy_output/husky-rigged.glb' })?.key, 'task:rig1')
  assert.ok(!saved.some((a) => a.key === 'file:meshy_output/husky-walk.glb'))
  const files = assetsOf([tasks[0]], [{ file: 'meshy_output/husky-walking.glb', size: 1, mtimeMs: T0 + 5 }], 'en', { now: T0 + 60_000 })
  assert.equal(files.find((a) => a.file === 'meshy_output/husky-walking.glb').animated, true)
  assert.equal(actionPrompt('animate', { taskId: 'rig1' }, 'en'), 'Give the rigged task rig1 another animation: ')
})

test('assetsOf: a rig carries the skeleton its request asked for, and an animation its rig\'s', () => {
  const T0 = 1_700_000_000_000
  const tasks = [
    { id: 'm', resource: 'image-to-3d', taskId: 'dog', status: 'SUCCEEDED', progress: 100, startedAt: T0, createdAt: T0, title: 'Corgi' },
    { id: 'r', resource: 'rig', taskId: 'rig4', status: 'SUCCEEDED', progress: 100, startedAt: T0 + 10, createdAt: T0 + 10, parentTaskId: 'dog', rigType: 'quadruped', variants: ['rigged', 'walking', 'running'] },
    { id: 'a', resource: 'animate', taskId: 'anim4', status: 'SUCCEEDED', progress: 100, startedAt: T0 + 20, createdAt: T0 + 20, parentTaskId: 'rig4', variants: ['animation'] },
    { id: 'h', resource: 'rig', taskId: 'rig2', status: 'SUCCEEDED', progress: 100, startedAt: T0 + 30, createdAt: T0 + 30, rigType: 'biped', variants: ['rigged'] },
    { id: 'x', resource: 'animate', taskId: 'anim9', status: 'SUCCEEDED', progress: 100, startedAt: T0 + 40, createdAt: T0 + 40, parentTaskId: 'elsewhere', variants: ['animation'] },
  ]
  const assets = assetsOf(tasks, [{ file: 'meshy_output/fox-walking.glb', size: 1, mtimeMs: T0 + 50 }], 'en', { now: T0 + 60_000 })
  const of = (key) => assets.find((a) => a.key === key)?.rigType
  assert.equal(of('task:rig4'), 'quadruped')
  assert.equal(of('task:anim4'), 'quadruped')
  assert.equal(of('task:rig2'), 'biped')
  assert.equal(of('task:dog'), null)
  // A rig this chat did not make, or a workspace file: unknown, so the Studio offers every motion.
  assert.equal(of('task:anim9'), null)
  assert.equal(of('file:meshy_output/fox-walking.glb'), null)
  // The lead step those give: a four-legged rig asks for another animation; a humanoid, or a rig
  // of unknown kind, gets the menu of a motion described in words or taken from a video.
  assert.deepEqual(MOTION_STEPS, ['motionText', 'motionVideo'])
  assert.equal(motionLead(of('task:rig4')), 'animate')
  assert.equal(motionLead(of('task:anim4')), 'animate')
  assert.equal(motionLead(of('task:rig2')), MOTION_STEPS)
  assert.equal(motionLead(of('task:anim9')), MOTION_STEPS)
  assert.equal(motionLead(of('file:meshy_output/fox-walking.glb')), MOTION_STEPS)
  assert.equal(motionLead(undefined), MOTION_STEPS)
})

test('libraryShows: a failed read shows its error even after a signed-out answer; signed out and empty stay', () => {
  const base = { loading: false, items: 0, authenticated: true, error: false, visible: 0 }
  // Signed out, then the next read fails (502): the error and its retry, not the sign-in hint.
  assert.equal(libraryShows({ ...base, authenticated: false, error: true }), 'error')
  assert.equal(libraryShows({ ...base, authenticated: false }), 'signedOut')
  assert.equal(libraryShows(base), 'empty')
  assert.equal(libraryShows({ ...base, items: 3, visible: 3 }), 'items')
  assert.equal(libraryShows({ ...base, loading: true }), 'loading')
  assert.equal(libraryShows({ ...base, loading: true, items: 3, visible: 3 }), 'items')
})

test('showcase: works keep their pictures and turntables in one place', async () => {
  const { WORKS, workMediaUrl } = await import('../src/client/home.ts')
  assert.equal(new Set(WORKS.map((w) => w.id)).size, WORKS.length, 'work ids are unique')
  for (const w of WORKS) assert.ok(typeof w.image === 'string' && typeof w.video === 'string' && typeof w.film === 'string', `${w.id} has its media fields`)
  // A still or turntable is a path on the user's site's CDN, or a full https URL as it is.
  assert.equal(workMediaUrl('global', ''), null)
  assert.equal(workMediaUrl('global', 'meshy-connectors/dsh/works/gilded-owl/cover.webp'), 'https://cdn.meshy.ai/meshy-connectors/dsh/works/gilded-owl/cover.webp')
  assert.equal(workMediaUrl('cn', '/meshy-connectors/dsh/works/gilded-owl/cover.webp'), 'https://cdn.meshy.cn/meshy-connectors/dsh/works/gilded-owl/cover.webp')
  assert.equal(workMediaUrl('cn', 'https://example.com/owl.mp4'), 'https://example.com/owl.mp4')
})

test('showcase: each work keeps its files in its own folder, and the host fetches exactly the models and films the page offers', async () => {
  const { WORKS } = await import('../src/client/home.ts')
  const { WORK_FILMS, WORK_MODELS, workFilmUrl, workModelUrl } = await import('../lib/tasks.js')
  for (const w of WORKS) {
    const dir = /^meshy-connectors\/dsh\/works\/([a-z0-9-]+)\/cover\.webp$/.exec(w.image)?.[1]
    assert.ok(dir, `${w.id}: its still is its folder's cover.webp`)
    if (w.video) assert.equal(w.video, `meshy-connectors/dsh/works/${dir}/demo.mp4`, `${w.id}: its turntable sits beside it`)
    // A work's preview ends on its model, or else on its film as delivered.
    assert.equal(w.film, w.models.length ? '' : `meshy-connectors/dsh/works/${dir}/demo-hd.mp4`, `${w.id}: a film exactly when there is no model`)
    const host = WORK_MODELS.get(w.id)
    if (w.models.length) {
      assert.equal(host?.dir, dir, `${w.id}: the host knows its model folder`)
      assert.deepEqual([...host.models.keys()], w.models.map((m) => m.id), `${w.id}: the host knows the same models, in the same order`)
      for (const m of w.models) assert.match(workModelUrl(w.id, 'cn', m.id), new RegExp(`^https://cdn\\.meshy\\.cn/meshy-connectors/dsh/works/${dir}/model-[a-z0-9-]+\\.glb$`))
    } else assert.equal(host, undefined, `${w.id}: the host knows no model for a work shown by its film`)
    assert.equal(WORK_FILMS.get(w.id), w.film ? dir : undefined, `${w.id}: the host knows its film folder only when it has one`)
    if (w.film) assert.equal(workFilmUrl(w.id, 'global'), `https://cdn.meshy.ai/${w.film}`)
  }
  assert.equal(WORK_MODELS.size, WORKS.filter((w) => w.models.length).length, 'no model the page does not show')
  assert.equal(WORK_FILMS.size, WORKS.filter((w) => w.film).length, 'no film the page does not show')
})

test('showcase: a work can be closed while it loads (nothing is stacked over the close button)', async () => {
  const { readFileSync } = await import('node:fs')
  const css = readFileSync(new URL('../src/client/common.tsx', import.meta.url), 'utf8')
  const rule = (selector) => css.match(new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\{([^}]*)\\}'))?.[1] ?? ''
  assert.match(rule('.meshy-video-close'), /z-index:2/, 'the close button sits above the layer')
  assert.doesNotMatch(rule('.meshy-work-preview-media .meshy-overlay'), /z-index/, 'the loading overlay does not cover it')
})

test('showcase: three parts told apart by the data, detailed models, low-poly models, then films, together all the works once each', async () => {
  const { WORKS, WORK_GROUPS } = await import('../src/client/home.ts')
  const [detailed, lowPoly, videos] = WORK_GROUPS
  assert.deepEqual(WORK_GROUPS.map((g) => g.id), ['highDetail', 'lowPoly', 'videos'])
  assert.ok(detailed.works.every((w) => w.models.length > 0 && !w.lowPoly) && lowPoly.works.every((w) => w.models.length > 0 && w.lowPoly) && videos.works.every((w) => w.models.length === 0))
  assert.deepEqual([...detailed.works.map((w) => w.id)], ['mouseRanger', 'poetMerman', 'oldWoman', 'gildedOwl', 'jadeDisc'])
  assert.deepEqual([...videos.works.map((w) => w.id)], ['iceQueen', 'ladyM', 'goblinKid', 'detectiveRoom', 'zenCorner'])
  const all = [...detailed.works, ...lowPoly.works, ...videos.works].map((w) => w.id)
  assert.equal(all.length, WORKS.length)
  assert.deepEqual([...all].sort(), WORKS.map((w) => w.id).sort())
  for (const g of WORK_GROUPS) for (const [lang, copy] of [['en', en], ['zh', zh]]) assert.ok(copy[`home.work.group.${g.id}`], `${lang} home.work.group.${g.id}`)
})

test('showcase: a work with several models opens on its first unless told otherwise; each has its still and its name in both languages', async () => {
  const { WORKS, firstModel } = await import('../src/client/home.ts')
  const oldWoman = WORKS.find((w) => w.id === 'oldWoman')
  // Listed as the four moods are said, and it opens on joy, the first (model-full.glb).
  assert.deepEqual(oldWoman.models.map((m) => m.id), ['xi', 'nu', 'ai', 'le'])
  assert.equal(firstModel(oldWoman), 'xi')
  for (const w of WORKS) {
    const ids = w.models.map((m) => m.id)
    if (!ids.length) { assert.equal(firstModel(w), undefined, `${w.id}: no model to open on`); continue }
    assert.ok(ids.includes(firstModel(w)), `${w.id}: it opens on one of its own models`)
    if (ids.length === 1) { assert.deepEqual(ids, ['full'], `${w.id}: a single model is the folder's model-full.glb`); continue }
    const dir = /works\/([a-z0-9-]+)\//.exec(w.image)[1]
    for (const [lang, copy] of [['en', en], ['zh', zh]]) {
      assert.ok(copy[`home.work.${w.id}.models`], `${lang} home.work.${w.id}.models`)
      for (const m of w.models) assert.ok(copy[`home.work.${w.id}.model.${m.id}`], `${lang} home.work.${w.id}.model.${m.id}`)
    }
    for (const m of w.models) assert.match(m.thumb, new RegExp(`^meshy-connectors/dsh/works/${dir}/result-\\d{2}\\.webp$`), `${w.id}/${m.id}: its still sits beside it`)
  }
})

test("showcase: a model's card names no video and shows no player control; a film's card keeps both", async () => {
  const { readFileSync } = await import('node:fs')
  const src = readFileSync(new URL('../src/client/studio-page.tsx', import.meta.url), 'utf8')
  assert.match(src, /const control = !!video && !hasModel/)
  assert.match(src, /\{control && \(\s*<span className="meshy-work-play"/)
  assert.ok(en['home.work.withModel'] && zh['home.work.withModel'])
  assert.doesNotMatch(en['home.work.withModel'], /video/i)
  assert.doesNotMatch(zh['home.work.withModel'], /视频/)
})

test("showcase: the old woman's moods are ordered once: the buttons and the description name them alike, in the same order", async () => {
  const { WORKS, listModels } = await import('../src/client/home.ts')
  const oldWoman = WORKS.find((w) => w.id === 'oldWoman')
  const fill = (copy) => (key, params = {}) => copy[key].replace(/\{(\w+)\}/g, (_, k) => String(params[k]))
  for (const [lang, copy, list, body] of [
    ['zh', zh, '喜、怒、哀、乐', '同一位老奶奶的喜、怒、哀、乐四种表情，每种一个 Meshy 7 模型。'],
    ['en', en, 'joy, anger, sorrow and delight', 'One old woman in four moods (joy, anger, sorrow and delight), each its own Meshy 7 model.'],
  ]) {
    const t = fill(copy)
    const buttons = oldWoman.models.map((m) => t(`home.work.oldWoman.model.${m.id}`))
    assert.equal(listModels(oldWoman, t), list, lang)
    assert.equal(t('home.work.oldWoman.body', { models: listModels(oldWoman, t) }), body, lang)
    // The copy itself names no mood: the order comes only from WORKS.
    for (const name of buttons) assert.ok(!copy['home.work.oldWoman.body'].includes(name), `${lang}: ${name} is not written into the description`)
    const at = buttons.map((name) => body.indexOf(name))
    assert.deepEqual([...at].sort((a, b) => a - b), at, `${lang}: the description lists them in the buttons' order`)
  }
})

test('showcase: the mood buttons show only their stills; each is named, and its tooltip says so, from the same list', async () => {
  const { readFileSync } = await import('node:fs')
  const src = readFileSync(new URL('../src/client/studio-page.tsx', import.meta.url), 'utf8')
  const picker = src.slice(src.indexOf('function ModelPicker'), src.indexOf('\n}\n', src.indexOf('function ModelPicker')))
  assert.match(picker, /const word = t\(`home\.work\.\$\{work\}\.model\.\$\{m\.id\}`\)/)
  assert.match(picker, /aria-label=\{name\} title=\{name\}/)
  assert.doesNotMatch(picker, /<span>/, 'no words beside the stills')
})

test('showcase model files: the shown one comes down first, the rest one at a time in order; a pick jumps the queue; closing cancels all', async () => {
  const { createModelQueue } = await import('../src/client/model-queue.ts')
  const runs = []
  const states = {}
  // How many are coming down at once, counted as the downloads start and end.
  let active = 0
  let most = 0
  const queue = createModelQueue({
    ids: ['xi', 'nu', 'ai', 'le'],
    first: 'xi',
    load: (id, signal, report) => new Promise((resolve, reject) => {
      most = Math.max(most, ++active)
      let ended = false
      const end = (fn) => (value) => { if (!ended) { ended = true; active-- } fn(value) }
      runs.push({ id, signal, resolve: end(resolve), reject: end(reject), report })
      signal.addEventListener('abort', () => end(reject)(new DOMException('aborted', 'AbortError')))
    }),
    onChange: (id, state) => { states[id] = state },
  })
  const settle = () => new Promise((r) => setTimeout(r, 0))
  const order = () => runs.map((r) => r.id)
  const status = () => Object.fromEntries(Object.entries(states).map(([id, s]) => [id, s.status]))

  // The shown one alone first: the others wait, so they do not slow it down.
  assert.deepEqual(order(), ['xi'])
  assert.deepEqual(status(), { xi: 'loading', nu: 'queued', ai: 'queued', le: 'queued' })
  runs[0].report.progress(28, 135)
  assert.deepEqual(states.xi.progress, [28, 135])
  runs[0].resolve()
  await settle()
  // Then the rest, in their order, one at a time.
  assert.equal(states.xi.status, 'ready')
  assert.deepEqual(order(), ['xi', 'nu'])

  // Picking one still waiting: it goes first, and the one coming down is cancelled to wait right behind it.
  queue.want('le')
  await settle()
  assert.equal(runs[1].signal.aborted, true, 'the background download is cancelled')
  assert.equal(states.nu.status, 'queued')
  assert.deepEqual(order(), ['xi', 'nu', 'le'])
  assert.equal(states.le.status, 'loading')
  // A ready one, or the one coming down, changes nothing.
  queue.want('xi')
  queue.want('le')
  assert.equal(runs.length, 3)
  runs[2].resolve()
  await settle()
  assert.deepEqual(order(), ['xi', 'nu', 'le', 'nu'], 'the one put back comes next')

  // A failure does not stop the others; a retry goes first.
  runs[3].reject(new Error('HTTP 502'))
  await settle()
  assert.equal(states.nu.status, 'failed')
  assert.deepEqual(order().at(-1), 'ai')
  queue.retry('nu')
  await settle()
  assert.equal(runs[4].signal.aborted, true)
  assert.deepEqual(order().at(-1), 'nu')

  // Closing: the one coming down is cancelled, nothing more starts, and a late answer changes nothing.
  queue.close()
  await settle()
  assert.equal(runs[5].signal.aborted, true)
  assert.equal(runs.length, 6)
  runs[5].resolve()
  await settle()
  assert.equal(states.nu.status, 'loading')
  assert.equal(states.ai.status, 'queued')
  // At no time were two coming down at once, and none is left running.
  assert.equal(most, 1)
  assert.equal(active, 0)
})

test('showcase models: a single model loads alone as before, and one put back never turns ready late', async () => {
  const { createModelQueue } = await import('../src/client/model-queue.ts')
  const runs = []
  const seen = []
  const queue = createModelQueue({
    ids: ['full'], first: 'full',
    load: (id, signal) => new Promise((resolve) => runs.push({ id, signal, resolve })),
    onChange: (id, state) => seen.push(`${id}:${state.status}`),
  })
  assert.deepEqual(seen, ['full:queued', 'full:loading'])
  runs[0].resolve()
  await new Promise((r) => setTimeout(r, 0))
  assert.deepEqual(seen, ['full:queued', 'full:loading', 'full:ready'])
  queue.close()

  const late = []
  const two = createModelQueue({
    ids: ['a', 'b'], first: 'a',
    load: (id, signal) => new Promise((resolve) => late.push({ id, signal, resolve })),
    onChange: (id, state) => seen.push(`${id}:${state.status}`),
  })
  two.want('b')
  late[0].resolve()
  await new Promise((r) => setTimeout(r, 0))
  assert.ok(!seen.includes('a:ready'), 'a put back does not turn ready when its old download answers')
  two.close()
})

test('showcase models: one drawn at a time; a switch lets the drawn one go before the next is prepared; closing lets it go', async () => {
  const { createModelView } = await import('../src/client/model-queue.ts')
  const mounts = []
  const states = []
  let held = 0
  let most = 0
  let preparing = 0
  let mostPreparing = 0
  const view = createModelView({
    mount: (id, signal) => new Promise((resolve, reject) => {
      mostPreparing = Math.max(mostPreparing, ++preparing)
      const done = () => { preparing-- }
      mounts.push({
        id,
        signal,
        resolve: () => { done(); most = Math.max(most, ++held); resolve({ id, disposed: false, dispose() { if (!this.disposed) { this.disposed = true; held-- } } }) },
        reject: (e) => { done(); reject(e) },
      })
    }),
    onChange: (state) => states.push(state),
  })
  const settle = () => new Promise((r) => setTimeout(r, 0))

  view.show('xi')
  await settle()
  assert.deepEqual(mounts.map((m) => m.id), ['xi'])
  mounts[0].resolve()
  await settle()
  assert.deepEqual(states.at(-1), { drawn: 'xi' })
  assert.equal(held, 1)

  // A switch: the drawn one goes at once, then the next is prepared.
  view.show('nu')
  assert.equal(held, 0, 'joy is let go before anger is prepared')
  await settle()
  assert.deepEqual(mounts.map((m) => m.id), ['xi', 'nu'])
  // Picks faster than preparing: the next waits for the one being prepared, which is let go as soon as it is done.
  view.show('ai')
  await settle()
  assert.deepEqual(mounts.map((m) => m.id), ['xi', 'nu'], 'sorrow waits until anger has finished preparing')
  assert.equal(mounts[1].signal.aborted, true, 'anger is told to stop preparing')
  mounts[1].resolve()
  await settle()
  assert.equal(held, 0, 'anger, no longer wanted, is let go as soon as it is ready')
  assert.ok(!states.some((s) => s.drawn === 'nu'), 'and never shown as drawn')
  assert.deepEqual(mounts.map((m) => m.id), ['xi', 'nu', 'ai'])
  mounts[2].resolve()
  await settle()
  assert.deepEqual(states.at(-1), { drawn: 'ai' })
  assert.equal(held, 1)

  // A failure can be tried again; the same model shown twice is prepared once.
  view.show('le')
  await settle()
  mounts[3].reject(new Error('bad model'))
  await settle()
  assert.equal(states.at(-1).failed.id, 'le')
  view.show('le')
  await settle()
  assert.deepEqual(mounts.map((m) => m.id), ['xi', 'nu', 'ai', 'le', 'le'])
  view.show('le')
  await settle()
  assert.equal(mounts.length, 5)
  mounts[4].resolve()
  await settle()

  // Nothing shown while a file is still coming down; closing lets the drawn one go and prepares nothing more.
  view.show(undefined)
  assert.equal(held, 0)
  // Closed while one is being prepared: it is let go as soon as it is ready.
  view.show('xi')
  await settle()
  assert.equal(mounts.length, 6)
  view.close()
  assert.equal(mounts[5].signal.aborted, true, 'closing tells the one being prepared to stop')
  mounts[5].resolve()
  await settle()
  assert.equal(held, 0, 'a model ready after the preview closed is let go')
  assert.deepEqual(states.at(-1), {}, 'and never shown as drawn')
  view.show('nu')
  await settle()
  assert.equal(mounts.length, 6, 'nothing is prepared after closing')
  // Closed before one is prepared: it is never prepared at all.
  const early = createModelView({ mount: async (id) => { mounts.push({ id }); return { dispose() {} } }, onChange() {} })
  early.show('xi')
  early.close()
  await settle()
  assert.equal(mounts.length, 6)
  assert.equal(most, 1, 'never two models held at once')
  assert.equal(mostPreparing, 1, 'never two prepared at once')
})

test('showcase textures: brought down to the limit at the same proportions before they are drawn, the full size closed', async () => {
  const { cappedSize, capTextures } = await import('../src/client/texture-cap.ts')
  assert.equal(cappedSize(2048, 2048, 2048), null)
  assert.equal(cappedSize(1024, 512, 2048), null)
  assert.deepEqual(cappedSize(8192, 8192, 2048), [2048, 2048])
  assert.deepEqual(cappedSize(4096, 4096, 2048), [2048, 2048])
  assert.deepEqual(cappedSize(8192, 4096, 2048), [2048, 1024])
  assert.deepEqual(cappedSize(3000, 7000, 2048), [878, 2048])

  const closed = []
  const picture = (name, width, height) => ({ name, width, height, close() { closed.push(name) } })
  const texture = (pic) => ({ isTexture: true, source: { data: pic, needsUpdate: false } })
  const base = texture(picture('base', 8192, 8192))
  const normal = texture(picture('normal', 4096, 4096))
  const small = texture(picture('small', 1024, 1024))
  // A second texture over the same picture (another sampler): brought down once.
  const shared = { isTexture: true, source: base.source }
  const root = { traverse: (visit) => [{ material: { map: base, normalMap: normal } }, { material: [{ roughnessMap: small, emissiveMap: shared }] }, {}].forEach(visit) }
  const asked = []
  const kept = await capTextures(root, 2048, async (pic, w, h) => { asked.push(`${pic.name} ${w}x${h}`); return { name: `${pic.name}@${w}`, width: w, height: h, close() { closed.push(`${pic.name}@${w}`) } } })
  assert.deepEqual(asked, ['base 2048x2048', 'normal 2048x2048'])
  assert.deepEqual(closed, ['base', 'normal'], 'the full-size pictures are closed at once')
  assert.equal(base.source.data.width, 2048)
  assert.equal(shared.source.data, base.source.data)
  assert.equal(base.source.needsUpdate, true)
  assert.equal(small.source.data.name, 'small', 'a texture within the limit is left as it is')
  assert.deepEqual(kept.map((p) => p.name).sort(), ['base@2048', 'normal@2048', 'small'], 'every picture held now, for the viewer to close')
})

test('showcase textures: a picture this browser cannot bring down is drawn full size, as before; a model\'s pictures are there to close', async () => {
  const { capTextures, picturesOf } = await import('../src/client/texture-cap.ts')
  const closed = []
  const picture = (name, width, height) => ({ name, width, height, close() { closed.push(name) } })
  const texture = (pic) => ({ isTexture: true, source: { data: pic, needsUpdate: false } })
  const model = () => {
    const textures = [texture(picture('base', 8192, 8192)), texture(picture('normal', 4096, 4096)), texture(picture('small', 1024, 1024))]
    return { textures, traverse: (visit) => visit({ material: { map: textures[0], normalMap: textures[1], roughnessMap: textures[2] } }) }
  }
  const resize = async (pic, w, h) => {
    if (pic.name === 'normal') throw new Error('cannot resize')
    return { name: `${pic.name}@${w}`, width: w, height: h, close() { closed.push(`${pic.name}@${w}`) } }
  }
  const one = model()
  const fullNormal = one.textures[1].source.data
  const kept = await capTextures(one, 2048, resize)
  assert.deepEqual(kept.map((p) => p.name).sort(), ['base@2048', 'normal', 'small'], 'the one that could not be brought down stays full size')
  assert.deepEqual(closed, ['base'], 'only a picture that was replaced is closed')
  assert.equal(one.textures[1].source.data, fullNormal, 'its texture keeps the very same picture')
  assert.equal(one.textures[1].source.needsUpdate, false)
  // No createImageBitmap at all (as here, in Node): every picture stays as it came, and the model still opens.
  closed.length = 0
  const bare = model()
  const before = bare.textures.map((tx) => tx.source.data)
  assert.deepEqual((await capTextures(bare, 2048)).map((p) => p.name).sort(), ['base', 'normal', 'small'])
  assert.ok(bare.textures.every((tx, i) => tx.source.data === before[i] && !tx.source.needsUpdate), 'every texture keeps its picture')
  assert.deepEqual(closed, [])
  assert.deepEqual(picturesOf(model()).map((p) => p.name).sort(), ['base', 'normal', 'small'])
})

test('showcase textures: only the Showcase brings textures down; the Studio draws a model as it is', async () => {
  const { readFileSync } = await import('node:fs')
  const read = (f) => readFileSync(new URL(`../src/client/${f}`, import.meta.url), 'utf8')
  assert.match(read('studio-page.tsx'), /mountViewer\(el, data, \{ autoRotate: true \}, \{ textureLimit: WORK_TEXTURE_LIMIT, signal \}\)/)
  assert.match(read('studio-page.tsx'), /const WORK_TEXTURE_LIMIT = 2048/)
  assert.doesNotMatch(read('stage.tsx'), /textureLimit/)
  // The viewer closes the pictures it holds (all of them, with a limit or without) when it goes, when it is let go
  // before it is drawn, and when it cannot draw.
  const viewer = read('viewer.ts')
  assert.match(viewer, /const pictures = options\.textureLimit \? await capTextures\(root, options\.textureLimit\) : picturesOf\(root\)/)
  assert.match(viewer, /const closePictures = \(\) => \{\n\s+for \(const picture of pictures\) picture\.close\?\.\(\)/)
  assert.match(viewer, /renderer\.domElement\.remove\(\)\n\s+closePictures\(\)/)
  assert.match(viewer, /if \(signal\?\.aborted\) \{\n\s+for \(const picture of picturesOf\(root\)\) picture\.close\?\.\(\)/)
  assert.match(viewer, /if \(signal\?\.aborted\) \{\n\s+closePictures\(\)/)
  assert.match(viewer, /new WebGLRenderer\(\{ antialias: true, alpha: true \}\)\n\s+\} catch \(error\) \{\n\s+closePictures\(\)/)
})

test('assetsOf: a motion clip stays with the models once it ends, playable only as a GLB, and goes on a character', () => {
  const T0 = 1_700_000_000_000
  const tasks = [
    { id: 't', resource: 'text-to-motion', kind: 'model', taskId: 'tm1', status: 'SUCCEEDED', progress: 100, startedAt: T0, createdAt: T0, prompt: 'a person waves', motion: { format: 'fbx', durationMs: 3000 }, variants: [], formats: ['fbx'] },
    { id: 'v', resource: 'video-to-motion', kind: 'model', taskId: 'vm1', status: 'SUCCEEDED', progress: 100, startedAt: T0 + 10, createdAt: T0 + 10, motion: { format: 'glb', durationMs: 12300 }, variants: ['motion'], formats: ['glb'] },
    // Running, before the host has read its output: its resource says it is one.
    { id: 'r', resource: 'video-to-motion', taskId: 'vm2', status: 'IN_PROGRESS', progress: 40, startedAt: T0 + 20, createdAt: T0 + 20 },
  ]
  const assets = assetsOf(tasks, [], 'en', { now: T0 + 60_000 })
  const text = assets.find((a) => a.taskId === 'tm1')
  const video = assets.find((a) => a.taskId === 'vm1')
  assert.equal(text.kind, 'model')
  assert.deepEqual(text.motion, { format: 'fbx', durationMs: 3000 })
  assert.equal(text.animated, false, 'an FBX or BVH clip has nothing to play here')
  assert.equal(video.kind, 'model')
  assert.equal(video.animated, true, 'a GLB clip plays in the viewer')
  assert.deepEqual(assets.find((a) => a.taskId === 'vm2').motion, { format: null, durationMs: null })
  assert.equal(assets.find((a) => a.taskId === 'vm2').phase, 'active')
  // Other assets are not motions.
  assert.equal(assetsOf([{ id: 'm', resource: 'image-to-3d', taskId: 'm1', status: 'SUCCEEDED', startedAt: T0, createdAt: T0 }], [], 'en', { now: T0 }).at(0).motion, null)
  // Its card names the type and length; its step asks for it to be put on a rigged humanoid.
  assert.equal(motionLabel(text, 'en'), 'Text to motion · 3 s')
  assert.equal(motionLabel(video, 'zh'), '视频生动作 · 12.3 秒')
  assert.equal(motionLabel({ resource: 'text-to-motion', motion: { format: null, durationMs: null } }, 'zh'), '文生动作')
  assert.equal(motionLength({ format: 'bvh', durationMs: 4500 }, 'en'), '4.5 s')
  assert.equal(motionLength(null, 'en'), null)
  assert.equal(actionPrompt('applyMotion', { taskId: 'tm1' }, 'zh'), '把动作 任务 tm1 套到绑好骨骼的人形角色上：')
  assert.equal(actionPrompt('applyMotion', { taskId: 'tm1' }, 'en'), 'Apply the motion task tm1 to a rigged humanoid character: ')
  assert.ok(en['motion.note'] && zh['motion.note'])
  // What the Studio, My assets and a file's preview show: the note for a clip with no GLB, the viewer
  // for a video's GLB; the same for a task row the host has not read yet, by its resource.
  assert.equal(motionWithoutModel(text), true)
  assert.equal(motionWithoutModel(video), false)
  assert.equal(motionWithoutModel({ resource: 'text-to-motion' }), true)
  assert.equal(motionWithoutModel({ resource: 'video-to-motion', variants: [] }), true)
  assert.equal(motionWithoutModel({ resource: 'video-to-motion', motion: { format: 'glb', durationMs: 1000 }, variants: ['motion'] }), false)
  assert.equal(motionWithoutModel({ resource: 'animate', variants: ['animation'] }), false)
  // The link is gone but the clip's GLB is in the workspace: it plays from there; an FBX still does not.
  assert.equal(motionWithoutModel({ resource: 'video-to-motion', variants: [], file: 'meshy_output/dance.glb' }), false)
  assert.equal(motionWithoutModel({ resource: 'text-to-motion', variants: [], file: 'meshy_output/wave.fbx' }), true)
  assert.equal(motionWithoutModel({ resource: 'image-to-3d', variants: [] }), false)
})
