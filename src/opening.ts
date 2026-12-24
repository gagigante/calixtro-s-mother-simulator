import * as T from 'three'
import { buildAvenue } from './city'
import type { buildFacade } from './facade'

const duration = 4.02
const rad = Math.PI / 180
const mix = T.MathUtils.lerp
const ramp = T.MathUtils.smoothstep
const path = [
  // time, x, y, z, yaw, pitch, roll, vertical lens
  [0, -272, 23.2, 48, 10, 7, -0.6, 51],
  [0.48, -270, 23.75, 46.6, 12, 6, 0, 50],
  [0.68, -265, 22.5, 45.4, 33, -2, -4.5, 56],
  [1.04, -245, 14, 41.8, 85, -17, -3, 68],
  [1.42, -213, 4.5, 40.4, 91, -7, 1.4, 70],
  [1.81, -172, 1.92, 40.7, 90, 0, 0, 69],
  [2.14, -134, 1.58, 41.2, 92, 1, -1.7, 68],
  [2.53, -92, 2.43, 42.8, 89, 2.6, 1, 68],
  [2.86, -59, 3.8, 44, 74, 5.4, 5, 65],
  [3.13, -34, 4.3, 44, 43, 12.6, 4.5, 61],
  [3.45, -13.5, 3.25, 43.75, 21, 19.6, 1.1, 51],
  [3.87, -6.25, 2.2, 43, 14.036, 21.88, 0, 47],
]
// Monotone cubic interpolation keeps the camera from overshooting street level
// or reversing at the end of the bank, even with unevenly spaced keyframes.
function sample(t: number) {
  const j = path.findIndex((r) => r[0] > t)
  if (j < 0) return path[path.length - 1]
  if (j === 0) return path[0]
  const a = path[j - 1],
    b = path[j],
    d = b[0] - a[0],
    f = (t - a[0]) / d
  return a.map((val, i) => {
    const tangent = (k: number) => {
      if (k === path.length - 1) return 0
      const p = path[Math.max(0, k - 1)],
        q = path[k],
        r = path[k + 1]
      if (k === 0) return (r[i] - q[i]) / (r[0] - q[0])
      const v1 = (q[i] - p[i]) / (q[0] - p[0]),
        v2 = (r[i] - q[i]) / (r[0] - q[0])
      return v1 * v2 <= 0 ? 0 : (2 * v1 * v2) / (v1 + v2)
    }
    return (
      mix(val, b[i], f * f * (3 - 2 * f)) + d * f * (1 - f) * ((1 - f) * tangent(j - 1) - f * tangent(j))
    )
  })
}

function position(cam: T.PerspectiveCamera, t: number, finalCam: T.PerspectiveCamera) {
  cam.aspect = finalCam.aspect
  const [, x, y, z, yaw, pitch, roll, fov] = sample(t)
  const p = cam.aspect <= 1
  const end = ramp(t, 3.08, 3.87)
  cam.position.set(x, y, z)
  cam.rotation.set(pitch * rad, -yaw * rad, roll * rad, 'YXZ')
  cam.position.lerp(finalCam.position, end)
  cam.quaternion.slerp(finalCam.quaternion, end)
  cam.fov = mix(fov + (p ? 15 : 0), finalCam.fov, end)
  cam.updateProjectionMatrix()
  cam.updateMatrixWorld()
}
// Reproject window depth into a slightly earlier camera pose. A fixed shutter
// time keeps the streaks independent of the device's frame rate.
const motionBlur = `
  varying vec2 uvScreen;
  uniform sampler2D frame;
  uniform sampler2D depth;
  uniform mat4 reproject;
  uniform float strength;
  void main() {
    float z = texture2D(depth, uvScreen).r;
    vec4 old = reproject * vec4(uvScreen * 2. - 1., z * 2. - 1., 1.);
    vec2 velocity = old.xy / max(.03, old.w) * .5 + .5 - uvScreen;
    velocity *= strength * min(1., .087 / max(length(velocity), .001));
    vec3 color = texture2D(frame, uvScreen).rgb * 2.;
    float total = 2.;
    for (int i = 0; i < 13; i++) {
      float offset = (float(i) - 6.) / 12.;
      float weight = 1. - abs(offset) * 1.2;
      color += texture2D(frame, uvScreen + offset * velocity).rgb * weight;
      total += weight;
    }
    gl_FragColor = vec4(color / total, strength);
    #include <colorspace_fragment>
  }`

export class Opening {
  private avenue = buildAvenue()
  private camera = new T.PerspectiveCamera(47, 1, 0.5, 350)
  private previous = this.camera.clone()
  private fog = new T.FogExp2(0x27283e)
  private originalFog: T.FogExp2
  private target = new T.WebGLRenderTarget(1, 1, { depthTexture: new T.DepthTexture(1, 1) })
  private screen = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private uniforms = {
    frame: { value: this.target.texture },
    depth: { value: this.target.depthTexture },
    reproject: { value: new T.Matrix4() },
    strength: { value: 0 },
  }
  private quad = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: this.uniforms,
      vertexShader: `
        varying vec2 uvScreen;
        void main() {
          uvScreen = uv;
          gl_Position = vec4(position.xy, 0., 1.);
        }`,
      fragmentShader: motionBlur,
    }),
  )
  private time = 0
  private warmed = false

  constructor(private facade: ReturnType<typeof buildFacade>) {
    this.originalFog = facade.scene.fog as T.FogExp2
    facade.scene.fog = this.fog
    facade.scene.add(this.avenue.root)
    this.target.texture.colorSpace = T.SRGBColorSpace
  }

  private draw(renderer: T.WebGLRenderer, destination: T.PerspectiveCamera, t: number) {
    const { scene, banner } = this.facade
    const { camera, previous, uniforms, target } = this
    position(camera, t, destination)
    this.avenue.update(t, camera, renderer.domElement.height)
    const arrival = ramp(t, 2.6, 3.86)
    this.fog.density = mix(0.0064, this.originalFog.density, arrival)
    this.fog.color.set(0x27283e).lerp(this.originalFog.color, arrival)
    banner.visible = t > 3.18
    banner.material.opacity = ramp(t, 3.18, 3.51)
    uniforms.strength.value = ramp(t, 0.46, 0.84) * (1 - ramp(t, 3.05, 3.57))
    if (!uniforms.strength.value) {
      renderer.render(scene, camera)
      return
    }
    position(previous, t - 0.017, destination)
    uniforms.reproject.value
      .multiplyMatrices(previous.projectionMatrix, previous.matrixWorldInverse)
      .multiply(camera.matrixWorld)
      .multiply(camera.projectionMatrixInverse)
    target.setSize(renderer.domElement.width, renderer.domElement.height)
    renderer.setRenderTarget(target)
    try {
      renderer.render(scene, camera)
    } finally {
      renderer.setRenderTarget(null)
    }
    if (uniforms.strength.value === 1) {
      renderer.render(this.quad, this.screen)
      return
    }
    // Neon blends differently on the canvas and in the sRGB render target.
    // Crossfade the two renders while the shutter opens or closes.
    renderer.render(scene, camera)
    const autoClear = renderer.autoClear
    renderer.autoClear = false
    try {
      renderer.render(this.quad, this.screen)
    } finally {
      renderer.autoClear = autoClear
    }
  }

  render(renderer: T.WebGLRenderer, destination: T.PerspectiveCamera, dt: number) {
    if (!this.warmed) {
      // Warm the traffic, blur and sign shaders before starting the camera clock.
      this.draw(renderer, destination, 1.5)
      this.draw(renderer, destination, 3.95)
      this.warmed = true
    }
    this.time += dt
    this.draw(renderer, destination, this.time)
    const style = document.body.style
    style.setProperty('--title-opacity', String(ramp(this.time, 3.47, 3.82)))
    style.setProperty('--choices-opacity', String(ramp(this.time, 3.34, 3.61)))
    style.setProperty('--footer-opacity', String(ramp(this.time, 3.75, duration)))
    return this.camera
  }

  get remaining() {
    return Math.max(0, duration - this.time)
  }

  dispose() {
    this.facade.scene.fog = this.originalFog
    this.facade.banner.material.opacity = 1
    this.avenue.dispose()
    this.target.dispose()
    this.quad.geometry.dispose()
    this.quad.material.dispose()
    for (const name of ['--title-opacity', '--choices-opacity', '--footer-opacity'])
      document.body.style.removeProperty(name)
  }
}
