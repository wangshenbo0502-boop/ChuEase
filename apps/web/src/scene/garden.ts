import * as T from 'three'
import { random } from './ink'

type Point = [number, number, number]
const tau = Math.PI * 2
const v = (p: Point) => new T.Vector3(...p)

// Bake the small solid shapes into one vertex-coloured mesh per moving group.
class Shapes {
  positions: number[] = []
  colors: number[] = []
  add(shape: T.BufferGeometry, color: string) {
    const pos = shape.getAttribute('position')
    const index = shape.index
    const c = new T.Color(color)
    for (let i = 0; i < (index?.count ?? pos.count); i++) {
      const n = index ? index.getX(i) : i
      this.positions.push(pos.getX(n), pos.getY(n), pos.getZ(n))
      this.colors.push(c.r, c.g, c.b)
    }
    shape.dispose()
  }
  bar(a: Point, b: Point, r: number, color: string, tip = r, sides = 7) {
    const dir = v(b).sub(v(a))
    const shape = new T.CylinderGeometry(tip, r, dir.length(), sides)
    shape.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), dir.normalize()))
    shape.translate(...v(a).lerp(v(b), 0.5).toArray())
    this.add(shape, color)
  }
  rock(x: number, y: number, z: number, w: number, h: number, d: number, color: string, tilt = 0) {
    this.add(new T.DodecahedronGeometry(1).scale(w, h, d).rotateZ(tilt).translate(x, y, z), color)
  }
  mesh() {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3))
    g.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3))
    g.computeVertexNormals()
    return new T.Mesh(g, new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }))
  }
}

function pavilion(s: Shapes, x: number, z: number) {
  const wood = '#864935',
    jade = '#2c514e',
    gold = '#d59e57'
  const point = (i: number, r: number, y: number): Point => [
    x + r * Math.cos((i * tau) / 6),
    y,
    z + r * Math.sin((i * tau) / 6),
  ]
  s.bar([x, -0.65, z], [x, 0.2, z], 2.4, '#617665', 2.4, 6)
  s.bar([x, 0.2, z], [x, 0.34, z], 2.45, '#d8cca9', 2.45, 6)
  for (let i = 0; i < 6; i++) {
    s.bar(point(i, 1.64, 0.34), point(i, 1.64, 2.32), 0.085, wood)
    s.bar(point(i, 1.64, 0.34), point(i, 1.64, 0.56), 0.13, jade)
    s.bar(point(i, 1.64, 2.05), point(i + 1, 1.64, 2.05), 0.083, wood)
    s.bar(point(i, 1.64, 2.23), point(i + 1, 1.64, 2.23), 0.12, gold)
    s.bar(point(i, 1.87, 0.82), point(i + 1, 1.87, 0.82), 0.048, wood)
    for (let j = 0; j < 6; j++) {
      const t = j / 6
      const foot = v(point(i, 1.87, 0.34)).lerp(v(point(i + 1, 1.87, 0.34)), t)
      s.bar(foot.toArray(), foot.add(new T.Vector3(0, 0.48, 0)).toArray(), 0.028, wood)
    }
    // Curving tiled eaves and a raised ridge at each corner.
    const roof = (f: number, t: number): Point => {
      const height = 2.37 + 1.5 * (1 - t) ** 2 + 0.39 * t ** 3 * Math.abs(2 * f - 1) ** 4
      return v(point(i, t * 2.5, height))
        .lerp(v(point(i + 1, t * 2.5, height)), f)
        .toArray()
    }
    for (let j = 0; j < 14; j++) {
      const f = j / 14,
        next = (j + 1) / 14
      const pts: number[] = []
      for (let n = 0; n < 7; n++) {
        const a = n / 7,
          b = (n + 1) / 7
        pts.push(
          ...roof(f, a),
          ...roof(f, b),
          ...roof(next, b),
          ...roof(next, b),
          ...roof(next, a),
          ...roof(f, a),
        )
        if (!j) s.bar(roof(0, a), roof(0, b), 0.048, jade)
      }
      const tile = new T.BufferGeometry()
      tile.setAttribute('position', new T.Float32BufferAttribute(pts, 3))
      s.add(tile, j % 2 ? jade : '#385d55')
      s.bar(roof(f, 1), roof(next, 1), 0.045, jade)
    }
    const [lx, ly, lz] = point(i, 1.99, 2.13)
    s.bar([lx, ly, lz], [lx, ly - 0.72, lz], 0.014, wood)
    s.rock(lx, ly - 0.4, lz, 0.15, 0.23, 0.15, '#e77438')
    s.bar([lx, ly - 0.21, lz], [lx, ly - 0.26, lz], 0.11, gold)
  }
  s.bar([x, 3.77, z], [x, 4.35, z], 0.13, jade, 0.02)
  s.rock(x, 4, z, 0.14, 0.14, 0.14, gold)
}

function pine(s: Shapes, rand: () => number, x: number, y: number, z: number, size: number) {
  const point = (a: number, b: number, c: number): Point => [x + a * size, y + b * size, z + c * size]
  const bark = '#483e30'
  const trunk: Point[] = [
    point(0, 0, 0),
    point(-0.09, 0.35, 0),
    point(0.08, 0.59, 0),
    point(0.02, 0.86, 0),
  ]
  for (let i = 0; i < 3; i++)
    s.bar(trunk[i], trunk[i + 1], size * (0.043 - 0.011 * i), bark, size * (0.033 - 0.011 * i))
  for (let i = 0; i < 11; i++) {
    const side = i % 2 ? 1 : -1
    const h = 0.49 + 0.047 * i
    const a = (1.07 - h) * (0.48 + rand() * 0.52) * side
    const d = (rand() - 0.5) * 0.36
    const b = point(a * 0.86, h - 0.1, d)
    s.bar(trunk[1 + Math.floor(i / 4)], b, size * 0.015, bark, size * 0.008)
    s.bar(b, point(a, h, d), size * 0.01, bark, size * 0.007)
    for (let j = 0; j < 9; j++) {
      const [px, py, pz] = point(a + rand() * 0.28 - 0.14, h + rand() * 0.065, d + rand() * 0.2 - 0.1)
      const colors = ['#193f35', '#295747', '#376650', '#578057', '#7f9358']
      s.rock(
        px,
        py,
        pz,
        (rand() * 0.08 + 0.052) * size,
        0.038 * size,
        0.085 * size,
        colors[Math.floor(rand() * colors.length)],
        (rand() - 0.5) * 0.42,
      )
    }
  }
}

function lotus(s: Shapes, x: number, z: number, h: number) {
  const y = h - 0.5
  s.bar([x, -0.55, z], [x, y, z], 0.013, '#537547')
  for (let i = 0; i < 8; i++) {
    const angle = (i * tau) / 8
    for (const inner of [true, false]) {
      const r = inner ? 0.048 : 0.097
      const petal = new T.SphereGeometry(1, 7, 5)
        .scale(0.051, 0.115, 0.034)
        .rotateX(inner ? 0.35 : 0.86)
        .translate(0, inner ? 0.075 : 0.043, r)
        .rotateY(angle + (inner ? 0.38 : 0))
        .translate(x, y, z)
      s.add(petal, inner ? '#ffe3cf' : i % 2 ? '#e89786' : '#f6b69e')
    }
    const t = angle + 0.13,
      d = 0.17 + 0.09 * (i % 3)
    s.rock(
      x + Math.sin(t) * d,
      -0.48 + i * 0.008,
      z + Math.cos(t) * d,
      0.2,
      0.029,
      0.17,
      i % 2 ? '#5c955a' : '#397254',
      Math.sin(t) * 0.23,
    )
  }
}

export function garden(shore: boolean) {
  const rand = random(8856)
  const s = new Shapes()
  if (shore) {
    // Two islands frame the open water without crossing the exercise area.
    for (const side of [-1, 1]) {
      const x = side * 7,
        z = -12
      s.rock(x, -0.64, z, 5, 0.86, 2.3, '#63765a')
      for (let i = 0; i < 53; i++) {
        const px = x + (rand() - 0.5) * 9
        const h = 0.23 + rand() * 0.6
        s.rock(
          px,
          -0.54,
          z + rand() * 2,
          0.26 + rand() * 0.85,
          h,
          0.58,
          rand() < 0.5 ? '#6a8073' : '#3a5a53',
          rand() - 0.45,
        )
        if (i % 2 === 0) s.rock(px, -0.54 + h * 0.93, z + 1, 0.42, 0.14, 0.45, '#879558')
      }
    }
    pavilion(s, -5.85, -12)
    pine(s, rand, -8.3, -0.12, -10.5, 3.4)
    pine(s, rand, 6.45, -0.22, -12.3, 3.55)
    pine(s, rand, 4.3, -0.3, -11.8, 1.95)
    pine(s, rand, 8.1, -0.18, -10.6, 2.55)
    return s.mesh()
  }
  // A descending stone plinth, with paired wood rails along the two flanks.
  s.bar([0, -0.51, 0], [0, -0.35, 0], 2.68, '#556d65', 2.68, 100)
  s.bar([0, -0.35, 0], [0, -0.32, 0], 2.69, '#b9b49b', 2.69, 100)
  s.bar([0, -0.32, 0], [0, -0.21, 0], 2.53, '#647e74', 2.53, 100)
  s.bar([0, -0.21, 0], [0, -0.19, 0], 2.54, '#b9b49b', 2.54, 100)
  s.bar([0, -0.19, 0], [0, -0.14, 0], 2.38, '#395950', 2.38, 100)
  s.bar([0, -0.145, 0], [0, -0.13, 0], 2.39, '#deb575', 2.39, 100)
  s.bar([0, -0.13, 0], [0, -0.06, 0], 2.36, '#9aab96', 2.36, 80)
  s.bar([0, -0.06, 0], [0, -0.008, 0], 2.22, '#bdbaa0', 2.22, 80)
  for (const side of [-1, 1]) {
    lotus(s, side * 2.49, 1.23, side === 1 ? 0.44 : 0.35)
    lotus(s, side * 2.12, 1.91, side === 1 ? 0.34 : 0.51)
    lotus(s, side * 1.19, 2.68, side === 1 ? 0.35 : 0.25)
    const point = (a: number, h: number): Point => [side * Math.cos(a) * 2.35, h, -Math.sin(a) * 2.35]
    for (let i = 0; i <= 4; i++) {
      const a = -0.56 + i * 0.36
      s.bar(point(a, -0.27), point(a, 0.36), 0.063, '#724933', 0.063, 8)
      s.bar(point(a, 0.29), point(a, 0.34), 0.076, '#ceb181', 0.076, 8)
      s.rock(...point(a, 0.39), 0.086, 0.09, 0.086, '#96663e')
      if (i) {
        s.bar(point(a - 0.36, 0.21), point(a, 0.21), 0.037, '#714630')
        s.bar(point(a - 0.36, 0.01), point(a, 0.01), 0.026, '#77543c')
      }
    }
    for (let i = 0; i < 30; i++) {
      const x = side * (2.51 + rand() * 1.8),
        z = rand() * 3.5 - 2.85
      s.rock(
        x,
        -0.51,
        z,
        rand() * 0.52 + 0.14,
        rand() * 0.56 + 0.1,
        0.34,
        rand() < 0.5 ? '#526758' : '#2c5146',
        rand() - 0.5,
      )
    }
  }
  return s.mesh()
}

// Each leaf is a folded, tapering surface on a three-dimensional stem.
export function bamboo(side: number) {
  const rand = random(side + 553)
  const s = new Shapes()
  const leaf = (base: Point, angle: number, length: number, tone: string) => {
    const [x, y, z] = base,
      bend = rand() * 0.21
    const point = (t: number, w: number): Point => [
      x + side * length * (Math.cos(angle) * t + Math.sin(angle) * w),
      y + length * (Math.sin(angle) * t - Math.cos(angle) * w - 0.39 * t * t),
      z + length * (t * bend + Math.abs(w) * 0.4),
    ]
    const pts: number[] = []
    for (let j = 0; j < 5; j++) {
      const a = j / 5,
        b = (j + 1) / 5
      const width = (f: number) => 0.066 * Math.sin(Math.PI * f) ** 0.74
      for (const sign of [-1, 1]) {
        const u = sign * width(a),
          v = sign * width(b)
        pts.push(
          ...point(a, 0),
          ...point(a, u),
          ...point(b, v),
          ...point(a, 0),
          ...point(b, v),
          ...point(b, 0),
        )
      }
    }
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(pts, 3))
    s.add(g, tone)
  }
  const tones = ['#386547', '#61854c', '#4c784e', '#85a35c', '#345b43']
  for (let i = 0; i < 6; i++) {
    const h = i * 0.24
    const branch = (t: number): Point => [
      side * (0.24 - t * (1.48 - h * 0.75)),
      h * 0.5 - t * (0.25 + h) + Math.sin(3 * t) * 0.14,
      rand() * 0.02 - i * 0.06,
    ]
    let prev = branch(0)
    for (let j = 1; j < 9; j++) {
      const next = branch(j / 8)
      s.bar(prev, next, 0.014 - j * 0.0012, '#4c653d', 0.013 - j * 0.0012)
      prev = next
      for (let k = 0; k < 3; k++)
        leaf(next, rand() * 2.55 - 1.82, 0.17 + rand() * 0.31, tones[Math.floor(rand() * tones.length)])
    }
  }
  return s.mesh()
}
