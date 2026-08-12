// ECHODROP — application logic: search, results, download jobs, progress polling.
import { api } from './api.js'
import { initCursor, initMagnetic, playIntro, staggerIn, toast, prefersReduced } from './animations.js'
import { startScene, sceneBurst } from './scene.js'

const POLL_INTERVAL_MS = 700
const PLACEHOLDERS = [
  'Type a song, artist, or video name…',
  'Try “Daft Punk”',
  'Try “lofi beats”',
  'Try “Aurora”',
  'Paste a video link',
]
const FALLBACK_THUMB =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0a1226"/><stop offset="1" stop-color="#1a1436"/></linearGradient></defs><rect width="640" height="360" fill="url(#g)"/><path d="M320 120l110 120-110 120-110-120z" fill="none" stroke="#35e7ff" stroke-opacity=".5" stroke-width="2"/><circle cx="320" cy="240" r="18" fill="#ff5ce1" fill-opacity=".8"/></svg>`,
  )

const TERMINAL = new Set(['complete', 'error', 'cancelled'])
const BUSY = new Set(['queued', 'resolving', 'downloading', 'processing'])

const state = {
  jobs: new Map(), // jobId -> { timer, autosaved, mediaType }
}

const els = {}

document.addEventListener('DOMContentLoaded', init)

function init() {
  cacheEls()
  startScene()
  initCursor()
  initMagnetic()
  bindEvents()
  playIntro()
  checkHealth()
  startPlaceholderCycle()
}

function cacheEls() {
  els.form = document.getElementById('search-form')
  els.input = document.getElementById('query')
  els.submit = document.getElementById('search-submit')
  els.submitLabel = els.submit.querySelector('.btn-label')
  els.grid = document.getElementById('results-grid')
  els.count = document.getElementById('result-count')
  els.empty = document.getElementById('empty-state')
  els.drawer = document.getElementById('drawer')
  els.drawerClose = document.getElementById('drawer-close')
  els.thumb = document.getElementById('job-thumb')
  els.jobTitle = document.getElementById('job-title')
  els.jobMeta = document.getElementById('job-meta')
  els.jobKind = document.getElementById('job-kind')
  els.fill = document.getElementById('progress-fill')
  els.pct = document.getElementById('job-pct')
  els.speed = document.getElementById('job-speed')
  els.eta = document.getElementById('job-eta')
  els.error = document.getElementById('job-error')
  els.cancel = document.getElementById('job-cancel')
  els.save = document.getElementById('job-save')
  els.sysDot = document.getElementById('sys-dot')
  els.sysLabel = document.getElementById('sys-label')
}

function bindEvents() {
  els.form.addEventListener('submit', onSubmit)
  els.drawerClose.addEventListener('click', closeDrawer)
  els.cancel.addEventListener('click', onCancel)
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeDrawer()
  })
}

async function checkHealth() {
  try {
    const response = await fetch('/api/health')
    const health = await response.json()
    els.sysDot.classList.add('is-online')
    els.sysLabel.textContent = health.ffmpeg ? 'ONLINE' : 'ONLINE · NO CODEC'
  } catch {
    els.sysLabel.textContent = 'OFFLINE'
  }
}

// ------------------------------------------------------- placeholder cycle

function startPlaceholderCycle() {
  if (prefersReduced || !window.anime) return
  let index = 0
  let timer = null

  const stop = () => {
    clearTimeout(timer)
    els.input.placeholder = PLACEHOLDERS[0]
  }

  const typePhrase = () => {
    const phrase = PLACEHOLDERS[index % PLACEHOLDERS.length]
    let i = 0
    const tick = () => {
      els.input.placeholder = `${phrase.slice(0, i)}▍`
      i += 1
      if (i <= phrase.length) {
        timer = setTimeout(tick, 42)
      } else {
        els.input.placeholder = phrase
        timer = setTimeout(() => {
          index += 1
          typePhrase()
        }, 2000)
      }
    }
    tick()
  }

  els.input.addEventListener('focus', stop)
  els.input.addEventListener('input', () => {
    if (els.input.value) stop()
  })
  typePhrase()
}

// ---------------------------------------------------------------- card tilt

function attachTilt(card) {
  if (prefersReduced || !window.matchMedia('(pointer: fine)').matches) return
  let raf = null

  const onMove = (event) => {
    if (raf) return
    raf = requestAnimationFrame(() => {
      raf = null
      const rect = card.getBoundingClientRect()
      const px = (event.clientX - rect.left) / rect.width - 0.5
      const py = (event.clientY - rect.top) / rect.height - 0.5
      card.style.transition = 'transform 0.12s ease-out, border-color 0.3s, box-shadow 0.3s'
      card.style.transform =
        `perspective(900px) rotateX(${(-py * 8).toFixed(2)}deg) rotateY(${(px * 10).toFixed(2)}deg) translateY(-4px)`
      card.style.setProperty('--tilt-x', `${(px * 30).toFixed(2)}px`)
      card.style.setProperty('--tilt-y', `${(py * 30).toFixed(2)}px`)
    })
  }

  const onLeave = () => {
    if (raf) cancelAnimationFrame(raf)
    raf = null
    card.style.transition = ''
    card.style.transform = ''
    card.style.setProperty('--tilt-x', '0px')
    card.style.setProperty('--tilt-y', '0px')
  }

  card.addEventListener('pointermove', onMove)
  card.addEventListener('pointerleave', onLeave)
}

// --------------------------------------------------------------- search

async function onSubmit(event) {
  event.preventDefault()
  const query = els.input.value.trim()
  if (!query) {
    shakeSearch()
    return
  }
  setSearching(true)
  sceneBurst()
  try {
    const data = await api.search(query)
    renderResults(data.results)
  } catch (error) {
    toast(error.message, 'error')
    renderResults([])
  } finally {
    setSearching(false)
  }
}

function setSearching(on) {
  els.submit.disabled = on
  els.submitLabel.textContent = on ? 'Scanning…' : 'Transmit'
}

function shakeSearch() {
  if (prefersReduced || !window.anime) return
  window.anime({
    targets: '.search-box',
    translateX: [0, -9, 9, -6, 6, 0],
    duration: 480,
    easing: 'easeInOutQuad',
  })
}

function renderResults(results) {
  els.grid.innerHTML = ''
  const cards = results.map(createCard)
  cards.forEach((card) => els.grid.appendChild(card))
  els.empty.hidden = results.length > 0
  els.count.textContent = results.length
    ? `${results.length} signal${results.length === 1 ? '' : 's'} found`
    : ''
  if (cards.length > 0) {
    if (!prefersReduced) cards.forEach((card) => { card.style.opacity = 0 })
    staggerIn(cards)
  }
}

function createCard(result) {
  const card = document.createElement('article')
  card.className = 'media-card'
  card.dataset.url = result.url

  const thumb = document.createElement('div')
  thumb.className = 'media-card__thumb'
  const img = document.createElement('img')
  img.loading = 'lazy'
  img.alt = result.title
  img.src = result.thumbnail || FALLBACK_THUMB
  img.onerror = () => { img.src = FALLBACK_THUMB }
  thumb.appendChild(img)

  if (result.duration) {
    thumb.appendChild(badge(formatDuration(result.duration)))
  }
  if (result.live) {
    thumb.appendChild(badge('LIVE', true))
  }

  const body = document.createElement('div')
  body.className = 'media-card__body'

  const title = document.createElement('h3')
  title.className = 'media-card__title'
  title.textContent = result.title

  const metaParts = []
  if (result.uploader) metaParts.push(result.uploader)
  if (result.view_count != null) metaParts.push(`${formatViews(result.view_count)} views`)
  const meta = document.createElement('p')
  meta.className = 'media-card__meta'
  meta.textContent = metaParts.join('  ·  ')

  const actions = document.createElement('div')
  actions.className = 'media-card__actions'
  const videoBtn = actionButton('VIDEO', 'btn--video', '#i-film', () => startDownload(result, 'video'))
  const audioBtn = actionButton('MP3', 'btn--audio', '#i-note', () => startDownload(result, 'audio'))
  actions.append(videoBtn, audioBtn)

  body.append(title, meta, actions)
  card.append(thumb, body)
  attachTilt(card)
  return card
}

function badge(text, live = false) {
  const span = document.createElement('span')
  span.className = `mono media-badge${live ? ' media-badge--live' : ''}`
  span.textContent = text
  return span
}

function actionButton(label, modifier, iconId, onClick) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = `btn btn--sm ${modifier}`
  button.innerHTML = `<svg aria-hidden="true"><use href="${iconId}"/></svg>${label}`
  button.addEventListener('click', onClick)
  return button
}

// ------------------------------------------------------------- downloads

async function startDownload(result, mediaType) {
  const label = mediaType === 'audio' ? 'MP3' : 'video'
  toast(`Linking ${label} for “${truncate(result.title, 46)}”…`, 'info', 2600)
  sceneBurst()
  try {
    const created = await api.createDownload({
      url: result.url,
      media_type: mediaType,
      quality: 'best',
    })
    openDrawer(created.job_id, result, mediaType)
  } catch (error) {
    toast(error.message, 'error')
  }
}

function openDrawer(jobId, result, mediaType) {
  stopAllPolling()
  els.thumb.src = result.thumbnail || FALLBACK_THUMB
  els.jobTitle.textContent = result.title
  els.jobKind.textContent = mediaType === 'audio' ? 'MP3' : 'VIDEO'
  els.jobMeta.textContent = `${result.uploader || 'Unknown'}  ·  ${result.duration ? formatDuration(result.duration) : '—'}`
  resetDrawerUI()

  els.drawer.setAttribute('aria-hidden', 'false')
  els.drawer.inert = false
  if (prefersReduced) {
    els.drawer.style.transform = 'translateX(0)'
  } else if (window.anime) {
    window.anime({
      targets: els.drawer,
      translateX: ['105%', '0%'],
      duration: 640,
      easing: 'easeOutExpo',
    })
  } else {
    els.drawer.style.transform = 'translateX(0)'
  }

  const entry = { timer: null, autosaved: false, mediaType }
  state.jobs.set(jobId, entry)
  entry.timer = setInterval(() => pollJob(jobId), POLL_INTERVAL_MS)
  pollJob(jobId)
}

function resetDrawerUI() {
  els.fill.style.width = '0%'
  els.pct.textContent = '0%'
  els.speed.textContent = ''
  els.eta.textContent = ''
  els.error.hidden = true
  els.error.textContent = ''
  els.save.hidden = true
  els.save.classList.remove('is-ready')
  els.cancel.hidden = false
  els.cancel.disabled = true
}

async function pollJob(jobId) {
  let job
  try {
    job = await api.getJob(jobId)
  } catch {
    stopPolling(jobId)
    return
  }
  const entry = state.jobs.get(jobId)
  renderJob(job, entry)
  if (TERMINAL.has(job.status)) stopPolling(jobId)
}

function renderJob(job, entry) {
  const busy = BUSY.has(job.status)

  if (job.title) els.jobTitle.textContent = job.title
  els.pct.textContent = `${Math.floor(job.progress)}%`
  els.fill.style.width = `${job.progress}%`
  els.speed.textContent = busy ? (job.speed ? formatSpeed(job.speed) : '—') : ''
  els.eta.textContent = busy ? (job.eta != null ? `ETA ${formatEta(job.eta)}` : '') : ''

  switch (job.status) {
    case 'queued':
      els.pct.textContent = ''
      els.jobMeta.textContent = 'Queued — waiting for a free lane'
      els.cancel.disabled = true
      break
    case 'resolving':
      els.jobMeta.textContent = 'Scanning source…'
      els.cancel.disabled = false
      break
    case 'downloading':
      els.jobMeta.textContent = `Receiving ${formatBytes(job.total_bytes || job.downloaded_bytes)}`
      els.cancel.disabled = true
      break
    case 'processing':
      els.jobMeta.textContent = 'Processing into final file…'
      els.cancel.disabled = true
      break
    case 'complete':
      els.jobMeta.textContent = 'Link captured — file ready'
      els.fill.style.width = '100%'
      els.pct.textContent = '100%'
      els.speed.textContent = formatBytes(job.file_size || 0)
      els.eta.textContent = 'READY'
      els.save.href = api.downloadUrl(job.job_id)
      els.save.download = job.file_name || ''
      els.save.hidden = false
      els.save.classList.add('is-ready')
      els.cancel.hidden = true
      if (entry && !entry.autosaved && !prefersReduced) {
        entry.autosaved = true
        setTimeout(() => els.save.click(), 600)
        toast('File ready — saving to your device…', 'success', 3200)
      }
      break
    case 'error':
      els.jobMeta.textContent = 'Transmission failed'
      els.pct.textContent = ''
      els.error.hidden = false
      els.error.textContent = job.error || 'Unknown error'
      els.cancel.hidden = true
      toast(job.error || 'Download failed', 'error')
      break
    case 'cancelled':
      els.jobMeta.textContent = 'Cancelled'
      els.cancel.hidden = true
      toast('Download cancelled', 'info')
      break
    default:
      break
  }
}

async function onCancel() {
  const activeJobId = Array.from(state.jobs.keys())[0]
  if (!activeJobId) {
    closeDrawer()
    return
  }
  els.jobMeta.textContent = 'Cancelling…'
  try {
    await api.cancelJob(activeJobId)
  } catch {
    closeDrawer()
  }
}

function stopPolling(jobId) {
  const entry = state.jobs.get(jobId)
  if (entry) {
    clearInterval(entry.timer)
    state.jobs.delete(jobId)
  }
}

function stopAllPolling() {
  Array.from(state.jobs.keys()).forEach(stopPolling)
}

function closeDrawer() {
  stopAllPolling()
  els.drawer.setAttribute('aria-hidden', 'true')
  els.drawer.inert = true
  els.save.classList.remove('is-ready')
  if (prefersReduced) {
    els.drawer.style.transform = 'translateX(105%)'
    return
  }
  if (window.anime) {
    window.anime({
      targets: els.drawer,
      translateX: '105%',
      duration: 480,
      easing: 'easeInExpo',
    })
  } else {
    els.drawer.style.transform = 'translateX(105%)'
  }
}

// ---------------------------------------------------------------- helpers

function formatBytes(bytes) {
  if (!bytes) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value.toFixed(value >= 10 || unit === 0 ? 0 : 1)} ${units[unit]}`
}

function formatSpeed(bytesPerSecond) {
  return `${formatBytes(bytesPerSecond)}/s`
}

function formatEta(seconds) {
  if (seconds == null || !Number.isFinite(seconds)) return ''
  const total = Math.max(0, Math.round(seconds))
  const m = Math.floor(total / 60)
  const s = total % 60
  return m > 0 ? `${m}m ${s}s` : `${s}s`
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.round(seconds))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const mm = String(m).padStart(2, '0')
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

function formatViews(views) {
  if (views >= 1_000_000) return `${(views / 1_000_000).toFixed(1)}M`
  if (views >= 1_000) return `${(views / 1_000).toFixed(1)}K`
  return String(views)
}

function truncate(text, max) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}
