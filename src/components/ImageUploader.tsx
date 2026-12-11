import { useRef, useState } from 'react'
import { MAX_IMAGES, MAX_IMAGE_BYTES } from '../lib/image'
import { addImageFiles, defaultMain, replaceImageFile, type LocalImage } from '../lib/upload'
import { IconCamera, IconImage, IconStar, IconTrash, IconUpload } from './icons'

export default function ImageUploader({
  images,
  onChange,
  disabled,
}: {
  images: LocalImage[]
  onChange: (images: LocalImage[]) => void
  disabled?: boolean
}) {
  const fileInput = useRef<HTMLInputElement>(null)
  const cameraInput = useRef<HTMLInputElement>(null)
  const replaceInput = useRef<HTMLInputElement>(null)
  const [replaceId, setReplaceId] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<string[]>([])

  const add = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return
    setBusy(true)
    try {
      const { next, errors: issues } = await addImageFiles(images, Array.from(fileList))
      setErrors(issues)
      if (next.length !== images.length) onChange(next)
    } finally {
      setBusy(false)
    }
  }

  const makeMain = (id: string) => {
    onChange(images.map((image) => ({ ...image, role: image.id === id ? 'main' : 'gallery' })))
  }

  const remove = (id: string) => {
    const remaining = images.filter((image) => image.id !== id)
    URL.revokeObjectURL(images.find((image) => image.id === id)?.previewUrl ?? '')
    onChange(defaultMain(remaining))
  }

  const startReplace = (id: string) => {
    setReplaceId(id)
    // Opening the picker synchronously keeps the browser gesture alive on mobile.
    replaceInput.current?.click()
  }

  const applyReplace = async (fileList: FileList | null) => {
    const file = fileList?.[0]
    const target = replaceId
    setReplaceId(null)
    if (!file || !target) return
    setBusy(true)
    try {
      const { next, error } = await replaceImageFile(images, target, file)
      setErrors(error ? [error] : [])
      if (!error) onChange(next)
    } finally {
      setBusy(false)
    }
  }

  const full = images.length >= MAX_IMAGES

  return (
    <div className="stack">
      <div
        className={`dropzone${dragging ? ' dragging' : ''}${disabled ? ' disabled' : ''}`}
        onDragOver={(event) => {
          if (disabled) return
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          if (disabled) return
          event.preventDefault()
          setDragging(false)
          void add(event.dataTransfer.files)
        }}
      >
        <div className="flex between wrap">
          <div>
            <strong>{full ? `Maximum of ${MAX_IMAGES} images reached` : 'Passport images'}</strong>
            <p className="small muted" style={{ marginTop: 4 }}>
              JPG, PNG, WebP or AVIF up to {Math.round(MAX_IMAGE_BYTES / 1024 / 1024)} MB. Each file is re-encoded to
              {` ${MAX_IMAGES} `}
              images max, resized to 1800 px and stripped of EXIF metadata before it is pinned
            </p>
          </div>
          <div className="flex wrap" style={{ gap: 8 }}>
            <button type="button" className="btn btn-sm" disabled={disabled || full || busy} onClick={() => fileInput.current?.click()}>
              {busy ? <span className="spinner" /> : <IconImage size={15} />} {busy ? 'Preparing' : 'Choose files'}
            </button>
            <button type="button" className="btn btn-sm btn-ghost" disabled={disabled || full || busy} onClick={() => cameraInput.current?.click()}>
              <IconCamera size={15} /> Take a photo
            </button>
          </div>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/avif"
          multiple
          hidden
          onChange={(event) => {
            void add(event.target.files)
            event.target.value = ''
          }}
        />
        <input
          ref={cameraInput}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(event) => {
            void add(event.target.files)
            event.target.value = ''
          }}
        />
      </div>

      <input
        ref={replaceInput}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif"
        hidden
        onChange={(event) => {
          void applyReplace(event.target.files)
          event.target.value = ''
        }}
      />

      {errors.length > 0 ? (
        <div className="notice error">
          {errors.map((error) => (
            <div key={error}>{error}</div>
          ))}
        </div>
      ) : null}

      {images.length > 0 ? (
        <div className="thumb-grid">
          {images.map((image) => (
            <figure key={image.id} className="thumb-card" style={{ margin: 0 }}>
              <div className="thumb-media">
                <img src={image.previewUrl} alt={`${image.name} preview`} />
                {image.role === 'main' ? <span className="flag">Main</span> : null}
                {image.status === 'uploaded' ? <span className="badge ok">Pinned</span> : null}
                {image.status === 'error' ? <span className="badge bad">Failed</span> : null}
                {image.status === 'uploading' ? (
                  <div className="progress">
                    <span style={{ width: `${image.progress}%` }} />
                  </div>
                ) : null}
                <div className="actions">
                  {image.role !== 'main' ? (
                    <button type="button" onClick={() => makeMain(image.id)} title="Use as the passport cover" disabled={disabled} aria-label="Use as the passport cover">
                      <IconStar size={11} />
                    </button>
                  ) : (
                    <span />
                  )}
                </div>
              </div>
              <div className="thumb-tools">
                <button type="button" onClick={() => startReplace(image.id)} disabled={disabled || busy} aria-label={`Replace ${image.name}`}>
                  <IconUpload size={12} /> Replace
                </button>
                <button type="button" className="danger" onClick={() => remove(image.id)} disabled={disabled || busy} aria-label={`Remove ${image.name}`}>
                  <IconTrash size={12} /> Remove
                </button>
              </div>
            </figure>
          ))}
        </div>
      ) : (
        <p className="small faint flex" style={{ gap: 6 }}>
          <IconUpload size={14} /> The first image becomes the passport cover, the rest fill the gallery.
        </p>
      )}
    </div>
  )
}
