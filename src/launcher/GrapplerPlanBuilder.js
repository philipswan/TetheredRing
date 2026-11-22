// A worker owns one launch and its plan. Termination cancels expensive synchronous
// planning immediately; requests from a superseded launch cannot update the view.
export class GrapplerPlanBuilder {
  constructor() {
    this.worker = new Worker(new URL('./grapplerPlan.worker.js', import.meta.url), { type: 'module' })
    this.pending = new Map()
    this.closed = null
    this.nextId = 1
    this.worker.onmessage = ({ data }) => {
      const request = this.pending.get(data.id)
      if (!request) return
      if (data.progress) { request.onProgress?.(data.progress); return }
      this.pending.delete(data.id)
      if (data.error) request.reject(new Error(data.error))
      else request.resolve(data.result)
    }
    this.worker.onerror = event => this.dispose(new Error(event.message || 'Grappler plan worker failed'))
  }
  request(type, options = {}, onProgress) {
    if (this.closed) return Promise.reject(this.closed)
    return new Promise((resolve, reject) => {
      const id = this.nextId++
      this.pending.set(id, { resolve, reject, onProgress })
      try { this.worker.postMessage({ id, type, ...options }) }
      catch (error) { this.pending.delete(id); reject(error) }
    })
  }
  dispose(error = new DOMException('Plan build cancelled', 'AbortError')) {
    this.closed = error
    this.worker.terminate()
    for (const request of this.pending.values()) request.reject(error)
    this.pending.clear()
  }
}
