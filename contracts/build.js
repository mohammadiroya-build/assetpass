// Compiles the four contracts and writes ABI + bytecode artefacts.
// Usage: npm i solc@0.8.24 && node build.js
const fs = require('fs')
const path = require('path')
const solc = require('solc')

const NAMES = ['AssetRegistry', 'AssetPassport', 'AssetMarketplace', 'AssetInsurance']

const collect = (dir, root = dir, out = {}) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) collect(full, root, out)
    else if (entry.name.endsWith('.sol')) {
      const key = path.relative(root, full).split(path.sep).join('/')
      out[key.includes('@openzeppelin') ? key.slice(key.indexOf('@openzeppelin')) : key] = { content: fs.readFileSync(full, 'utf8') }
    }
  }
  return out
}

const sources = collect(path.join(__dirname, 'dependencies'))
for (const name of NAMES) {
  sources[`contracts/${name}.sol`] = { content: fs.readFileSync(path.join(__dirname, `${name}.sol`), 'utf8') }
}

const input = {
  language: 'Solidity',
  sources,
  settings: {
    evmVersion: 'shanghai',
    metadata: { bytecodeHash: 'ipfs' },
    optimizer: { enabled: true, runs: 200 },
    viaIR: true,
    outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object'] } },
  },
}

const output = JSON.parse(solc.compile(JSON.stringify(input)))
for (const error of output.errors ?? []) if (error.severity === 'error') throw new Error(error.formattedMessage)

for (const name of NAMES) {
  const compiled = output.contracts[`contracts/${name}.sol`][name]
  const artifact = {
    abi: compiled.abi,
    bytecode: `0x${compiled.evm.bytecode.object}`,
    deployed: `0x${compiled.evm.deployedBytecode.object}`,
  }
  fs.writeFileSync(path.join(__dirname, `${name}.artifact.json`), JSON.stringify(artifact))
  console.log(`${name}: runtime ${(compiled.evm.deployedBytecode.object.length / 2)} bytes`)
}
