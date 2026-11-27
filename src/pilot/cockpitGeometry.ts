type CabinPoint = readonly [right: number, up: number, forward: number]
type ScreenPoint = { x: number; y: number }

// One illustrative pinhole view. Positive right is the pilot's side of the cabin.
function project([right, up, forward]: CabinPoint): ScreenPoint {
  return { x: 800 + 740 * (right - 0.26) / forward, y: 450 - 740 * up / forward }
}

function coordinates({ x, y }: ScreenPoint) {
  return x.toFixed(2) + ' ' + y.toFixed(2)
}

// Clockwise at the forward glass, beginning where the left door meets the roof.
const windowRing = ([
  [-0.68, 0.56, 1.06], [0.12, 0.66, 1.15], [0.99, 0.58, 1.07],
  [1.36, 0.015, 1.08], [1.06, -0.45, 0.95], [0.14, -0.59, 1.2],
  [-0.53, -0.44, 0.91], [-0.91, 0.015, 1.13],
] satisfies CabinPoint[]).map(project)

function ringPoint(index: number) {
  return windowRing[(index + windowRing.length) % windowRing.length]
}

function handle(index: number, direction: number): ScreenPoint {
  const point = ringPoint(index)
  const before = ringPoint(index - 1)
  const after = ringPoint(index + 1)
  return { x: point.x + (after.x - before.x) * direction / 6, y: point.y + (after.y - before.y) * direction / 6 }
}

// Adjacent sections share endpoints and tangents, including across the roof and sill junctions.
function rim(first: number, last: number) {
  let path = coordinates(ringPoint(first))
  for (let index = first; index < last; index++) {
    path += ' C' + coordinates(handle(index, 1)) + ' ' + coordinates(handle(index + 1, -1)) + ' ' +
      coordinates(ringPoint(index + 1))
  }
  return path
}

const panelTop = project([0, -0.298, 1.02])
const columnMid = project([0, 0.12, 1.11])
const columnTop = project([0, 0.72, 1.2])
const panelFoot = project([0, -0.55, 0.9])

export const cabin = {
  rim: 'M' + rim(0, 8) + 'Z',
  roof: 'M-12 -32V146Q62 100 ' + rim(0, 2) + ' Q1519 78 1612 140V-32Z',
  // Overscan seals the lower corners while the artwork scales uniformly from the bottom edge.
  sill: 'M1612 715Q1510 734 ' + rim(4, 6) + ' Q70 758 -12 746V920H1612Z',
  sillLip: 'M1612 715Q1510 734 ' + rim(4, 6) + ' Q70 758 -12 746',
  column: 'M' + coordinates(columnTop) + ' Q' + coordinates(columnMid) + ' ' + coordinates(panelTop),
  panelTransform: 'matrix(.79 0 ' + ((panelFoot.x - panelTop.x) / (panelFoot.y - panelTop.y) * .78).toFixed(3) +
    ' .78 ' + panelTop.x.toFixed(2) + ' ' + panelTop.y.toFixed(2) + ')',
}
