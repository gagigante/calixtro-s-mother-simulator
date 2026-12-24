import * as T from 'three'

// The title, garage and race share one WebGL context and the same resolution budget.
export class Display {
  private renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
  private size = new T.Vector2()

  constructor() {
    document.getElementById('world')!.appendChild(this.renderer.domElement)
  }

  prepare(quality: number) {
    const w = innerWidth,
      h = innerHeight
    const ratio = Math.min(
      devicePixelRatio,
      [1, 1.5, 2][quality],
      Math.sqrt([1.1e6, 2.2e6, 4.1e6][quality] / (w * h)),
    )
    const renderer = this.renderer
    if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio)
    renderer.getSize(this.size)
    if (this.size.x !== w || this.size.y !== h) renderer.setSize(w, h)
    return renderer
  }

  draw(scene: T.Scene, camera: T.Camera, quality: number) {
    this.prepare(quality).render(scene, camera)
  }
}
