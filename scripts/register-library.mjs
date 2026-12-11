#!/usr/bin/env node
/**
 * Registers Testing Library records on the live registry.
 *
 * The registry only accepts registerAsset from an account holding VERIFIER_ROLE
 * or DEFAULT_ADMIN_ROLE, so this script needs the key of such an account:
 *
 *   VERIFIER_PRIVATE_KEY=0x... node scripts/register-library.mjs gold-bullion-1kg rooftop-solar-248kwp
 *
 * Without a key it runs in dry-run mode: it reads the library, uploads nothing
 * and prints exactly what would be sent. Add --upload to push the media without
 * sending a transaction.
 */
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import process from 'node:process'
import { Contract, JsonRpcProvider, Wallet } from 'ethers'

const root = path.resolve(import.meta.dirname, '..')
const library = path.join(root, 'public', 'testing-library')

const deployment = JSON.parse(await readFile(path.join(root, 'public', 'deployment.json'), 'utf8'))
const network = deployment.networks.find((item) => item.isDefault) ?? deployment.networks[0]
const uploadBase = (process.env.UPLOAD_BASE || deployment.storage?.uploadBase || '').replace(/\/$/, '')

const args = process.argv.slice(2)
const flags = new Set(args.filter((item) => item.startsWith('--')))
const slugs = args.filter((item) => !item.startsWith('--'))

const index = JSON.parse(await readFile(path.join(library, 'index.json'), 'utf8'))
const selected = (slugs.length > 0 ? slugs : index.assets.map((item) => item.slug)).slice(0, 8)

async function put(bytes, name, kind, mime) {
  if (!uploadBase) throw new Error('UPLOAD_BASE is not configured')
  const form = new FormData()
  form.append('file', new Blob([bytes], { type: mime }), name)
  form.append('kind', kind)
  const response = await fetch(`${uploadBase}/api/upload`, { method: 'POST', body: form })
  const body = await response.json()
  if (!response.ok || !body.cid) throw new Error(body.error || `Upload failed (${response.status})`)
  return body.cid
}

async function uploadAsset(asset) {
  const files = []
  for (const image of asset.images) {
    const bytes = await readFile(path.join(library, asset.slug, image.file))
    const cid = flags.has('--upload') || process.env.VERIFIER_PRIVATE_KEY ? await put(bytes, image.file, 'image', 'image/jpeg') : `pending:${image.file}`
    files.push({ name: image.file, cid, mime: 'image/jpeg', size: bytes.length, role: image.role })
  }
  const documents = []
  for (const document of asset.documents) {
    const bytes = await readFile(path.join(library, asset.slug, document.file))
    const cid = flags.has('--upload') || process.env.VERIFIER_PRIVATE_KEY ? await put(bytes, document.file, 'document', 'application/pdf') : `pending:${document.file}`
    documents.push({
      id: document.file.replace(/\.pdf$/, ''),
      name: document.name,
      cid,
      mime: 'application/pdf',
      size: bytes.length,
      type: document.kind,
    })
  }
  const metadata = {
    schema: 'assetpass/metadata@1',
    name: asset.name,
    description: asset.description,
    reference: asset.reference,
    categoryId: asset.category.key,
    assetTypeId: asset.assetType.key,
    manufacturer: asset.manufacturer,
    model: asset.model,
    serialNumber: asset.serialNumber,
    year: asset.year,
    condition: asset.condition,
    location: { country: asset.location.country, city: asset.location.city },
    specs: asset.specs,
    inspection: asset.inspection,
    images: files,
    documents,
    createdAt: new Date().toISOString(),
  }
  const metadataCid = flags.has('--upload') || process.env.VERIFIER_PRIVATE_KEY
    ? await put(Buffer.from(JSON.stringify(metadata, null, 2)), 'metadata.json', 'metadata', 'application/json')
    : `pending:${asset.slug}/metadata.json`
  return { metadata, metadataCid }
}

const key = process.env.VERIFIER_PRIVATE_KEY || ''
if (!key) {
  console.log('Dry run. Set VERIFIER_PRIVATE_KEY to send transactions.\n')
}

const provider = key ? new JsonRpcProvider(network.rpcUrl, network.chainId) : null
const wallet = key ? new Wallet(key, provider) : null
const registry = wallet ? new Contract(network.contracts.AssetRegistry.address, network.contracts.AssetRegistry.abi, wallet) : null

if (wallet) {
  const verifier = await registry.isVerifier(await wallet.getAddress())
  const admin = await registry.hasRole('0x' + '00'.repeat(32), await wallet.getAddress())
  if (!verifier && !admin) throw new Error('This key holds neither VERIFIER_ROLE nor DEFAULT_ADMIN_ROLE')
  const balance = await provider.getBalance(await wallet.getAddress())
  console.log(`Signer ${await wallet.getAddress()} · balance ${balance.toString()}\n`)
}

let registered = 0
for (const slug of selected) {
  const asset = JSON.parse(await readFile(path.join(library, slug, 'asset.json'), 'utf8'))
  const { metadata, metadataCid } = await uploadAsset(asset)
  const digest = createHash('sha256').update(JSON.stringify(metadata)).digest('hex').slice(0, 12)
  if (!registry) {
    console.log(`[dry] ${slug} · ${asset.reference} · ${asset.category.key}/${asset.assetType.key} · ${digest}`)
    continue
  }
  process.stdout.write(`[send] ${slug} · ${asset.reference} … `)
  const tx = await registry.registerAsset(
    asset.reference,
    await wallet.getAddress(),
    asset.category.key,
    asset.assetType.key,
    metadataCid,
  )
  const receipt = await tx.wait()
  registered += 1
  console.log(`asset #${await registry.totalAssets()} · ${receipt.hash}`)
}

console.log(`\n${registry ? `Registered ${registered} asset(s).` : 'Nothing was sent.'}`)
if (network.explorerUrl) console.log(`Explorer: ${network.explorerUrl.replace(/\/$/, '')}/address/${network.contracts.AssetRegistry.address}`)
