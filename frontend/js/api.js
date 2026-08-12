// ECHODROP — typed fetch wrapper around the backend API.

const JSON_HEADERS = { 'Content-Type': 'application/json' }

async function parse(response) {
  if (!response.ok) {
    let detail = `Request failed (${response.status})`
    try {
      const body = await response.json()
      if (typeof body.detail === 'string') detail = body.detail
      else if (Array.isArray(body.detail)) detail = body.detail.map((d) => d.msg).join(' · ')
    } catch {
      // keep the fallback message when the body is not JSON
    }
    throw new Error(detail)
  }
  return response.json()
}

export const api = {
  async search(query) {
    return parse(await fetch(`/api/search?q=${encodeURIComponent(query)}`))
  },

  async createDownload(payload) {
    return parse(
      await fetch('/api/downloads', {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify(payload),
      }),
    )
  },

  async getJob(jobId) {
    return parse(await fetch(`/api/downloads/jobs/${encodeURIComponent(jobId)}`))
  },

  async cancelJob(jobId) {
    return parse(
      await fetch(`/api/downloads/jobs/${encodeURIComponent(jobId)}/cancel`, {
        method: 'POST',
      }),
    )
  },

  downloadUrl(jobId) {
    return `/api/downloads/jobs/${encodeURIComponent(jobId)}/download`
  },
}
