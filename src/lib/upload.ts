import { prepareImage, newId, validateImageFile, MAX_IMAGES } from './image'
import { uploadFile, type UploadResult } from './ipfs'
import type { DocumentEntry, ImageEntry } from './metadata'

export type LocalStatus = 'ready' | 'uploading' | 'uploaded' | 'error'

export interface LocalImage {
  id: string
  name: string
  size: number
  previewUrl: string
  blob: Blob
  role: 'main' | 'gallery'
  status: LocalStatus
  progress: number
  cid?: string
  error?: string
}

export interface LocalDocument {
  id: string
  name: string
  size: number
  file: File
  status: LocalStatus
  progress: number
  cid?: string
  error?: string
}

export function defaultMain<T extends { role: 'main' | 'gallery' }>(items: T[]): T[] {
  if (items.length === 0 || items.some((item) => item.role === 'main')) return items
  return items.map((item, index) => (index === 0 ? { ...item, role: 'main' as const } : item))
}

export async function addImageFiles(existing: LocalImage[], files: File[]): Promise<{ next: LocalImage[]; errors: string[] }> {
  const errors: string[] = []
  let budget = Math.max(0, MAX_IMAGES - existing.length)
  const created: LocalImage[] = []
  for (const file of files) {
    const issue = validateImageFile(file)
    if (issue) {
      errors.push(issue)
      continue
    }
    if (budget === 0) {
      errors.push(`${file.name}: the limit is ${MAX_IMAGES} images per asset`)
      continue
    }
    try {
      const prepared = await prepareImage(file)
      created.push({
        id: newId('img'),
        name: file.name,
        size: prepared.blob.size,
        previewUrl: URL.createObjectURL(prepared.blob),
        blob: prepared.blob,
        role: existing.length === 0 && created.length === 0 ? 'main' : 'gallery',
        status: 'ready',
        progress: 0,
      })
      budget -= 1
    } catch (error: any) {
      errors.push(`${file.name}: ${error?.message ?? 'the image could not be processed'}`)
    }
  }
  return { next: defaultMain([...existing, ...created]), errors }
}

// Replacing a file keeps its slot but gets a new id, so it is pinned again.
export async function replaceImageFile(
  existing: LocalImage[],
  id: string,
  file: File,
): Promise<{ next: LocalImage[]; error?: string }> {
  const issue = validateImageFile(file)
  if (issue) return { next: existing, error: issue }
  try {
    const prepared = await prepareImage(file)
    const previous = existing.find((image) => image.id === id)
    if (!previous) return { next: existing, error: 'That image is no longer part of the draft' }
    const next = existing.map((image) =>
      image.id === id
        ? {
            ...image,
            id: newId('img'),
            name: file.name,
            size: prepared.blob.size,
            previewUrl: URL.createObjectURL(prepared.blob),
            blob: prepared.blob,
            status: 'ready' as const,
            progress: 0,
            cid: undefined,
            error: undefined,
          }
        : image,
    )
    URL.revokeObjectURL(previous.previewUrl)
    return { next }
  } catch (error: any) {
    return { next: existing, error: `${file.name}: ${error?.message ?? 'the image could not be processed'}` }
  }
}

export async function uploadImages(
  images: LocalImage[],
  update: (updater: (current: LocalImage[]) => LocalImage[]) => void,
  onStep?: (message: string) => void,
): Promise<ImageEntry[]> {
  const entries: ImageEntry[] = []
  for (let index = 0; index < images.length; index += 1) {
    const image = images[index]
    onStep?.(`Uploading image ${index + 1} of ${images.length}`)
    if (image.cid && image.status === 'uploaded') {
      entries.push({ cid: image.cid, role: image.role, order: index })
      continue
    }
    update((current) => current.map((item) => (item.id === image.id ? { ...item, status: 'uploading', progress: 0, error: undefined } : item)))
    try {
      const result: UploadResult = await uploadFile(image.blob, `${safeName(image.name)}.webp`, 'image', (event) => {
        update((current) => current.map((item) => (item.id === image.id ? { ...item, progress: event.percent } : item)))
      })
      update((current) =>
        current.map((item) => (item.id === image.id ? { ...item, status: 'uploaded', progress: 100, cid: result.cid } : item)),
      )
      entries.push({ cid: result.cid, role: image.role, order: index })
    } catch (error: any) {
      update((current) => current.map((item) => (item.id === image.id ? { ...item, status: 'error', error: error?.message } : item)))
      throw error
    }
  }
  return entries
}

export async function uploadDocuments(
  documents: LocalDocument[],
  update: (updater: (current: LocalDocument[]) => LocalDocument[]) => void,
  onStep?: (message: string) => void,
): Promise<DocumentEntry[]> {
  const entries: DocumentEntry[] = []
  for (let index = 0; index < documents.length; index += 1) {
    const document = documents[index]
    onStep?.(`Uploading document ${index + 1} of ${documents.length}`)
    if (document.cid && document.status === 'uploaded') {
      entries.push({ id: document.id, name: document.name, cid: document.cid, mime: document.file.type, size: document.size })
      continue
    }
    update((current) => current.map((item) => (item.id === document.id ? { ...item, status: 'uploading', progress: 0, error: undefined } : item)))
    try {
      const result = await uploadFile(withDocumentType(document.file), safeName(document.name), 'document', (event) => {
        update((current) => current.map((item) => (item.id === document.id ? { ...item, progress: event.percent } : item)))
      })
      update((current) => current.map((item) => (item.id === document.id ? { ...item, status: 'uploaded', progress: 100, cid: result.cid } : item)))
      entries.push({ id: document.id, name: document.name, cid: result.cid, mime: withDocumentType(document.file).type || document.file.type, size: document.size })
    } catch (error: any) {
      update((current) => current.map((item) => (item.id === document.id ? { ...item, status: 'error', error: error?.message } : item)))
      throw error
    }
  }
  return entries
}

const DOC_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  json: 'application/json',
  txt: 'text/plain',
  csv: 'text/csv',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}

export function withDocumentType(file: File): Blob {
  const ext = file.name.toLowerCase().split('.').pop() ?? ''
  const known = DOC_TYPES[ext]
  if (!known || file.type === known) return file
  if (file.type && Object.values(DOC_TYPES).includes(file.type)) return file
  return new Blob([file], { type: known })
}

export function safeName(name: string): string {
  return name.replace(/[^\w.\-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'file'
}
