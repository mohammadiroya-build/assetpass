export const MAX_IMAGES = 8
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024
export const MAX_IMAGE_EDGE = 1800
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif']

export function validateImageFile(file: File): string | null {
  const type = file.type || guessType(file.name)
  if (!IMAGE_TYPES.includes(type)) return `${file.name}: only JPG, PNG, WebP or AVIF images are accepted`
  if (file.size === 0) return `${file.name}: the file is empty`
  if (file.size > MAX_IMAGE_BYTES) return `${file.name}: the image is larger than 8 MB`
  return null
}

function guessType(name: string): string {
  const ext = name.toLowerCase().split('.').pop() ?? ''
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg'
  if (ext === 'png') return 'image/png'
  if (ext === 'webp') return 'image/webp'
  if (ext === 'avif') return 'image/avif'
  return 'application/octet-stream'
}

async function decode(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' })
    } catch {
      return await createImageBitmap(file)
    }
  }
  const url = URL.createObjectURL(file)
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = () => reject(new Error('The image could not be decoded'))
      image.src = url
    })
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  }
}

function encode(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The image could not be compressed'))), type, quality)
  })
}

// Canvas re-encode fixes orientation and strips EXIF/GPS data.
export async function prepareImage(file: File): Promise<{ blob: Blob; width: number; height: number }> {
  const bitmap = await decode(file)
  const width = 'width' in bitmap ? bitmap.width : 0
  const height = 'height' in bitmap ? bitmap.height : 0
  if (!width || !height) throw new Error('The image has no readable dimensions')
  const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(width, height))
  const targetWidth = Math.max(1, Math.round(width * scale))
  const targetHeight = Math.max(1, Math.round(height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = targetWidth
  canvas.height = targetHeight
  const context = canvas.getContext('2d')
  if (!context) throw new Error('The image could not be processed in this browser')
  context.drawImage(bitmap as any, 0, 0, targetWidth, targetHeight)
  if ('close' in bitmap && typeof bitmap.close === 'function') bitmap.close()
  const supportsWebp = canvas.toDataURL('image/webp').startsWith('data:image/webp')
  const blob = await encode(canvas, supportsWebp ? 'image/webp' : 'image/jpeg', 0.86)
  return { blob, width: targetWidth, height: targetHeight }
}

export function newId(prefix = 'item'): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}
