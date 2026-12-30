// ─── Reading a logo ───────────────────────────────────────────────────────────

const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const img = new Image()
  img.onload = () => resolve(img)
  img.onerror = () => reject(new Error("That logo could not be opened"))
  img.src = src
})

export const fileToDataUrl = (file: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(reader.result as string)
  reader.onerror = () => reject(new Error("That file could not be opened"))
  reader.readAsDataURL(file)
})

/**
 * The logo's main colour, which says more about a brand than its stylesheet.
 * Greys, black and white are skipped. Null for a logo without colour.
 */
export async function logoColor(dataUrl: string): Promise<string | null> {
  const img = await loadImage(dataUrl)
  const size = 128
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = size
  const ctx = canvas.getContext("2d", { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(img, 0, 0, size, size)
  const { data } = ctx.getImageData(0, 0, size, size)

  // Group by hue, so a gradient or a thin line still adds up to one colour. The
  // strongest pixels count most, because edges are blended with the background.
  const groups = new Map<number, { rgb: [number, number, number]; weight: number; pixels: number }>()
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]]
    const max = Math.max(r, g, b)
    const range = max - Math.min(r, g, b)
    if (a < 200 || range < 45 || max < 50) continue
    const hue = max === r ? ((g - b) / range + 6) % 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4
    const key = Math.round(hue * 2) % 12
    const weight = (range / 255) ** 2
    const group = groups.get(key) ?? { rgb: [0, 0, 0], weight: 0, pixels: 0 }
    group.rgb = [group.rgb[0] + r * weight, group.rgb[1] + g * weight, group.rgb[2] + b * weight]
    group.weight += weight
    group.pixels++
    groups.set(key, group)
  }
  const [best] = [...groups.values()].sort((a, b) => b.weight - a.weight)
  if (!best || best.pixels < size * size * 0.004) return null
  return "#" + best.rgb.map((v) => Math.round(v / best.weight).toString(16).padStart(2, "0")).join("")
}
