// Offline tests for reads of the Meshy account across a sign-out (src/client/sign-in-reads.ts): a
// status or My assets read that started before it and lands after it is dropped, so the previous
// account's balance or assets are not written back.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readForSignIn } from '../src/client/sign-in-reads.ts'

function deferred() {
  let resolve, reject
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail })
  return { promise, resolve, reject }
}

test('account reads: a read under an unchanged sign-in gives its answer', async () => {
  const revision = 3
  assert.deepEqual(await readForSignIn(() => revision, async () => ({ balance: 120 })), { balance: 120 })
})

test('account reads: a read from before a sign-out that lands after it is dropped; the read after it is kept', async () => {
  let revision = 0
  const before = deferred()
  const stale = readForSignIn(() => revision, () => before.promise)
  // Signed out while the first read is under way; the page reads again under the new sign-in.
  revision++
  const fresh = readForSignIn(() => revision, async () => ({ authenticated: false }))
  assert.deepEqual(await fresh, { authenticated: false })
  // The first read lands last, with the previous account's balance.
  before.resolve({ authenticated: true, balance: 120 })
  assert.equal(await stale, undefined)
})

test('account reads: a read that lands before the sign-out is still kept', async () => {
  let revision = 0
  const before = deferred()
  const read = readForSignIn(() => revision, () => before.promise)
  before.resolve({ items: ['a'] })
  const kept = await read
  revision++
  assert.deepEqual(kept, { items: ['a'] })
})

test('account reads: a failure from before a sign-out is dropped too; one under the current sign-in still fails', async () => {
  let revision = 0
  const before = deferred()
  const stale = readForSignIn(() => revision, () => before.promise)
  revision++
  before.reject(new Error('502'))
  assert.equal(await stale, undefined)
  await assert.rejects(readForSignIn(() => revision, async () => { throw new Error('502') }), /502/)
})
