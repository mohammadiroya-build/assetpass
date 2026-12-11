#!/usr/bin/env node
// Guards against interface drift: the ABI the browser ships must describe the
// same functions and events as the compiled contract artifacts.
//
// Run with `npm run check:contracts`. Exits non-zero on any mismatch, so it is
// safe to wire into CI before a deploy.

import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const contracts = ['AssetRegistry', 'AssetPassport', 'AssetMarketplace', 'AssetInsurance']

function read(path) {
  return JSON.parse(readFileSync(resolve(root, path), 'utf8'))
}

function signature(entry) {
  const inputs = (entry.inputs ?? []).map((input) => input.type).join(',')
  return `${entry.name}(${inputs})`
}

function index(abi) {
  const functions = new Set()
  const events = new Set()
  for (const entry of abi) {
    if (entry.type === 'function') functions.add(signature(entry))
    if (entry.type === 'event') events.add(signature(entry))
  }
  return { functions, events }
}

function diff(left, right) {
  return [...left].filter((item) => !right.has(item)).sort()
}

let failures = 0

for (const name of contracts) {
  const appAbi = read(`src/abi/${name}.json`)
  const artifact = read(`contracts/${name}.artifact.json`)
  const compiled = index(artifact.abi ?? artifact)
  const shipped = index(appAbi)

  const missingInApp = diff(compiled.functions, shipped.functions)
  const extraInApp = diff(shipped.functions, compiled.functions)
  const missingEvents = diff(compiled.events, shipped.events)

  if (missingInApp.length || extraInApp.length || missingEvents.length) {
    failures += 1
    console.error(`\n${name}: interface drift`)
    if (missingInApp.length) console.error('  missing in src/abi:', missingInApp.join(', '))
    if (extraInApp.length) console.error('  not in compiled contract:', extraInApp.join(', '))
    if (missingEvents.length) console.error('  missing events:', missingEvents.join(', '))
  } else {
    console.log(`${name}: ok (${shipped.functions.size} functions, ${shipped.events.size} events)`)
  }
}

const deployment = read('public/deployment.json')
for (const network of deployment.networks.filter((entry) => entry.enabled)) {
  for (const [key, value] of Object.entries(network.contracts ?? {})) {
    if (!/^0x[a-fA-F0-9]{40}$/.test(value.address ?? '')) {
      failures += 1
      console.error(`${network.key}/${key}: invalid address in deployment.json`)
    }
  }
  if (!network.contracts?.AssetRegistry?.address) {
    failures += 1
    console.error(`${network.key}: no registry address, the app cannot boot on this network`)
  }
}

if (failures > 0) {
  console.error(`\n${failures} problem(s) found.`)
  process.exit(1)
}
console.log('\nABIs, artifacts and deployment.json agree.')
