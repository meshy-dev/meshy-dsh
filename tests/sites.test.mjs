// Offline tests for the links out to Meshy's sites (src/client/sites.ts): each goes to the
// account's own site and carries utm_source=dsh, so Meshy can count what DeepSeek Harness brings.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { isMeshyHost, modelPreviewUrl, siteUrl, SITES, tagged, UTM_SOURCE } from '../src/client/sites.ts'
import { en, zh } from '../src/client/locales.ts'

test('sites: a page of each site carries utm_source=dsh, on meshy.ai for global and meshy.cn for China', () => {
  assert.equal(UTM_SOURCE, 'dsh')
  assert.equal(siteUrl('global'), 'https://www.meshy.ai/?utm_source=dsh')
  assert.equal(siteUrl('cn'), 'https://meshy.cn/?utm_source=dsh')
  assert.equal(siteUrl('global', '/pricing'), 'https://www.meshy.ai/pricing?utm_source=dsh')
  assert.equal(siteUrl('cn', '/pricing'), 'https://meshy.cn/pricing?utm_source=dsh')
  assert.equal(modelPreviewUrl('cn', 'task-1'), 'https://meshy.cn/workspace?select_task=task-1&utm_source=dsh')
  assert.equal(modelPreviewUrl('global', 'task&x=1'), 'https://www.meshy.ai/workspace?select_task=task%26x%3D1&utm_source=dsh')
  assert.equal(siteUrl('cn', '/integrations/unreal-engine'), 'https://meshy.cn/integrations/unreal-engine?utm_source=dsh')
})

test('sites: the docs and a sign-in link keep what they had and gain utm_source once', () => {
  assert.equal(tagged(`${SITES.global.docs}/zh`), 'https://docs.meshy.ai/zh?utm_source=dsh')
  assert.equal(tagged(SITES.cn.docs), 'https://docs.meshy.cn/?utm_source=dsh')
  assert.equal(
    tagged('https://www.meshy.ai/device?user_code=ABCD-EFGH'),
    'https://www.meshy.ai/device?user_code=ABCD-EFGH&utm_source=dsh',
  )
  assert.equal(tagged(tagged('https://meshy.cn/pricing')), 'https://meshy.cn/pricing?utm_source=dsh')
  assert.equal(tagged('https://meshy.cn/pricing?utm_source=other'), 'https://meshy.cn/pricing?utm_source=dsh')
})

test('sites: links to anywhere else, and what does not parse, are left alone', () => {
  for (const url of [
    'https://github.com/meshy-dev/meshy-dsh',
    'https://notmeshy.ai/pricing',
    'https://meshy.ai.example.com/',
    'mailto:support@meshy.ai',
    '/relative/path',
    '',
  ]) assert.equal(tagged(url), url)
  assert.equal(isMeshyHost('meshy.ai'), true)
  assert.equal(isMeshyHost('www.meshy.ai'), true)
  assert.equal(isMeshyHost('docs.meshy.cn'), true)
  assert.equal(isMeshyHost('evilmeshy.ai'), false)
})

test('sites: no client module builds a link from a site address by hand', () => {
  const dir = new URL('../src/client/', import.meta.url)
  for (const name of readdirSync(dir).filter((f) => /\.tsx?$/.test(f) && f !== 'sites.ts')) {
    const lines = readFileSync(new URL(name, dir), 'utf8').split('\n')
    for (const line of lines.filter((l) => /SITES(\.\w+|\[[^\]]+\])\.(web|docs)\b/.test(l))) {
      assert.match(line, /\btagged\(/, `${name} should link through siteUrl or tagged: ${line.trim()}`)
    }
  }
})

test('welcome: the Text / image to 3D card puts a request in the message box, in both languages', () => {
  assert.equal(en['welcome.try.create.prompt'], 'Use Meshy to make a 3D model for me')
  assert.equal(zh['welcome.try.create.prompt'], '用 Meshy 帮我生成一个 3D 模型')
})
