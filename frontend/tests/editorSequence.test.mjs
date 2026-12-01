import assert from 'node:assert/strict'
import test from 'node:test'
import { cycleEntry, initialStep, moveEntry, readEntry, seconds, segments, stepEntry, toFields, toItem } from '../src/features/editor/sequence.ts'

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

test('entrer dans un cycle, changer de cycle et en ressortir conserve les saisies et l’ordre', () => {
  const warmup = stepEntry(initialStep('warmup'), { Vitesse: '5,0' })
  const effort = stepEntry(initialStep('run'))
  const first = cycleEntry([effort], 3)
  const other = cycleEntry([stepEntry(initialStep('recover'))], 2)
  const original = [warmup, first, other]
  const inside = moveEntry(original, warmup.key, { parent: first.key, index: 1 }).entries
  assert.deepEqual(inside[0].steps, [effort, warmup])
  assert.equal(inside[0].repeat, 3)
  const transfer = moveEntry(inside, effort.key, { parent: other.key, index: 0 }).entries
  assert.deepEqual(transfer[1].steps, [effort, other.steps[0]])
  const outside = moveEntry(transfer, warmup.key, { parent: null, index: 2 }).entries
  assert.deepEqual(outside, [transfer[1], warmup])
  assert.equal(outside[1], warmup)
  assert.deepEqual(first.steps, [effort])
})

test('les positions avant retrait restent exactes et les déplacements interdits laissent la séance intacte', () => {
  const a = stepEntry(initialStep('run')), b = stepEntry(initialStep('steady')), c = stepEntry(initialStep('cooldown'))
  const loop = cycleEntry([a], 118)
  const original = [b, loop, c]
  assert.deepEqual(moveEntry(original, loop.key, { parent: null, index: 3 }).entries, [b, c, loop])
  assert.equal(moveEntry(original, loop.key, { parent: null, index: 2 }).entries, original)
  assert.equal(moveEntry(original, b.key, { parent: loop.key, index: 0 }).entries, original)
  assert.match(moveEntry(original, b.key, { parent: loop.key, index: 0 }).error, /120/)
  assert.equal(moveEntry(original, loop.key, { parent: loop.key, index: 0 }).entries, original)
  assert.deepEqual(moveEntry(original, a.key, { parent: null, index: 0 }).entries, [a, b, c])
})
