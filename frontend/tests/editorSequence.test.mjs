import assert from 'node:assert/strict'
import test from 'node:test'
import { readEntry, seconds, segments, toFields, toItem } from '../src/features/editor/sequence.ts'

test('les consignes et les saisies d’un ancien brouillon suivent leur étape après déplacement et duplication', () => {
  const effort = { kind: 'run', speed: 8, incline: 2, sec: 60, movement: 'run' }
  const recovery = { kind: 'recover', speed: NaN, incline: 0, sec: 30 }
  const group = readEntry({ repeat: 4, steps: [effort, recovery] }, { Répéter: '04', '0.Pente': '2,0', '1.Vitesse': '4,,' })
  const moved = { ...group, steps: [...group.steps].reverse() }
  const copy = readEntry(toItem(moved), toFields(moved))
  assert.deepEqual(toItem(copy), { repeat: 4, steps: [recovery, effort] })
  assert.deepEqual(toFields(copy), { Répéter: '04', '0.Vitesse': '4,,', '1.Pente': '2,0' })
  assert.notEqual(copy.key, moved.key)
  assert.notEqual(copy.steps[0].key, moved.steps[0].key)
  assert.equal(segments(copy), 8)
  assert.equal(seconds(copy), 360)
})
