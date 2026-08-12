// ECHODROP — Three.js 3D scene: particle starfield, holographic core, orbit rings.
import * as THREE from 'three'

const container = document.getElementById('scene')
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
const finePointer = window.matchMedia('(pointer: fine)').matches

let renderer
let scene
let camera
let clock
let coreGroup
let orbMesh
let orbInner
let halo
let ringA
let ringB
let starField
let floorGrid
let rafId = null
let running = false

const expanding = []
let mouseX = 0
let mouseY = 0
let burst = 0

const CORE_POSITION = { x: 0, y: 0.4, z: -6 }

export function startScene() {
  init()
  running = true
  loop()
}

function init() {
  scene = new THREE.Scene()
  scene.fog = new THREE.Fog(0x04060d, 22, 52)

  camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 100)
  camera.position.set(0, 0, 13)

  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.setSize(innerWidth, innerHeight)
  container.appendChild(renderer.domElement)

  clock = new THREE.Clock()

  starField = createStarField()
  scene.add(starField)

  coreGroup = new THREE.Group()
  coreGroup.position.set(CORE_POSITION.x, CORE_POSITION.y, CORE_POSITION.z)

  orbMesh = new THREE.Mesh(
    new THREE.IcosahedronGeometry(2.1, 1),
    new THREE.MeshBasicMaterial({
      color: 0x35e7ff,
      wireframe: true,
      transparent: true,
      opacity: 0.5,
    }),
  )
  orbInner = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1.7, 0),
    new THREE.MeshBasicMaterial({
      color: 0x8f7bff,
      wireframe: true,
      transparent: true,
      opacity: 0.3,
    }),
  )
  halo = new THREE.Points(createHaloGeometry(), new THREE.PointsMaterial({
    color: 0x8f7bff,
    size: 0.035,
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
  }))

  ringA = new THREE.Mesh(
    new THREE.TorusGeometry(3.6, 0.014, 8, 128),
    ringMaterial(0x35e7ff, 0.6),
  )
  ringA.rotation.x = Math.PI / 2.15
  ringA.rotation.y = 0.4

  ringB = new THREE.Mesh(
    new THREE.TorusGeometry(4.5, 0.011, 8, 128),
    ringMaterial(0xff5ce1, 0.42),
  )
  ringB.rotation.x = Math.PI / 1.72
  ringB.rotation.z = 0.7

  coreGroup.add(orbMesh, orbInner, halo, ringA, ringB)
  scene.add(coreGroup)

  floorGrid = new THREE.GridHelper(72, 60, 0x2b4bff, 0x14264d)
  floorGrid.position.y = -7.2
  floorGrid.material.transparent = true
  floorGrid.material.opacity = 0.3
  scene.add(floorGrid)

  window.addEventListener('resize', onResize)
  if (finePointer && !reduced) {
    window.addEventListener('pointermove', onPointerMove)
  }
  document.addEventListener('visibilitychange', onVisibility)
}

function ringMaterial(color, opacity) {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  })
}

function createStarField() {
  const count = 2400
  const positions = new Float32Array(count * 3)
  for (let i = 0; i < count; i += 1) {
    positions[i * 3] = (Math.random() - 0.5) * 100
    positions[i * 3 + 1] = (Math.random() - 0.5) * 64
    positions[i * 3 + 2] = (Math.random() - 0.5) * 64
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  const material = new THREE.PointsMaterial({
    color: 0x9db4ff,
    size: 0.028,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
  })
  const points = new THREE.Points(geometry, material)
  points.position.z = -8
  return points
}

function createHaloGeometry() {
  const count = 900
  const positions = new Float32Array(count * 3)
  const radius = 3.3
  for (let i = 0; i < count; i += 1) {
    const u = Math.random() * 2 - 1
    const theta = Math.random() * Math.PI * 2
    const r = Math.sqrt(1 - u * u) * radius
    positions[i * 3] = r * Math.cos(theta)
    positions[i * 3 + 1] = r * u
    positions[i * 3 + 2] = r * Math.sin(theta)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  return geometry
}

function onResize() {
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth, innerHeight)
  if (!running) renderer.render(scene, camera)
}

function onPointerMove(event) {
  mouseX = (event.clientX / innerWidth - 0.5) * 2
  mouseY = (event.clientY / innerHeight - 0.5) * 2
}

function onVisibility() {
  if (document.hidden) {
    cancelAnimationFrame(rafId)
    rafId = null
  } else if (running && rafId === null) {
    clock.getDelta()
    loop()
  }
}

function loop() {
  if (reduced) return
  rafId = requestAnimationFrame(loop)
  const t = clock.getElapsedTime()

  orbMesh.rotation.y += 0.0022
  orbMesh.rotation.z += 0.0008
  orbInner.rotation.y -= 0.0031
  orbInner.rotation.x += 0.0014
  halo.rotation.y += 0.0012
  halo.rotation.x += 0.0004
  ringA.rotation.z += 0.0025
  ringB.rotation.y += 0.0016
  starField.rotation.y += 0.00015

  burst = Math.max(0, burst - 0.02)
  const pulse = 1 + Math.sin(t * 0.6) * 0.03 + burst * 0.24
  orbMesh.scale.setScalar(pulse)
  orbInner.scale.setScalar(1 + Math.sin(t * 0.6 + 1) * 0.05 + burst * 0.2)

  camera.position.x += (mouseX * 1.5 - camera.position.x) * 0.035
  camera.position.y += (mouseY * 1.0 - camera.position.y) * 0.035
  camera.lookAt(CORE_POSITION.x, CORE_POSITION.y, CORE_POSITION.z)

  for (let i = expanding.length - 1; i >= 0; i -= 1) {
    const pulse = expanding[i]
    pulse.life += 0.02
    pulse.mesh.scale.setScalar(1 + pulse.life * 9)
    pulse.mesh.material.opacity = Math.max(0, 0.85 - pulse.life * 1.7)
    if (pulse.life > 0.6) {
      scene.remove(pulse.mesh)
      expanding.splice(i, 1)
    }
  }

  renderer.render(scene, camera)
}

export function sceneBurst() {
  burst = 1
  if (reduced || !renderer) return
  const color = Math.random() > 0.5 ? 0x35e7ff : 0xff5ce1
  const mesh = new THREE.Mesh(
    new THREE.RingGeometry(0.28, 0.34, 64),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  )
  mesh.position.set(CORE_POSITION.x, CORE_POSITION.y, CORE_POSITION.z)
  expanding.push({ mesh, life: 0 })
  scene.add(mesh)
}

if (reduced) {
  init()
  renderer.render(scene, camera)
}
