import test from 'node:test'
import assert from 'node:assert/strict'
import { GrapplerPlanBuilder } from '../../src/launcher/GrapplerPlanBuilder.js'

test('worker progress, cancellation, and stale replies cannot resolve a superseded build', async () => {
  const previous = globalThis.Worker
  class FakeWorker {
    postMessage(message) { this.message = message }
    terminate() { this.terminated = true }
    reply(data) { this.onmessage({ data: { id: this.message.id, ...data } }) }
  }
  globalThis.Worker = FakeWorker
  try {
    const builder = new GrapplerPlanBuilder()
    const progress = []
    const first = builder.request('build', {}, value => progress.push(value))
    builder.worker.reply({ progress: { label: 'Finding grips', fraction: 0.2 } })
    assert.deepEqual(progress, [{ label: 'Finding grips', fraction: 0.2 }])
    builder.worker.reply({ result: { peak: 123 } })
    assert.deepEqual(await first, { peak: 123 })
    const cancelled = builder.request('chart')
    const rejection = assert.rejects(cancelled, { name: 'AbortError' })
    builder.dispose()
    await rejection
    builder.worker.reply({ result: 'stale result' })
    assert.equal(builder.pending.size, 0)
    assert.equal(builder.worker.terminated, true)
    await assert.rejects(builder.request('build'), { name: 'AbortError' })
  } finally {
    if (previous === undefined) delete globalThis.Worker
    else globalThis.Worker = previous
  }
})

test('worker load and build failures reject pending work explicitly', async () => {
  const previous = globalThis.Worker
  globalThis.Worker = class {
    postMessage(message) { this.id = message.id }
    terminate() {}
  }
  try {
    const builder = new GrapplerPlanBuilder()
    const request = builder.request('build')
    const rejection = assert.rejects(request, /Invalid launch/)
    builder.worker.onmessage({ data: { id: builder.worker.id, error: 'Invalid launch' } })
    await rejection
    const next = builder.request('build')
    const loadFailure = assert.rejects(next, /Cannot load worker/)
    builder.worker.onerror({ message: 'Cannot load worker' })
    await loadFailure
    assert.equal(builder.pending.size, 0)
  } finally {
    if (previous === undefined) delete globalThis.Worker
    else globalThis.Worker = previous
  }
})
