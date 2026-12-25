import { NodeIO } from '@gltf-transform/core'
import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import test from 'node:test'

test('car vertex buffers do not require duplicate uploads for different component types', async () => {
  const io = new NodeIO()
  for (const file of await readdir('public/models')) {
    if (!file.endsWith('.glb')) continue
    const { json } = await io.readAsJSON('public/models/' + file)
    for (const mesh of json.meshes) {
      for (const { attributes } of mesh.primitives) {
        // GLTFLoader creates a separate interleaved buffer for each component type.
        const types = new Map()
        for (const index of Object.values(attributes)) {
          const { bufferView, componentType } = json.accessors[index]
          if (bufferView === undefined || !json.bufferViews[bufferView].byteStride) continue
          if (types.has(bufferView)) assert.equal(types.get(bufferView), componentType, file)
          types.set(bufferView, componentType)
        }
      }
    }
  }
})
