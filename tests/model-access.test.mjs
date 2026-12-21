// Offline tests for which task models the page shows by the account's plan (src/client/model-access.ts),
// and the words a restricted model's stage has for each plan, in both languages.
import test from 'node:test'
import assert from 'node:assert/strict'
import { modelAccess, planFrom, UNKNOWN_PLAN, withheldCase } from '../src/client/model-access.ts'
import { en, zh } from '../src/client/locales.ts'

test('planFrom: reads the plan from /api/meshy.access, an access=1 recheck and a links_withheld 403', () => {
  assert.deepEqual(planFrom({ plan: 'pro', unmetered: true }), { plan: 'pro', unmetered: true })
  assert.deepEqual(planFrom({ available: false, plan: 'starter', unmetered: false }), { plan: 'starter', unmetered: false })
  assert.deepEqual(
    planFrom({ error: 'x', code: 'links_withheld', taskId: 't', plan: 'free', unmetered: false }),
    { plan: 'free', unmetered: false },
  )
  // What the host does not know stays unknown, never a guess.
  assert.deepEqual(planFrom({ plan: null, unmetered: null }), UNKNOWN_PLAN)
  assert.deepEqual(planFrom({}), UNKNOWN_PLAN)
  assert.deepEqual(planFrom(null), UNKNOWN_PLAN)
  assert.deepEqual(planFrom({ plan: '', unmetered: 'yes' }), UNKNOWN_PLAN)
  assert.deepEqual(planFrom({ plan: 'max_unlimited' }), { plan: 'max_unlimited', unmetered: null })
})

test('modelAccess: a model without links shows only on a plan whose downloads are not counted', () => {
  // A model with links shows whatever the plan, read or not.
  assert.equal(modelAccess(false, undefined), 'open')
  assert.equal(modelAccess(undefined, { plan: 'free', unmetered: false }), 'open')
  // Without links: nothing is said until the plan is read, so a plan that downloads it never flashes the website.
  assert.equal(modelAccess(true, undefined), 'pending')
  assert.equal(modelAccess(true, { plan: 'pro', unmetered: true }), 'open')
  assert.equal(modelAccess(true, { plan: 'free', unmetered: false }), 'restricted')
  assert.equal(modelAccess(true, { plan: 'starter', unmetered: false }), 'restricted')
  assert.equal(modelAccess(true, UNKNOWN_PLAN), 'restricted')
})

test('withheldCase: Free and Starter by name, other counted plans in general words, an unknown plan as nothing', () => {
  assert.equal(withheldCase({ plan: 'free', unmetered: false }), 'free')
  assert.equal(withheldCase({ plan: 'starter', unmetered: false }), 'starter')
  assert.equal(withheldCase({ plan: 'basic', unmetered: false }), 'other')
  assert.equal(withheldCase({ plan: null, unmetered: false }), 'other')
  assert.equal(withheldCase(UNKNOWN_PLAN), 'unknown')
  // A plan name without the download rule is not enough to name it.
  assert.equal(withheldCase({ plan: 'free', unmetered: null }), 'unknown')
  // Contradicting the 403 that brought the stage here: nothing about the plan.
  assert.equal(withheldCase({ plan: 'pro', unmetered: true }), 'unknown')
})

test('withheld stage: every case has its words, and only Free and Starter name a plan', () => {
  for (const [lang, copy] of [['en', en], ['zh', zh]]) {
    for (const shown of ['free', 'starter', 'other']) {
      assert.ok(copy[`viewer.withheld.${shown}`] && copy[`viewer.withheld.${shown}.hint`], `${lang} ${shown}`)
    }
    assert.ok(copy['viewer.withheld.unknown'], `${lang} unknown`)
    assert.ok(!(`viewer.withheld.unknown.hint` in copy), `${lang}: an unknown plan offers only the website`)
    for (const key of ['viewer.upgrade', 'viewer.upgradePro', 'viewer.previewOnline', 'viewer.downloadAuth', 'viewer.downloadAuth.hint', 'viewer.downloadAuth.action']) {
      assert.ok(copy[key], `${lang} ${key}`)
    }
  }
  assert.match(en['viewer.withheld.free'], /Free plan/)
  assert.match(zh['viewer.withheld.free'], /免费套餐/)
  assert.match(en['viewer.withheld.starter'], /Starter/)
  assert.match(zh['viewer.withheld.starter'], /Starter/)
  for (const key of ['viewer.withheld.other', 'viewer.withheld.other.hint']) {
    assert.doesNotMatch(en[key], /\b(Free|Starter|Pro)\b/, key)
    assert.doesNotMatch(zh[key], /免费套餐|Starter|Pro/, key)
  }
  assert.doesNotMatch(en['viewer.withheld.unknown'], /\b(free|Free|Starter|Pro|plan)\b/)
  assert.doesNotMatch(zh['viewer.withheld.unknown'], /免费|Starter|Pro|套餐/)
})
