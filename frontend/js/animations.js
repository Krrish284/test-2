// ECHODROP — motion layer: custom cursor, magnetic buttons, intro choreography, staggers, toasts.

export const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
const finePointer = window.matchMedia('(pointer: fine)').matches

// --------------------------------------------------------------- cursor

export function initCursor() {
  if (prefersReduced || !finePointer) return

  const dot = document.createElement('div')
  dot.className = 'cursor-dot'
  const ring = document.createElement('div')
  ring.className = 'cursor-ring'
  document.body.appendChild(dot)
  document.body.appendChild(ring)

  let x = innerWidth / 2
  let y = innerHeight / 2
  let rx = x
  let ry = y

  window.addEventListener('pointermove', (event) => {
    x = event.clientX
    y = event.clientY
    dot.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`
    const interactive = event.target.closest('a, button, input, [data-cursor]')
    document.body.classList.toggle('cursor-hot', Boolean(interactive))
  })

  const follow = () => {
    rx += (x - rx) * 0.16
    ry += (y - ry) * 0.16
    ring.style.transform = `translate(${rx}px, ${ry}px) translate(-50%, -50%)`
    requestAnimationFrame(follow)
  }
  requestAnimationFrame(follow)
}

// -------------------------------------------------------------- magnetic

export function initMagnetic() {
  if (prefersReduced || !finePointer) return

  document.querySelectorAll('.magnetic').forEach((el) => {
    el.addEventListener('pointermove', (event) => {
      const rect = el.getBoundingClientRect()
      const dx = event.clientX - (rect.left + rect.width / 2)
      const dy = event.clientY - (rect.top + rect.height / 2)
      el.style.transform = `translate(${dx * 0.18}px, ${dy * 0.26}px) scale(1.04)`
    })
    el.addEventListener('pointerleave', () => {
      if (window.anime) {
        window.anime({
          targets: el,
          translateX: 0,
          translateY: 0,
          scale: 1,
          duration: 650,
          easing: 'spring(1, 90, 12, 0)',
        })
      } else {
        el.style.transform = ''
      }
    })
  })
}

// ----------------------------------------------------------------- toast

let toastTimer = null

export function toast(message, type = 'info', duration = 4400) {
  const el = document.getElementById('toast')
  if (!el) return
  el.className = `toast toast--${type}`
  el.textContent = message
  el.hidden = false
  if (window.anime && !prefersReduced) {
    window.anime({ targets: el, translateY: [26, 0], opacity: [0, 1], duration: 420, easing: 'easeOutExpo' })
  }
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    if (window.anime && !prefersReduced) {
      window.anime({
        targets: el,
        translateY: 16,
        opacity: 0,
        duration: 300,
        easing: 'easeInExpo',
        complete: () => { el.hidden = true },
      })
    } else {
      el.hidden = true
    }
  }, duration)
}

// ----------------------------------------------------------------- intro

export function playIntro() {
  if (!window.anime || prefersReduced) {
    const preloader = document.getElementById('preloader')
    if (preloader) preloader.style.display = 'none'
    return
  }

  const timeline = window.anime.timeline({
    easing: 'easeOutExpo',
    autoplay: false,
  })

  timeline
    .add({
      targets: '.preloader__brand span',
      opacity: [0, 1],
      translateY: [26, 0],
      duration: 520,
      delay: window.anime.stagger(44),
    })
    .add(
      {
        targets: '#preloader-fill',
        width: '100%',
        duration: 560,
        easing: 'easeInOutQuart',
      },
      '-=400',
    )
    .add(
      {
        targets: '#preloader',
        opacity: 0,
        duration: 520,
        easing: 'easeInOutQuad',
      },
      '-=60',
    )
    .add({ targets: '#preloader', display: 'none', duration: 0 }, '-=120')
    .add(
      {
        targets: '.site-header',
        opacity: [0, 1],
        translateY: [-18, 0],
        duration: 620,
      },
      '-=380',
    )
    .add(
      {
        targets: '.title-line .ink',
        translateY: ['115%', '0%'],
        opacity: [0, 1],
        duration: 940,
        delay: window.anime.stagger(120),
      },
      '-=280',
    )
    .add(
      {
        targets: '.hero-sub',
        opacity: [0, 1],
        translateY: [22, 0],
        filter: ['blur(8px)', 'blur(0px)'],
        duration: 820,
      },
      '-=680',
    )
    .add(
      {
        targets: '.search-panel',
        opacity: [0, 1],
        translateY: [36, 0],
        rotateX: [-14, 0],
        duration: 920,
      },
      '-=560',
    )
    .add({ targets: '.search-hint', opacity: [0, 1], duration: 600 }, '-=430')

  timeline.play()
}

// ------------------------------------------------------------------ stagger

export function staggerIn(items) {
  if (!window.anime || prefersReduced || items.length === 0) return
  window.anime({
    targets: items,
    opacity: [0, 1],
    translateY: [30, 0],
    scale: [0.97, 1],
    duration: 700,
    delay: window.anime.stagger(70),
    easing: 'easeOutExpo',
  })
}
