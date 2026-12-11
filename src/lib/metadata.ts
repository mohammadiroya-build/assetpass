export interface SpecEntry {
  id: string
  label: string
  value: string
  unit?: string
}

export interface DocumentEntry {
  id: string
  name: string
  cid: string
  mime: string
  size: number
}

export interface ImageEntry {
  cid: string
  role: 'main' | 'gallery'
  order: number
  caption?: string
}

export interface InspectionInput {
  date?: string
  body?: string
  result?: string
  note?: string
}

export interface AssetMetadataInput {
  name: string
  description: string
  reference: string
  externalUrl?: string
  category: { key: string; label: string }
  assetType: { key: string; label: string }
  images: ImageEntry[]
  specs: SpecEntry[]
  documents: DocumentEntry[]
  manufacturer?: string
  model?: string
  serialNumber?: string
  year?: string
  condition?: string
  location?: { country?: string; city?: string; address?: string }
  inspection?: InspectionInput
  network?: string
  owner?: string
  tokenId?: string
}

export const METADATA_SCHEMA = 'assetpass/asset@2'

export function buildMetadata(input: AssetMetadataInput) {
  const specs = input.specs
    .map((spec) => ({ label: spec.label.trim(), value: spec.value.trim(), unit: (spec.unit ?? '').trim() }))
    .filter((spec) => spec.label && spec.value)

  const attributes: Array<{ trait_type: string; value: string | number; display_type?: string }> = [
    { trait_type: 'Category', value: input.category.label || input.category.key },
    { trait_type: 'Asset type', value: input.assetType.label || input.assetType.key },
    { trait_type: 'Reference', value: input.reference },
  ].filter((trait) => trait.value !== '' && trait.value !== undefined && trait.value !== null) as typeof attributes
  if (input.manufacturer) attributes.push({ trait_type: 'Manufacturer', value: input.manufacturer })
  if (input.model) attributes.push({ trait_type: 'Model', value: input.model })
  if (input.year && /^\d{4}$/.test(input.year)) {
    attributes.push({ trait_type: 'Year', value: Number(input.year), display_type: 'number' })
  }
  if (input.condition) attributes.push({ trait_type: 'Condition', value: input.condition })
  for (const spec of specs.slice(0, 40)) {
    const numeric = /^-?\d+(\.\d+)?$/.test(spec.value)
    attributes.push({
      trait_type: spec.label,
      value: numeric ? Number(spec.value) : spec.value,
      ...(numeric ? { display_type: 'number' as const } : {}),
    })
  }

  const inspection = {
    date: input.inspection?.date?.trim() ?? '',
    body: input.inspection?.body?.trim() ?? '',
    result: input.inspection?.result?.trim() ?? '',
    note: input.inspection?.note?.trim() ?? '',
  }

  const ordered = [...input.images].sort((a, b) => a.order - b.order)
  const main = ordered.find((image) => image.role === 'main') ?? ordered[0]

  return {
    schema: METADATA_SCHEMA,
    name: input.name.trim(),
    description: input.description.trim(),
    image: main ? `ipfs://${main.cid}` : '',
    external_url: input.externalUrl?.trim() || '',
    reference: input.reference.trim(),
    category: { key: input.category.key, label: input.category.label },
    assetType: { key: input.assetType.key, label: input.assetType.label },
    images: ordered.map((image, index) => ({
      cid: image.cid,
      role: image.role,
      order: index,
      ...(image.caption ? { caption: image.caption } : {}),
    })),
    attributes,
    properties: {
      technical_specs: specs,
      documents: input.documents.map((doc) => ({ name: doc.name, cid: doc.cid, mime: doc.mime, size: doc.size })),
      identity: {
        manufacturer: input.manufacturer ?? '',
        model: input.model ?? '',
        serial_number: input.serialNumber ?? '',
        year: input.year ?? '',
        condition: input.condition ?? '',
      },
      location: input.location ?? {},
      ...(inspection.date || inspection.body || inspection.result || inspection.note ? { inspection } : {}),
      registry: {
        contract_standard: 'ERC-721',
        metadata_standard: 'ERC721 Metadata JSON',
        network: input.network ?? '',
        owner: input.owner ?? '',
        token_id: input.tokenId ?? '',
      },
    },
    documents: input.documents.map((doc) => ({ name: doc.name, cid: doc.cid, mime: doc.mime, size: doc.size })),
    network: input.network ?? '',
    createdAt: new Date().toISOString(),
  }
}

export interface ValidationIssue {
  field: string
  message: string
}

export function validateMetadataInput(input: {
  name: string
  reference: string
  categoryKey: string
  assetTypeKey: string
  description: string
  images: number
  specs: SpecEntry[]
  documents: DocumentEntry[]
}): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  if (!input.name.trim()) issues.push({ field: 'name', message: 'An asset name is required' })
  if (input.name.trim().length > 120) issues.push({ field: 'name', message: 'Keep the name under 120 characters' })
  if (!input.reference.trim()) issues.push({ field: 'reference', message: 'A unique asset reference is required' })
  if (input.reference.trim().length > 64) issues.push({ field: 'reference', message: 'Keep the reference under 64 characters' })
  if (!input.categoryKey) issues.push({ field: 'category', message: 'Select a category' })
  if (!input.assetTypeKey) issues.push({ field: 'assetType', message: 'Select an asset type' })
  if (input.description.trim().length > 4000) issues.push({ field: 'description', message: 'Keep the description under 4000 characters' })
  if (input.images === 0) issues.push({ field: 'images', message: 'Add at least one image so the passport has a visual record' })
  const emptySpec = input.specs.find((spec) => (spec.label.trim() && !spec.value.trim()) || (!spec.label.trim() && spec.value.trim()))
  if (emptySpec) issues.push({ field: 'specs', message: 'Every technical spec needs both a label and a value' })
  return issues
}

export const SPEC_PRESETS: Record<string, Array<{ label: string; unit?: string; value?: string }>> = {
  real_estate: [
    { label: 'Gross floor area', unit: 'm²' },
    { label: 'Plot area', unit: 'm²' },
    { label: 'Bedrooms' },
    { label: 'Bathrooms' },
    { label: 'Year built' },
    { label: 'Energy label' },
    { label: 'Parking spaces' },
  ],
  vehicle: [
    { label: 'VIN' },
    { label: 'Mileage', unit: 'km' },
    { label: 'Engine', unit: 'cc' },
    { label: 'Power', unit: 'kW' },
    { label: 'Fuel type' },
    { label: 'Transmission' },
    { label: 'First registration' },
  ],
  machinery: [
    { label: 'Manufacturer' },
    { label: 'Model' },
    { label: 'Serial number' },
    { label: 'Operating hours', unit: 'h' },
    { label: 'Rated power', unit: 'kW' },
    { label: 'Weight', unit: 'kg' },
    { label: 'Last service' },
  ],
  art: [
    { label: 'Artist' },
    { label: 'Medium' },
    { label: 'Dimensions', unit: 'cm' },
    { label: 'Year created' },
    { label: 'Edition' },
    { label: 'Provenance' },
  ],
  commodity: [
    { label: 'Grade' },
    { label: 'Net weight', unit: 'kg' },
    { label: 'Origin' },
    { label: 'Lot number' },
    { label: 'Storage conditions' },
    { label: 'Inspection date' },
  ],
  equipment: [
    { label: 'Manufacturer' },
    { label: 'Model' },
    { label: 'Serial number' },
    { label: 'Capacity' },
    { label: 'Voltage', unit: 'V' },
    { label: 'Commissioned' },
  ],
}

export function presetsFor(categoryKey: string) {
  const direct = SPEC_PRESETS[categoryKey]
  if (direct) return direct
  const normalized = categoryKey.toLowerCase()
  if (normalized.includes('commodit') || normalized.includes('metal')) return SPEC_PRESETS.commodity
  const match = Object.keys(SPEC_PRESETS).find((key) => normalized.includes(key.split('_')[0]))
  return match ? SPEC_PRESETS[match] : []
}
