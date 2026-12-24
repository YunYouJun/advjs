// The harbor is drawn once into a low-resolution backing canvas. Coordinates
// match the walking grid in map.ts. Only the sprites, water and lights animate.
export function brushes(ctx: CanvasRenderingContext2D) {
  function box(color: string | CanvasGradient, x: number, y: number, w = 1, h = 1) {
    ctx.fillStyle = color
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h))
  }
  function oval(color: string, x: number, y: number, rx: number, ry = rx) {
    for (let i = -ry; i <= ry; i++) {
      const r = Math.round(rx * Math.sqrt(1 - (i / ry) ** 2))
      box(color, x - r, y + i, 2 * r + 1)
    }
  }
  function glow(x: number, y: number, size: number, tint: string) {
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, size)
    gradient.addColorStop(0, tint)
    gradient.addColorStop(1, `${tint.slice(0, 7)}00`)
    box(gradient, x - size, y - size, size * 2, size * 2)
  }
  return { box, oval, glow }
}

export function paintHarbor(ctx: CanvasRenderingContext2D, left: number, top: number) {
  const { box, oval, glow } = brushes(ctx)
  const ink = '#24203f'
  const wood = '#74404a'
  const gold = '#ffd894'
  let seed = 145
  const rand = (n: number) => Math.floor((seed = seed * 16807 % 2147483647) / 2147483647 * n)

  function gradient(y: number, height: number, colors: string[]) {
    const g = ctx.createLinearGradient(0, y, 0, y + height)
    colors.forEach((c, i) => g.addColorStop(i / (colors.length - 1), c))
    return g
  }
  const width = ctx.canvas.width
  const bottom = top + ctx.canvas.height
  box(gradient(-49, 131, ['#182349', '#3d3d77', '#845c9c', '#e8818d', '#ffc187']), left, top, width, 82 - top)
  for (let i = 0; i < 130; i++)
    box('#feefced0', rand(width) + left, rand(90) - 55)
  glow(268, 62, 83, '#ffac608c')
  oval('#fff4b0', 268, 64, 17)
  // The orange undersides of the clouds catch the last light.
  for (let i = 0; i < 38; i++) {
    const x = rand(width + 110) + left - 55
    const y = rand(90) - 20
    const color = y < 25 ? '#905b94' : '#d87392'
    for (let j = 0; j < 5; j++) {
      const u = x + j * 12
      const h = rand(6) + 1
      oval(color, u, y - h, rand(14) + 9, h)
      box('#ffbb9385', u - 10, y, rand(24) + 9)
    }
    box('#ffc99b85', x - 6, y + 3, rand(46) + 18)
  }
  for (let layer = 0; layer < 2; layer++) {
    for (let x = left; x < left + width; x += 2) {
      const distance = Math.min(1, Math.abs(268 - x) / 99)
      const h = Math.round((14 + 5 * Math.sin(x / 19 + layer) + 4 * Math.sin(x / 9) + rand(3)) * distance)
      const y = 82 - Math.max(0, h - layer * 8)
      box(layer ? '#554775' : '#a05e87', x, y, 2, 83 - y)
      if (layer && h > 8 && !rand(4)) {
        box('#554775', x, y - 6, 6, 8)
        box('#ffc697', x + 2, y - 4, 1, 2)
      }
    }
  }

  box(gradient(82, 202, ['#a96691', '#574f91', '#345483', '#194768', '#142949']), left, 82, width, bottom - 82)
  for (let i = 0; i < 2600; i++) {
    const x = left + rand(width)
    const y = 82 + rand(bottom - 82)
    const lit = Math.abs(x - 268) < rand(Math.max(34, y - 44))
    box(lit ? '#ffaf8260' : (rand(2) ? '#ffdfde19' : '#1c244a33'), x, y, rand(12) + 2, 1 + rand(2))
  }
  for (let i = 0; i < 170; i++)
    box('#ffde9290', 268 + rand(38) - 24, 82 + rand(46), 1 + rand(14))

  function island(x: number, y: number, w: number, h: number) {
    oval('#ffd2ad55', x, y + 17, w + 5, h + 1)
    oval('#292849', x, y + 16, w + 2, h)
    for (let u = -w; u <= w; u += 5) {
      const v = y + Math.round(h * Math.sqrt(1 - (u / w) ** 2))
      box('#493851', x + u - 2, v - 2, 5, 13 + rand(4))
      box('#785067', x + u - 2, v + 2, 4, 1 + rand(9))
      box('#3d3451', x + u + 1, v + rand(4), 2, 9)
    }
    oval('#2f5152', x, y + 4, w + 1, h)
    oval('#64905b', x, y + 1, w, h)
    oval('#8caf65', x, y, w - 1, h - 2)
    for (let i = 0; i < w * 3; i++) {
      const u = rand(w * 2) - w
      const v = rand(h * 2) - h
      if ((u / w) ** 2 + (v / h) ** 2 < 0.94)
        box(rand(2) ? '#b5bd6e' : '#62945b', x + u, y + v, rand(3) + 1)
    }
  }
  island(132, 148, 109, 45)
  island(365, 139, 78, 35)

  function road(x: number, y: number, w: number, h: number) {
    oval('#b99565', x, y + 1, w, h)
    oval('#efb879', x, y, w, h)
    for (let i = 0; i < w * 2; i++) {
      const u = rand(w * 2) - w
      const v = rand(h * 2) - h
      if ((u / w) ** 2 + (v / h) ** 2 < 0.9)
        box(rand(2) ? '#ffce85' : '#dba270', x + u, y + v, rand(4) + 1, 2)
    }
  }
  road(133, 156, 98, 22)
  road(365, 146, 66, 15)

  function bush(x: number, y: number, r: number) {
    oval('#294254', x, y + 2, r, r - 1)
    oval('#28605b', x, y, r, r - 1)
    for (let i = 0; i < 10; i++) {
      const dx = rand(r * 2) - r
      const dy = rand(r) - r
      oval(dy < -r / 2 ? '#58a06b' : '#367965', x + dx, y + dy, 2 + rand(3), 2)
      box('#adbf65', x + dx - 1, y + dy - 2, 3)
    }
  }
  function tree(x: number, y: number) {
    oval('#34515488', x, y, 16, 4)
    box('#493252', x - 3, y - 29, 7, 29)
    box('#a55c50', x - 2, y - 15, 2, 13)
    bush(x, y - 19, 13)
    bush(x - 8, y - 25, 9)
    bush(x + 8, y - 26, 10)
    bush(x, y - 34, 11)
  }
  for (const [x, y] of [[67, 125], [91, 118], [147, 124], [186, 121], [207, 125], [44, 144], [328, 130], [415, 132], [434, 149]])
    tree(x, y)
  for (const [x, y] of [[48, 167], [63, 181], [83, 184], [189, 184], [210, 178], [224, 132], [309, 132], [344, 166], [399, 165], [418, 157]]) {
    bush(x, y, 8)
    for (let i = 0; i < 6; i++)
      box(rand(2) ? '#ff9387' : '#ffe291', x + rand(14) - 7, y + rand(7) - 7, 2, 2)
  }

  function post(x: number, y: number) {
    box(ink, x - 2, y - 5, 5, 9)
    box('#bb6f4c', x - 1, y - 4, 2, 7)
    box('#ffca76', x - 2, y - 6, 5, 2)
  }
  function deck(x: number, y: number, w: number, h: number, vertical = false) {
    box(ink, x - 1, y - 1, w + 2, h + 7)
    box(wood, x, y, w, h + 3)
    for (let i = 0; i < (vertical ? h : w); i += 6) {
      const u = x + (vertical ? 0 : i)
      const v = y + (vertical ? i : 0)
      box(rand(2) ? '#c17955' : '#ac614b', u, v, vertical ? w : 5, vertical ? 5 : h)
      box('#e79d64', u, v, vertical ? w : 1, vertical ? 1 : h)
      box(wood, u + 2, v + 2, vertical ? w - 4 : 1)
    }
  }
  deck(216, 139, 96, 25)
  deck(132, 176, 33, 36, true)
  deck(114, 203, 72, 25)
  for (const y of [138, 164]) {
    box(wood, 218, y - 5, 95, 2)
    for (let x = 218; x < 314; x += 23)
      post(x, y)
  }
  for (const x of [117, 183]) {
    post(x, 204)
    post(x, 228)
  }

  function litWindow(x: number, y: number) {
    box(wood, x - 2, y - 2, 14, 17)
    box('#ff984a', x, y, 10, 13)
    box('#ffe59a', x, y, 10, 9)
    box('#793948', x + 4, y, 2, 13)
    box('#793948', x, y + 6, 10, 1)
    box('#fdb472', x - 3, y + 13, 16, 2)
    glow(x + 5, y + 6, 16, '#ff913f61')
  }
  // The post office, with alternating roof tiles and an envelope sign.
  box(ink, 75, 94, 74, 44)
  box('#bb6351', 77, 97, 70, 38)
  box('#f7be80', 79, 102, 66, 31)
  for (let x = 81; x < 145; x += 9)
    box('#d98b64', x, 103, 1, 30)
  box('#82434a', 126, 66, 10, 25)
  box('#ed9471', 125, 65, 12, 4)
  for (let i = 0; i < 8; i++) {
    const x = 84 - i * 2
    box(ink, x - 2, 73 + i * 4, 60 + i * 4, 8)
    box(i === 0 ? '#ffaf66' : '#ed744f', x, 72 + i * 4, 56 + i * 4, 2)
    box('#aa3e48', x, 74 + i * 4, 56 + i * 4, 2)
    for (let j = 0; j < 54 + i * 4; j += 7)
      box('#80374f', x + j, 74 + i * 4, 1, 3)
  }
  box('#512e41', 101, 109, 21, 29)
  box('#8c4343', 104, 111, 15, 25)
  box(gold, 106, 113, 11, 8)
  box(gold, 115, 126, 2, 2)
  box(wood, 98, 135, 27, 5)
  box('#ffac65', 98, 135, 27, 2)
  litWindow(84, 112)
  litWindow(129, 112)
  for (const x of [82, 127]) {
    box('#7b4445', x, 130, 18, 5)
    box('#a5594c', x, 131, 18, 2)
    for (let i = 0; i < 6; i++) {
      box('#396351', x + i * 3, 128, 3, 3)
      box(i % 2 ? '#fff4ae' : '#ff8072', x + i * 3, 127 - rand(2), 2, 2)
    }
  }
  box(ink, 99, 87, 25, 17)
  box('#ffe2a0', 101, 89, 21, 13)
  for (let i = 0; i < 10; i++) {
    for (const dir of [-1, 1]) {
      box('#cf7053', 111 + (9 - i) * dir, 90 + i * 0.68, 1, 2)
      if (i < 6)
        box('#e49a64', 111 + (9 - i) * dir, 100 - i * 0.76)
    }
  }
  // Red mailbox.
  box(wood, 153, 132, 3, 11)
  box(ink, 148, 124, 13, 12)
  box('#e24f44', 149, 124, 11, 11)
  box('#ffa46e', 149, 124, 11, 2)
  box('#70364b', 151, 128, 7, 2)
  box('#fff9bd', 152, 131, 5, 2)

  // Lighthouse.
  for (let i = 0; i < 62; i++) {
    const r = 12 + Math.floor(i / 8)
    const red = i >= 18 && i < 34
    box(ink, 374 - r, 76 + i, r * 2 + 1)
    box(red ? '#e25746' : '#ffe3ac', 375 - r, 76 + i, r * 2 - 2)
    box(red ? '#93364b' : '#b98784', 374 + r / 2, 76 + i, r / 2 - 1)
  }
  box(ink, 352, 74, 45, 5)
  box('#b5544d', 354, 74, 41, 2)
  for (let x = 352; x <= 396; x += 4)
    box(ink, x, 68, 1, 6)
  box(ink, 352, 67, 45)
  box(ink, 359, 57, 31, 17)
  box('#84637c', 361, 59, 27, 13)
  for (let x = 362; x <= 388; x += 8) {
    box('#ffad75', x, 59, 1, 13)
    box(ink, x - 1, 59, 1, 13)
  }
  for (let i = 0; i < 14; i++) {
    const w = i + 3
    box('#8b384b', 374 - w, 44 + i, w * 2 + 1)
    box('#eb6853', 375 - w, 44 + i, w + 3)
  }
  box(ink, 354, 57, 41, 2)
  box(ink, 374, 35, 2, 10)
  box('#fcba77', 373, 34, 4, 4)
  litWindow(368, 86)
  box(ink, 366, 117, 17, 21)
  box(wood, 368, 119, 13, 19)
  box(gold, 377, 128, 2, 2)
  box('#753e45', 362, 136, 25, 4)
  box('#ffb672', 362, 136, 25, 2)

  // Bell frame and lamps on the quayside.
  for (const x of [121, 139])
    box(wood, x, 187, 4, 26)
  box(ink, 118, 186, 28, 5)
  box('#ef9151', 118, 186, 28, 2)
  box('#624149', 131, 190, 2, 5)
  for (const [x, y] of [[64, 145], [215, 141], [312, 141], [404, 144], [163, 210]]) {
    box(ink, x - 1, y - 20, 3, 21)
    box(ink, x - 4, y - 22, 9, 10)
    box('#ff8739', x - 3, y - 21, 7, 8)
    box('#ffed9a', x - 2, y - 20, 5, 6)
    box(ink, x - 5, y - 23, 11, 2)
    glow(x, y - 17, 22, '#ff942c80')
    glow(x, y, 16, '#ffdf7359')
  }
}
