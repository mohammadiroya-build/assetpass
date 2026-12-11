import HowItWorks from '../components/HowItWorks'
import { useEffect, useMemo, useState } from 'react'
import { Contract, ContractFactory, isAddress, keccak256, toUtf8Bytes } from 'ethers'
import { useWallet } from '../lib/wallet'
import { ABIS, readContracts } from '../lib/contracts'
import { CONTRACT_BYTECODE } from '../lib/bytecode'
import {
  addressOf,
  explorerAddress,
  explorerTx,
  loadDeployment,
  readLocalDeployment,
  saveLocalDeployment,
  type ContractKey,
  type DeploymentFile,
  type NetworkContract,
} from '../lib/deployment'
import { shortAddress } from '../lib/format'
import { currentUploadBase, uploadHealth, type StorageStatus } from '../lib/ipfs'
import { humanError } from '../lib/errors'
import { useToast } from '../lib/toast'
import { ASSET_TYPES, CATEGORIES } from '../lib/taxonomy'
import ConnectButton from '../components/ConnectButton'
import { CopyValue, Field, Notice } from '../components/ui'
import { IconCheck, IconExternal, IconPlus, IconRefresh, IconShield, IconUpload } from '../components/icons'

type StepStatus = 'idle' | 'running' | 'done' | 'error'

interface Step {
  key: string
  label: string
  detail: string
  status: StepStatus
  hash?: string
  error?: string
}

interface DeployedAddresses {
  AssetRegistry?: string
  AssetPassport?: string
  AssetMarketplace?: string
  AssetInsurance?: string
}

const MINTER_ROLE = keccak256(toUtf8Bytes('MINTER_ROLE'))
const PROGRESS_KEY = 'assetpass.deployment.progress'

const DEFAULT_CATEGORIES = CATEGORIES.map(({ id, name, description }) => ({ id, name, description }))

const DEFAULT_TYPES = ASSET_TYPES.map(({ id, name, categoryId }) => ({ id, name, categoryId }))

const BASE_STEPS: Step[] = [
  { key: 'registry', label: 'AssetRegistry', detail: 'Owns categories, asset types, verifiers and the asset ledger', status: 'idle' },
  { key: 'passport', label: 'AssetPassport', detail: 'ERC-721 passport bound to each registered asset', status: 'idle' },
  { key: 'marketplace', label: 'AssetMarketplace', detail: 'Escrow-free secondary market with a protocol fee', status: 'idle' },
  { key: 'insurance', label: 'AssetInsurance', detail: 'Policies and claims against verified assets', status: 'idle' },
  { key: 'wirePassport', label: 'Link passport', detail: 'registry.setPassport(passport)', status: 'idle' },
  { key: 'wireMarketplace', label: 'Link marketplace', detail: 'registry.setMarketplace(marketplace)', status: 'idle' },
  { key: 'minter', label: 'Grant minting rights', detail: 'passport.grantRole(MINTER_ROLE, registry)', status: 'idle' },
  { key: 'taxonomy', label: 'Publish taxonomy', detail: 'Categories and asset types required by registerAsset', status: 'idle' },
  { key: 'fee', label: 'Set market fee', detail: 'marketplace.setFee(feeBps)', status: 'idle' },
]

const SIMPLE_NETWORKS = [
  {
    key: 'ethereum-sepolia',
    name: 'Ethereum Sepolia',
    chainId: 11155111,
    rpcUrl: 'https://ethereum-sepolia-rpc.publicnode.com',
    explorerUrl: 'https://sepolia.etherscan.io',
  },
  {
    key: 'base-sepolia',
    name: 'Base Sepolia',
    chainId: 84532,
    rpcUrl: 'https://sepolia.base.org',
    explorerUrl: 'https://sepolia.basescan.org',
  },
] as const

const SIMPLE_STEPS: Step[] = [
  { key: 'registry', label: 'AssetRegistry', detail: 'The registry that owns the asset ledger', status: 'idle' },
  { key: 'passport', label: 'AssetPassport', detail: 'The passport contract for registered assets', status: 'idle' },
  { key: 'marketplace', label: 'AssetMarketplace', detail: 'The secondary market contract', status: 'idle' },
  { key: 'insurance', label: 'AssetInsurance', detail: 'The policy and claims contract', status: 'idle' },
  { key: 'wire', label: 'Connect the contracts', detail: 'Link the suite, grant minting rights and set the market fee', status: 'idle' },
]

function readProgress(): { addresses: DeployedAddresses; steps?: Step[]; savedAt?: string } | null {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export default function Deploy() {
  const { network, address, signer, provider, chainId, networkReady, connect, switchNetwork, roles } = useWallet()
  const notify = useToast()

  const [registryName, setRegistryName] = useState('AssetPass')
  const [feeRecipient, setFeeRecipient] = useState('')
  const [feeBps, setFeeBps] = useState(250)
  const [categories, setCategories] = useState(DEFAULT_CATEGORIES)
  const [types, setTypes] = useState(DEFAULT_TYPES)
  const [steps, setSteps] = useState<Step[]>(BASE_STEPS)
  const [addresses, setAddresses] = useState<DeployedAddresses>({})
  const [running, setRunning] = useState(false)
  const [fatal, setFatal] = useState<string | null>(null)
  const [applied, setApplied] = useState(false)

  const [adminAccess, setAdminAccess] = useState(false)
  const [adminChecking, setAdminChecking] = useState(true)
  const [simpleNetworkKey, setSimpleNetworkKey] = useState<string>(SIMPLE_NETWORKS[0].key)
  const [simpleSteps, setSimpleSteps] = useState<Step[]>(SIMPLE_STEPS)
  const [simpleAddresses, setSimpleAddresses] = useState<DeployedAddresses>({})
  const [simpleBusy, setSimpleBusy] = useState(false)
  const [simpleError, setSimpleError] = useState('')

  const [live, setLive] = useState<{ categories: number; types: number; assets: number } | null>(null)
  const [liveError, setLiveError] = useState<string | null>(null)
  const [bootCategory, setBootCategory] = useState({ id: 'industrial-equipment', name: 'Industrial Equipment', description: 'Machinery, tooling and production plant' })
  const [bootType, setBootType] = useState({ id: 'heavy-machinery', name: 'Heavy machinery', categoryId: 'industrial-equipment' })
  const [bootBusy, setBootBusy] = useState(false)

  const [artifact, setArtifact] = useState<{ name: string; abi: any[]; bytecode: string; contractName: string; compiler: string } | null>(null)
  const [artifactError, setArtifactError] = useState('')
  const [artifactSlot, setArtifactSlot] = useState<ContractKey>('AssetRegistry')
  const [ctorArgs, setCtorArgs] = useState('[]')
  const [artifactBusy, setArtifactBusy] = useState(false)
  const [artifactResult, setArtifactResult] = useState<{ address: string; hash?: string; gas?: string } | null>(null)

  const [imports, setImports] = useState<Record<ContractKey, string>>({
    AssetRegistry: '',
    AssetPassport: '',
    AssetMarketplace: '',
    AssetInsurance: '',
  })
  const [importStatus, setImportStatus] = useState<Record<string, 'idle' | 'checking' | 'ok' | 'empty' | 'invalid'>>({})
  const [importBusy, setImportBusy] = useState(false)
  const [storage, setStorage] = useState<StorageStatus | null>(null)
  const [storageBusy, setStorageBusy] = useState(false)

  const currentRegistry = network ? addressOf(network, 'AssetRegistry') : null
  const local = readLocalDeployment()
  const chainMatches = Boolean(network && chainId === network.chainId)

  const simpleNetwork = SIMPLE_NETWORKS.find((item) => item.key === simpleNetworkKey) ?? SIMPLE_NETWORKS[0]
  const simpleChainMatches = chainId === simpleNetwork.chainId

  useEffect(() => {
    const progress = readProgress()
    if (progress?.addresses && Object.keys(progress.addresses).length > 0) {
      setAddresses(progress.addresses)
      if (progress.steps) setSteps(progress.steps)
    }
  }, [])

  useEffect(() => {
    if (!feeRecipient && address) setFeeRecipient(address)
  }, [address, feeRecipient])

  useEffect(() => {
    let alive = true
    if (!address || !network) {
      setAdminAccess(false)
      setAdminChecking(false)
      return
    }
    setAdminChecking(true)
    const registry = readContracts(network).registry
    if (!registry) {
      setAdminAccess(roles.admin)
      setAdminChecking(false)
      return
    }
    registry
      .ADMIN_ROLE()
      .then((role: string) => registry.hasRole(role, address))
      .then((result: boolean) => {
        if (alive) {
          setAdminAccess(Boolean(result))
          setAdminChecking(false)
        }
      })
      .catch(() => {
        if (alive) {
          setAdminAccess(roles.admin)
          setAdminChecking(false)
        }
      })
    return () => {
      alive = false
    }
  }, [address, network, roles.admin])

  useEffect(() => {
    if (Object.keys(addresses).length === 0) return
    setImports((prev) => {
      const next = { ...prev }
      for (const key of Object.keys(prev) as ContractKey[]) {
        if (!next[key] && addresses[key]) next[key] = addresses[key]!
      }
      return next
    })
  }, [addresses])

  const checkStorage = () => {
    setStorageBusy(true)
    uploadHealth()
      .then(setStorage)
      .finally(() => setStorageBusy(false))
  }

  useEffect(() => {
    checkStorage()
  }, [])

  useEffect(() => {
    if (!network) return
    const contracts = readContracts(network)
    if (!contracts.registry) return
    let cancelled = false
    setLiveError(null)
    Promise.all([
      contracts.registry.totalCategories(),
      contracts.registry.totalAssetTypes(),
      contracts.registry.totalAssets(),
    ])
      .then(([c, t, a]) => {
        if (!cancelled) setLive({ categories: Number(c), types: Number(t), assets: Number(a) })
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setLive(null)
        setLiveError(humanError(error))
      })
    return () => {
      cancelled = true
    }
  }, [network, running])

  const explorer = network?.explorerUrl?.replace(/\/$/, '') ?? ''

  const patchStep = (key: string, patch: Partial<Step>) => {
    setSteps((prev) => prev.map((step) => (step.key === key ? { ...step, ...patch } : step)))
  }

  const persist = (nextAddresses: DeployedAddresses, nextSteps: Step[]) => {
    localStorage.setItem(
      PROGRESS_KEY,
      JSON.stringify({ addresses: nextAddresses, steps: nextSteps, savedAt: new Date().toISOString() }),
    )
  }

  const buildFile = async (deployed: DeployedAddresses): Promise<DeploymentFile> => {
    const file = await loadDeployment()
    const stamp = new Date().toISOString()
    const contracts: Record<string, NetworkContract> = {}
    for (const [key, value] of Object.entries(deployed)) {
      if (!value) continue
      contracts[key] = {
        address: value,
        verified: false,
        explorerUrl: explorer ? `${explorer}/address/${value}` : undefined,
      }
    }
    return {
      ...file,
      generatedAt: stamp,
      networks: file.networks.map((item) =>
        item.key === network?.key
          ? {
              ...item,
              deployedAt: stamp,
              deployer: address ?? (item as any).deployer,
              verificationStatus: 'unverified',
              contracts: { ...item.contracts, ...contracts },
              transactions: steps.filter((step) => step.hash).map((step) => ({ hash: step.hash, label: step.label })),
              history: [{ at: stamp, action: 'Contracts deployed and wired', detail: `${categories.length} categories · ${types.length} asset types`, actor: address ?? '' }],
            }
          : item,
      ),
    }
  }

  const downloadFile = async (deployed: DeployedAddresses) => {
    const file = await buildFile(deployed)
    const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'deployment.json'
    link.click()
    URL.revokeObjectURL(url)
  }

  const applyLocally = async (deployed: DeployedAddresses) => {
    if (!network) return
    const contracts: Record<string, NetworkContract> = {}
    for (const [key, value] of Object.entries(deployed)) {
      if (!value) continue
      contracts[key] = { address: value, explorerUrl: explorer ? `${explorer}/address/${value}` : undefined }
    }
    saveLocalDeployment({ networkKey: network.key, savedAt: new Date().toISOString(), contracts })
    setApplied(true)
    notify({ title: 'Deployment applied', body: 'Reload the app to use the new addresses everywhere', tone: 'success' })
  }

  const resetDeployment = () => {
    localStorage.removeItem('assetpass.deployment.local')
    localStorage.removeItem(PROGRESS_KEY)
    setAddresses({})
    setSteps(BASE_STEPS)
    setApplied(false)
    notify({ title: 'Local deployment cleared', body: 'The app falls back to the bundled deployment.json', tone: 'info' })
  }

  const patchSimpleStep = (key: string, patch: Partial<Step>) => {
    setSimpleSteps((prev) => prev.map((step) => (step.key === key ? { ...step, ...patch } : step)))
  }

  const switchSimpleNetwork = async () => {
    if (!provider) {
      setSimpleError('Connect a wallet first')
      return
    }
    setSimpleError('')
    const params = {
      chainId: `0x${simpleNetwork.chainId.toString(16)}`,
      chainName: simpleNetwork.name,
      nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
      rpcUrls: [simpleNetwork.rpcUrl],
      blockExplorerUrls: [simpleNetwork.explorerUrl],
    }
    try {
      await provider.send('wallet_switchEthereumChain', [{ chainId: params.chainId }])
    } catch (error: any) {
      if (error?.code === 4902 || error?.code === -32603 || /Unrecognized chain/i.test(error?.message ?? '')) {
        try {
          await provider.send('wallet_addEthereumChain', [params])
        } catch (addError: any) {
          setSimpleError(humanError(addError))
        }
      } else {
        setSimpleError(humanError(error))
      }
    }
  }

  const deploySimpleSuite = async () => {
    if (!signer || !address) {
      setSimpleError('Connect the administrator wallet first')
      return
    }
    if (!simpleChainMatches) {
      setSimpleError(`Switch the wallet to ${simpleNetwork.name} first`)
      return
    }
    setSimpleBusy(true)
    setSimpleError('')
    setSimpleAddresses({})
    setSimpleSteps(SIMPLE_STEPS)
    const deployed: DeployedAddresses = {}

    const factory = (key: ContractKey) => new ContractFactory(ABIS[key] as any, (CONTRACT_BYTECODE as any)[key], signer)

    const runSimpleStep = async (key: string, action: () => Promise<string | undefined>) => {
      patchSimpleStep(key, { status: 'running', error: undefined })
      try {
        const hash = await action()
        patchSimpleStep(key, { status: 'done', hash })
        return hash
      } catch (error) {
        const message = humanError(error)
        patchSimpleStep(key, { status: 'error', error: message })
        throw new Error(message)
      }
    }

    const deploy = async (key: ContractKey, args: unknown[]) => {
      const contract = await factory(key).deploy(...args)
      await contract.waitForDeployment()
      const receipt = await contract.deploymentTransaction()?.wait()
      const nextAddress = await contract.getAddress()
      deployed[key] = nextAddress
      setSimpleAddresses({ ...deployed })
      return receipt?.hash
    }

    try {
      const recipient = feeRecipient.trim() || address
      if (!isAddress(recipient)) throw new Error('The marketplace fee recipient is not a valid address')

      await runSimpleStep('registry', () => deploy('AssetRegistry', [registryName.trim() || 'AssetPass']))
      if (!deployed.AssetRegistry) throw new Error('The registry did not return an address')

      await runSimpleStep('passport', () => deploy('AssetPassport', [address, deployed.AssetRegistry]))
      if (!deployed.AssetPassport) throw new Error('The passport did not return an address')

      await runSimpleStep('marketplace', () =>
        deploy('AssetMarketplace', [address, deployed.AssetRegistry, deployed.AssetPassport, recipient]),
      )
      if (!deployed.AssetMarketplace) throw new Error('The marketplace did not return an address')

      await runSimpleStep('insurance', () => deploy('AssetInsurance', [address, deployed.AssetRegistry]))
      if (!deployed.AssetInsurance) throw new Error('The insurance contract did not return an address')

      await runSimpleStep('wire', async () => {
        const registry = new Contract(deployed.AssetRegistry!, ABIS.AssetRegistry as any, signer)
        const passport = new Contract(deployed.AssetPassport!, ABIS.AssetPassport as any, signer)
        const marketplace = new Contract(deployed.AssetMarketplace!, ABIS.AssetMarketplace as any, signer)
        await (await registry.setPassport(deployed.AssetPassport!)).wait()
        await (await registry.setMarketplace(deployed.AssetMarketplace!)).wait()
        await (await passport.grantRole(MINTER_ROLE, deployed.AssetRegistry!)).wait()
        const fee = await marketplace.setFee(Math.max(0, Math.min(1000, Math.round(feeBps))))
        const receipt = await fee.wait()
        return receipt?.hash
      })

      notify({ title: 'Deployment complete', body: `${simpleNetwork.name} has the full contract suite`, tone: 'success' })
    } catch (error) {
      setSimpleError(humanError(error))
    } finally {
      setSimpleBusy(false)
    }
  }

  const runStep = async (key: string, action: () => Promise<string | void>) => {
    patchStep(key, { status: 'running', error: undefined })
    try {
      const hash = await action()
      patchStep(key, { status: 'done', hash: typeof hash === 'string' ? hash : undefined })
      return hash
    } catch (error) {
      const message = humanError(error)
      patchStep(key, { status: 'error', error: message })
      throw new Error(message)
    }
  }

  const deploySuite = async () => {
    if (!signer || !network || !address) return
    setRunning(true)
    setFatal(null)
    setApplied(false)
    const deployed: DeployedAddresses = { ...addresses }
    const snapshot = () => steps

    const factory = (key: ContractKey) => new ContractFactory(ABIS[key] as any, (CONTRACT_BYTECODE as any)[key], signer)

    const deploy = async (key: ContractKey, args: unknown[]) => {
      const contract = await factory(key).deploy(...args)
      await contract.waitForDeployment()
      const receipt = await contract.deploymentTransaction()?.wait()
      const addr = await contract.getAddress()
      deployed[key] = addr
      setAddresses({ ...deployed })
      return { address: addr, hash: receipt?.hash }
    }

    try {
      await runStep('registry', async () => {
        const result = await deploy('AssetRegistry', [registryName.trim() || 'AssetPass'])
        return result.hash
      })
      if (!deployed.AssetRegistry) throw new Error('Registry deployment did not return an address')

      await runStep('passport', async () => {
        const result = await deploy('AssetPassport', [address, deployed.AssetRegistry])
        return result.hash
      })
      if (!deployed.AssetPassport) throw new Error('Passport deployment did not return an address')

      await runStep('marketplace', async () => {
        const result = await deploy('AssetMarketplace', [
          address,
          deployed.AssetRegistry,
          deployed.AssetPassport,
          feeRecipient || address,
        ])
        return result.hash
      })
      if (!deployed.AssetMarketplace) throw new Error('Marketplace deployment did not return an address')

      await runStep('insurance', async () => {
        const result = await deploy('AssetInsurance', [address, deployed.AssetRegistry])
        return result.hash
      })

      const registryContract = new Contract(deployed.AssetRegistry, ABIS.AssetRegistry as any, signer)
      const passportContract = new Contract(deployed.AssetPassport, ABIS.AssetPassport as any, signer)
      const marketplaceContract = new Contract(deployed.AssetMarketplace, ABIS.AssetMarketplace as any, signer)

      await runStep('wirePassport', async () => {
        const tx = await registryContract.setPassport(deployed.AssetPassport)
        const receipt = await tx.wait()
        return receipt?.hash
      })

      await runStep('wireMarketplace', async () => {
        const tx = await registryContract.setMarketplace(deployed.AssetMarketplace)
        const receipt = await tx.wait()
        return receipt?.hash
      })

      await runStep('minter', async () => {
        const tx = await passportContract.grantRole(MINTER_ROLE, deployed.AssetRegistry)
        const receipt = await tx.wait()
        return receipt?.hash
      })

      await runStep('taxonomy', async () => {
        for (const category of categories) {
          if (!category.id.trim() || !category.name.trim()) continue
          const tx = await registryContract.addCategory(category.id.trim(), category.name.trim(), category.description ?? '')
          await tx.wait()
        }
        for (const type of types) {
          if (!type.id.trim() || !type.name.trim() || !type.categoryId.trim()) continue
          const tx = await registryContract.addAssetType(type.id.trim(), type.name.trim(), type.categoryId.trim())
          await tx.wait()
        }
        return undefined
      })

      await runStep('fee', async () => {
        const tx = await marketplaceContract.setFee(Math.max(0, Math.min(1000, Math.round(feeBps))))
        const receipt = await tx.wait()
        return receipt?.hash
      })

      persist(deployed, steps)
      notify({ title: 'Deployment complete', body: 'Apply the new addresses to this browser or download deployment.json', tone: 'success' })
      void snapshot
    } catch (error) {
      setFatal(humanError(error))
      persist(deployed, steps)
    } finally {
      setRunning(false)
    }
  }

  const resumeHint = useMemo(() => {
    const done = steps.filter((step) => step.status === 'done').length
    if (done === 0) return null
    if (done === steps.length) return 'All deployment steps finished on this browser'
    return `${done} of ${steps.length} steps finished. Re-running starts a fresh suite`
  }, [steps])

  const bootstrapExisting = async () => {
    if (!signer || !network) return
    setBootBusy(true)
    try {
      const registry = new Contract(addressOf(network, 'AssetRegistry')!, ABIS.AssetRegistry as any, signer)
      if (bootCategory.id.trim()) {
        const tx = await registry.addCategory(bootCategory.id.trim(), bootCategory.name.trim(), bootCategory.description ?? '')
        await tx.wait()
      }
      if (bootType.id.trim()) {
        const tx = await registry.addAssetType(bootType.id.trim(), bootType.name.trim(), bootType.categoryId.trim())
        await tx.wait()
      }
      notify({ title: 'Taxonomy published', body: 'Registration is unlocked for administrators and verifiers on this registry', tone: 'success' })
      const contracts = readContracts(network)
      if (contracts.registry) {
        const [c, t, a] = await Promise.all([
          contracts.registry.totalCategories(),
          contracts.registry.totalAssetTypes(),
          contracts.registry.totalAssets(),
        ])
        setLive({ categories: Number(c), types: Number(t), assets: Number(a) })
      }
    } catch (error) {
      notify({ title: 'Could not publish taxonomy', body: humanError(error), tone: 'error' })
    } finally {
      setBootBusy(false)
    }
  }


  const readArtifact = async (file: File) => {
    setArtifactError('')
    setArtifactResult(null)
    try {
      const raw = JSON.parse(await file.text())
      const abi = Array.isArray(raw.abi) ? raw.abi : null
      const bytecode: string =
        typeof raw.bytecode === 'string'
          ? raw.bytecode
          : typeof raw.bytecode?.object === 'string'
            ? raw.bytecode.object.startsWith('0x')
              ? raw.bytecode.object
              : `0x${raw.bytecode.object}`
            : typeof raw.evm?.bytecode?.object === 'string'
              ? `0x${raw.evm.bytecode.object}`
              : ''
      if (!abi) throw new Error('The artifact has no abi array')
      if (!bytecode || bytecode === '0x') throw new Error('The artifact has no deployment bytecode')
      const constructor = abi.find((item: any) => item.type === 'constructor')
      setArtifact({
        name: file.name,
        abi,
        bytecode,
        contractName: raw.contractName ?? file.name.replace(/\.json$/i, ''),
        compiler: raw.metadata?.compiler?.version ?? raw.compiler ?? 'see artifact',
      })
      setCtorArgs(constructor?.inputs?.length ? `[${constructor.inputs.map(() => '""').join(', ')}]` : '[]')
    } catch (error) {
      setArtifact(null)
      setArtifactError(humanError(error))
    }
  }

  const deployArtifact = async () => {
    if (!signer || !artifact) return
    setArtifactError('')
    setArtifactBusy(true)
    setArtifactResult(null)
    try {
      let args: unknown[] = []
      try {
        const parsed = JSON.parse(ctorArgs || '[]')
        if (!Array.isArray(parsed)) throw new Error('Constructor arguments must be a JSON array')
        args = parsed
      } catch (error) {
        throw new Error(`Constructor arguments: ${humanError(error)}`)
      }
      const factory = new ContractFactory(artifact.abi as any, artifact.bytecode, signer)
      const contract = await factory.deploy(...(args as any[]))
      const tx = contract.deploymentTransaction()
      const receipt = await tx?.wait()
      const deployedAddress = await contract.getAddress()
      setArtifactResult({
        address: deployedAddress,
        hash: receipt?.hash ?? tx?.hash,
        gas: receipt?.gasUsed?.toString(),
      })
      setAddresses((prev) => ({ ...prev, [artifactSlot]: deployedAddress }))
      setImports((prev) => ({ ...prev, [artifactSlot]: deployedAddress }))
      setSteps((prev) => {
        const next = prev.map((step) =>
          step.key === artifactSlot ? { ...step, status: 'done' as StepStatus, hash: receipt?.hash ?? tx?.hash } : step,
        )
        persist({ ...addresses, [artifactSlot]: deployedAddress }, next)
        return next
      })
      notify({ title: 'Contract deployed', body: `${artifactSlot} is live at ${shortAddress(deployedAddress)}`, tone: 'success' })
    } catch (error) {
      setArtifactError(humanError(error))
    } finally {
      setArtifactBusy(false)
    }
  }

  const verifyImports = async () => {
    setImportBusy(true)
    const next: Record<string, 'idle' | 'checking' | 'ok' | 'empty' | 'invalid'> = {}
    try {
      for (const key of Object.keys(imports) as ContractKey[]) {
        const value = imports[key].trim()
        if (!value) {
          next[key] = 'idle'
          continue
        }
        if (!isAddress(value)) {
          next[key] = 'invalid'
          continue
        }
        if (!provider) {
          next[key] = 'ok'
          continue
        }
        try {
          const code = await provider.getCode(value)
          next[key] = code && code !== '0x' ? 'ok' : 'empty'
        } catch {
          next[key] = 'idle'
        }
      }
      setImportStatus(next)
    } finally {
      setImportBusy(false)
    }
  }

  const importReady = (Object.keys(imports) as ContractKey[]).filter((key) => isAddress(imports[key].trim()))

  const applyImports = async () => {
    if (!network) return
    const deployed: DeployedAddresses = {}
    for (const key of importReady) deployed[key] = imports[key].trim()
    if (Object.keys(deployed).length === 0) {
      notify({ title: 'Nothing to import', body: 'Paste at least one contract address', tone: 'error' })
      return
    }
    setAddresses((prev) => ({ ...prev, ...deployed }))
    persist({ ...addresses, ...deployed }, steps)
    await applyLocally({ ...addresses, ...deployed })
    await downloadFile({ ...addresses, ...deployed })
  }

  if (!address || (!roles.admin && !adminAccess)) {
    return (
      <div className="page stack" style={{ gap: 18 }}>
        <header className="page-head">
          <div>
            <p className="eyebrow">Deployment</p>
            <h1>{address && adminChecking ? 'Checking administrator access' : 'Administrator access'}</h1>
            <p className="muted">This workspace is reserved for the registry administrator</p>
          </div>
          <ConnectButton />
        </header>
        <Notice tone={address && adminChecking ? 'neutral' : 'warn'}>
          {!address
            ? 'Connect the wallet that deployed the registry to open this page'
            : adminChecking
              ? 'Confirming the role held by the connected wallet'
              : 'The connected wallet does not hold the administrator role on this registry'}
        </Notice>
      </div>
    )
  }

  return (
    <div className="page deploy-page">
      <div className="page-head">
        <div>
          <div className="eyebrow">Deployment console</div>
          <h1>Deploy the AssetPass suite</h1>
          <p className="lede">
            Deploy a fresh registry, passport, marketplace and insurance contract from your own wallet, then publish
            the taxonomy that unlocks asset registration. No private key ever leaves your wallet
          </p>
        </div>
      </div>

      <HowItWorks
        items={[
          'Connect the administrator wallet',
          'Deploy each contract in order',
          'Publish the taxonomy to start registering assets',
          'Use the Sepolia panel for a standalone suite on testnets',
        ]}
      />

      <Notice tone="warn">
        Deploying the app suite costs gas on {network?.name ?? 'the selected network'}. The wallet that deploys becomes the registry
        administrator and can publish categories, enrol verifiers and pause the protocol
      </Notice>

      <section className="card">
        <div className="card-head">
          <div>
            <h2>Deploy on Ethereum Sepolia or Base Sepolia</h2>
            <p className="small faint">
              Deploy the four contracts and connect them in one action, without adding either network to the app or
              changing the active registry
            </p>
          </div>
        </div>

        <div className="grid-2" style={{ gap: 16, marginTop: 12 }}>
          <Field label="Deploy network" hint="Only for this deployment">
            <select
              value={simpleNetworkKey}
              disabled={simpleBusy}
              onChange={(event) => {
                setSimpleNetworkKey(event.target.value)
                setSimpleAddresses({})
                setSimpleSteps(SIMPLE_STEPS)
                setSimpleError('')
              }}
            >
              {SIMPLE_NETWORKS.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Wallet network" hint="ETH for gas">
            <input
              readOnly
              value={simpleChainMatches ? `Ready on ${simpleNetwork.name}` : chainId ? `Connected on chain ${chainId}` : 'No network yet'}
            />
          </Field>
        </div>

        <Notice tone="neutral">
          The deployer wallet becomes the administrator of the new contracts and gas is paid in ETH on the selected network
        </Notice>

        {simpleError ? <Notice tone="error">{simpleError}</Notice> : null}

        <div className="flex wrap" style={{ gap: 10, marginTop: 14 }}>
          {simpleChainMatches ? (
            <button type="button" className="btn btn-primary" onClick={deploySimpleSuite} disabled={simpleBusy || !signer}>
              {simpleBusy ? <span className="spinner" /> : null} {simpleBusy ? 'Deploying' : 'Deploy contracts'}
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={switchSimpleNetwork} disabled={!provider}>
              Switch to {simpleNetwork.name}
            </button>
          )}
          <span className="small faint">Four contracts, one connected suite</span>
        </div>

        {simpleSteps.some((step) => step.status !== 'idle') ? (
          <div className="deploy-steps" style={{ marginTop: 16 }}>
            {simpleSteps.map((step) => (
              <div className={`deploy-step ${step.status}`} key={step.key}>
                <span className="deploy-step-mark" aria-hidden="true">
                  {step.status === 'done' ? <IconCheck size={13} /> : step.status === 'error' ? '!' : step.status === 'running' ? '·' : ''}
                </span>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="strong small">{step.label}</div>
                  <div className="small faint">{step.detail}</div>
                  {step.error ? <div className="small" style={{ color: 'var(--danger)' }}>{step.error}</div> : null}
                </div>
                {step.hash ? (
                  <a
                    className="small mono link"
                    href={`${simpleNetwork.explorerUrl}/tx/${step.hash}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {shortAddress(step.hash)} <IconExternal size={12} />
                  </a>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}

        {Object.keys(simpleAddresses).length > 0 ? (
          <div className="rows" style={{ marginTop: 16 }}>
            {(Object.keys(simpleAddresses) as ContractKey[]).map((key) =>
              simpleAddresses[key] ? (
                <div className="row" key={key}>
                  <div style={{ minWidth: 0 }}>
                    <div className="strong small">{key}</div>
                    <div className="small faint mono">{simpleAddresses[key]}</div>
                  </div>
                  <div className="flex wrap" style={{ gap: 8 }}>
                    <CopyValue value={simpleAddresses[key]!} display="Copy" mono={false} truncate={false} />
                    <a
                      className="btn btn-sm btn-ghost"
                      href={`${simpleNetwork.explorerUrl}/address/${simpleAddresses[key]}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Explorer <IconExternal size={12} />
                    </a>
                  </div>
                </div>
              ) : null,
            )}
          </div>
        ) : null}
      </section>

      {!network ? <Notice tone="neutral">Loading network configuration…</Notice> : null}

      {networkReady && !address ? (
        <div className="card">
          <h2>Connect a wallet</h2>
          <p className="small faint">
            The deployer address receives `DEFAULT_ADMIN_ROLE` on all four contracts and is the marketplace fee
            recipient unless you change it below
          </p>
          <button type="button" className="btn btn-primary" onClick={() => connect()} disabled={!network}>
            Connect wallet
          </button>
        </div>
      ) : null}

      {address && !chainMatches ? (
        <div className="card">
          <h2>Wrong network</h2>
          <p className="small faint">
            Your wallet is on chain {chainId ?? 'unknown'}; the app is configured for {network?.name} (chain{' '}
            {network?.chainId}). Switch before deploying.
          </p>
          <button type="button" className="btn btn-primary" onClick={() => switchNetwork()}>
            Switch to {network?.name}
          </button>
        </div>
      ) : null}

      {address && chainMatches ? (
        <>
          <section className="card">
            <div className="card-head">
              <div>
                <h2>Deployment settings</h2>
                <p className="small faint">Applies to the new suite only. Existing contracts are untouched</p>
              </div>
                          </div>

            <div className="grid-2" style={{ gap: 16 }}>
              <Field label="Registry name" hint="Stored on chain as registryName()">
                <input value={registryName} onChange={(event) => setRegistryName(event.target.value)} placeholder="AssetPass" />
              </Field>
              <Field label="Marketplace fee recipient" hint="Defaults to the deployer address">
                <input value={feeRecipient} onChange={(event) => setFeeRecipient(event.target.value)} placeholder={address} className="mono" />
              </Field>
              <Field label="Marketplace fee" hint="Basis points taken from each sale. 250 = 2.5%">
                <input
                  type="number"
                  min={0}
                  max={1000}
                  value={feeBps}
                  onChange={(event) => setFeeBps(Number(event.target.value))}
                />
              </Field>
              <Field label="Deployer" hint="Becomes administrator of all four contracts">
                <input value={address} readOnly className="mono" />
              </Field>
            </div>

            <div className="deploy-taxonomy">
              <div>
                <h3>Categories</h3>
                {categories.map((category, index) => (
                  <div className="deploy-row cat" key={`cat-${index}`}>
                    <input
                      value={category.id}
                      onChange={(event) => {
                        const next = [...categories]
                        next[index] = { ...category, id: event.target.value }
                        setCategories(next)
                      }}
                      placeholder="slug"
                      className="mono"
                    />
                    <input
                      value={category.name}
                      onChange={(event) => {
                        const next = [...categories]
                        next[index] = { ...category, name: event.target.value }
                        setCategories(next)
                      }}
                      placeholder="Display name"
                    />
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => setCategories(categories.filter((_, i) => i !== index))}
                      aria-label="Remove category"
                    >
                      Remove
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setCategories([...categories, { id: '', name: '', description: '' }])}
                >
                  <IconPlus size={14} /> Add category
                </button>
              </div>

              <div>
                <h3>Asset types</h3>
                {types.map((type, index) => (
                  <div className="deploy-row type" key={`type-${index}`}>
                    <input
                      value={type.id}
                      onChange={(event) => {
                        const next = [...types]
                        next[index] = { ...type, id: event.target.value }
                        setTypes(next)
                      }}
                      placeholder="slug"
                      className="mono"
                    />
                    <input
                      value={type.name}
                      onChange={(event) => {
                        const next = [...types]
                        next[index] = { ...type, name: event.target.value }
                        setTypes(next)
                      }}
                      placeholder="Display name"
                    />
                    <select
                      value={type.categoryId}
                      onChange={(event) => {
                        const next = [...types]
                        next[index] = { ...type, categoryId: event.target.value }
                        setTypes(next)
                      }}
                    >
                      {categories.map((category) => (
                        <option key={category.id} value={category.id}>
                          {category.name || category.id || 'Category'}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => setTypes(types.filter((_, i) => i !== index))}
                      aria-label="Remove asset type"
                    >
                      Remove
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setTypes([...types, { id: '', name: '', categoryId: categories[0]?.id ?? '' }])}
                >
                  <IconPlus size={14} /> Add asset type
                </button>
              </div>
            </div>

            <div className="flex wrap" style={{ gap: 10, marginTop: 18 }}>
              <button type="button" className="btn btn-primary" onClick={deploySuite} disabled={running || !signer}>
                {running ? 'Deploying…' : 'Deploy suite'}
              </button>
              {resumeHint ? <span className="small faint">{resumeHint}</span> : null}
            </div>
            {fatal ? <Notice tone="error">{fatal}</Notice> : null}
          </section>

          <section className="card">
            <div className="card-head">
              <div>
                <h2>Progress</h2>
                <p className="small faint">Each transaction is confirmed before the next one is sent</p>
              </div>
            </div>
            <div className="deploy-steps">
              {steps.map((step) => (
                <div className={`deploy-step ${step.status}`} key={step.key}>
                  <span className="deploy-step-mark" aria-hidden="true">
                    {step.status === 'done' ? <IconCheck size={13} /> : step.status === 'error' ? '!' : step.status === 'running' ? '·' : ''}
                  </span>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="strong small">{step.label}</div>
                    <div className="small faint">{step.detail}</div>
                    {step.error ? <div className="small" style={{ color: 'var(--danger)' }}>{step.error}</div> : null}
                  </div>
                  {step.hash && explorer ? (
                    <a className="small mono link" href={explorerTx(network!, step.hash)} target="_blank" rel="noreferrer">
                      {shortAddress(step.hash)} <IconExternal size={12} />
                    </a>
                  ) : null}
                </div>
              ))}
            </div>
          </section>

          {Object.keys(addresses).length > 0 ? (
            <section className="card">
              <div className="card-head">
                <div>
                  <h2>Deployed addresses</h2>
                  <p className="small faint">Apply them here, then send the same addresses back so the hosted build is updated</p>
                </div>
              </div>
              <div className="rows">
                {(Object.keys(addresses) as ContractKey[]).map((key) =>
                  addresses[key] ? (
                    <div className="row" key={key}>
                      <div style={{ minWidth: 0 }}>
                        <div className="strong small">{key}</div>
                        <div className="small faint mono">{addresses[key]}</div>
                      </div>
                      <div className="flex wrap" style={{ gap: 8 }}>
                        <CopyValue value={addresses[key]!} display="Copy" mono={false} truncate={false} />
                        {explorer ? (
                          <a className="btn btn-sm btn-ghost" href={explorerAddress(network!, addresses[key]!)} target="_blank" rel="noreferrer">
                            Explorer <IconExternal size={12} />
                          </a>
                        ) : null}
                      </div>
                    </div>
                  ) : null,
                )}
              </div>

              <div className="flex wrap" style={{ gap: 10, marginTop: 16 }}>
                <button type="button" className="btn btn-primary" onClick={() => applyLocally(addresses)} disabled={!network}>
                  Use these contracts in this browser
                </button>
                <button type="button" className="btn" onClick={() => downloadFile(addresses)}>
                  Download deployment.json
                </button>
                <button type="button" className="btn btn-ghost" onClick={resetDeployment}>
                  <IconRefresh size={14} /> Reset
                </button>
              </div>
              {applied ? (
                <Notice tone="ok">
                  Applied. Reload the page to browse the new registry. The bundled deployment.json is unchanged until it
                  is replaced on the server
                  <div style={{ marginTop: 8 }}>
                    <button type="button" className="btn btn-sm" onClick={() => window.location.reload()}>
                      Reload app
                    </button>
                  </div>
                </Notice>
              ) : null}
            </section>
          ) : null}

          <section className="card">
            <div className="card-head">
              <div>
                <h2>Verification</h2>
                <p className="small faint">
                  The bytecode shipped here is compiled from the same sources as the reference deployment
                  (solc 0.8.24, optimiser 200 runs, viaIR, metadata hash off), so verification is a deterministic
                  match once the constructor arguments are supplied
                </p>
              </div>
            </div>
            <ol className="deploy-verify">
              <li>
                Open the contract on the explorer and choose <strong>Verify &amp; publish</strong>
              </li>
              <li>
                Pick <strong>Solidity (Standard-JSON-Input)</strong>, compiler <strong>v0.8.24+commit.e11b9ed9</strong>
              </li>
              <li>
                Upload the standard JSON input below. Contract paths: <code>contracts/AssetRegistry.sol:AssetRegistry</code>,{' '}
                <code>contracts/AssetPassport.sol:AssetPassport</code>, <code>contracts/AssetMarketplace.sol:AssetMarketplace</code>,{' '}
                <code>contracts/AssetInsurance.sol:AssetInsurance</code>
              </li>
              <li>
                Paste the constructor arguments for the contract you are verifying (the console lists them under
                “Constructor arguments” once deployment finishes)
              </li>
            </ol>
            <div className="flex wrap" style={{ gap: 10 }}>
              <a className="btn btn-sm" href="/verify/standard-json-input.json" download>
                Download standard JSON input
              </a>
              <a className="btn btn-sm" href="/verify/compiler.json" download>
                Download compiler settings
              </a>
              {currentRegistry && explorer ? (
                <a className="btn btn-sm btn-ghost" href={`${explorer}/address/${currentRegistry}`} target="_blank" rel="noreferrer">
                  Registry on explorer <IconExternal size={12} />
                </a>
              ) : null}
            </div>

            {addresses.AssetRegistry ? (
              <div className="deploy-ctor">
                <h3>Constructor arguments</h3>
                {addresses.AssetRegistry ? (
                  <div className="small mono">
                    AssetRegistry(string) → {JSON.stringify([registryName.trim() || 'AssetPass'])}
                  </div>
                ) : null}
                {addresses.AssetPassport ? (
                  <div className="small mono">
                    AssetPassport(address admin, address registry) → {JSON.stringify([address, addresses.AssetRegistry])}
                  </div>
                ) : null}
                {addresses.AssetMarketplace ? (
                  <div className="small mono">
                    AssetMarketplace(address admin, address registry, address passport, address feeRecipient) →{' '}
                    {JSON.stringify([address, addresses.AssetRegistry, addresses.AssetPassport, feeRecipient || address])}
                  </div>
                ) : null}
                {addresses.AssetInsurance ? (
                  <div className="small mono">
                    AssetInsurance(address admin, address registry) → {JSON.stringify([address, addresses.AssetRegistry])}
                  </div>
                ) : null}
              </div>
            ) : null}
          </section>

          <section className="card">
            <div className="card-head">
              <div>
                <h2>Deploy a contract from an artifact</h2>
                <p className="small faint">
                  Upload a compiled artifact (abi + bytecode) when a contract has changed and the bundled bytecode is
                  older than the source. The deployed address is written into the deployment file below, so the config
                  and the verification steps stay identical to the four bundled contracts
                </p>
              </div>
            </div>

            <div className="grid-2" style={{ gap: 16 }}>
              <Field label="Artifact file" hint="Hardhat or Foundry JSON with abi and bytecode">
                <input
                  type="file"
                  accept="application/json,.json"
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    if (file) void readArtifact(file)
                  }}
                />
              </Field>
              <Field label="Contract slot" hint="Which address in the configuration this deployment replaces">
                <select value={artifactSlot} onChange={(event) => setArtifactSlot(event.target.value as ContractKey)}>
                  <option value="AssetRegistry">AssetRegistry</option>
                  <option value="AssetPassport">AssetPassport</option>
                  <option value="AssetMarketplace">AssetMarketplace</option>
                  <option value="AssetInsurance">AssetInsurance</option>
                </select>
              </Field>
            </div>

            {artifact ? (
              <div className="deploy-ctor">
                <div className="small">
                  <strong>{artifact.contractName}</strong> · {artifact.name} · compiler {artifact.compiler}
                </div>
                <div className="small faint">
                  {artifact.abi.filter((item: any) => item.type === 'function').length} functions ·{' '}
                  {(artifact.bytecode.length - 2) / 2} bytes of bytecode
                </div>
              </div>
            ) : null}

            <Field label="Constructor arguments" hint="JSON array, in declaration order. Leave [] when there are none">
              <textarea rows={3} className="mono" value={ctorArgs} onChange={(event) => setCtorArgs(event.target.value)} />
            </Field>

            {artifactError ? <Notice tone="error">{artifactError}</Notice> : null}

            <div className="flex wrap" style={{ gap: 10, marginTop: 12 }}>
              <button type="button" className="btn btn-primary" onClick={deployArtifact} disabled={!artifact || artifactBusy || !signer}>
                {artifactBusy ? <span className="spinner" /> : <IconUpload size={14} />} {artifactBusy ? 'Deploying' : 'Deploy artifact'}
              </button>
              {artifactResult ? (
                <span className="small faint">
                  Deployed at <span className="mono">{artifactResult.address}</span>
                </span>
              ) : null}
            </div>

            {artifactResult ? (
              <Notice tone="ok">
                <div className="small">
                  {artifactSlot} → <span className="mono">{artifactResult.address}</span>
                  {artifactResult.hash && explorer ? (
                    <>
                      {' · '}
                      <a className="link mono" href={explorerTx(network!, artifactResult.hash)} target="_blank" rel="noreferrer">
                        {shortAddress(artifactResult.hash)}
                      </a>
                    </>
                  ) : null}
                  {artifactResult.gas ? ` · gas ${artifactResult.gas}` : ''}
                </div>
                <div className="small" style={{ marginTop: 6 }}>
                  Verify it on the explorer with the artifact's own compiler settings and the constructor arguments
                  above, then download deployment.json so the address travels with the release
                </div>
                <div className="flex wrap" style={{ gap: 8, marginTop: 8 }}>
                  <button type="button" className="btn btn-sm" onClick={() => downloadFile(addresses)}>
                    Download deployment.json
                  </button>
                  {explorer ? (
                    <a
                      className="btn btn-sm btn-ghost"
                      href={explorerAddress(network!, artifactResult.address)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open on explorer <IconExternal size={12} />
                    </a>
                  ) : null}
                </div>
              </Notice>
            ) : null}
          </section>
        </>
      ) : null}

      <section className="card">
        <div className="card-head">
          <div>
            <h2>Import deployed addresses</h2>
            <p className="small faint">
              Paste the four addresses from a deployment you already verified. Each one is checked for bytecode on{' '}
              {network?.name ?? 'the configured network'}, then written into the local configuration and into a
              deployment.json you can drop into the repository and redeploy
            </p>
          </div>
          <button type="button" className="btn btn-sm btn-ghost" onClick={verifyImports} disabled={importBusy}>
            <IconRefresh size={13} /> {importBusy ? 'Checking' : 'Check addresses'}
          </button>
        </div>

        <div className="grid-2" style={{ gap: 16 }}>
          {(Object.keys(imports) as ContractKey[]).map((key) => (
            <Field
              key={key}
              label={key}
              hint={
                importStatus[key] === 'ok'
                  ? 'Bytecode found on chain'
                  : importStatus[key] === 'empty'
                    ? 'No contract at this address'
                    : importStatus[key] === 'invalid'
                      ? 'Not a valid address'
                      : undefined
              }
            >
              <input
                className="mono"
                value={imports[key]}
                onChange={(event) => setImports({ ...imports, [key]: event.target.value })}
                placeholder="0x…"
              />
            </Field>
          ))}
        </div>

        <div className="flex wrap" style={{ gap: 10, marginTop: 12 }}>
          <button type="button" className="btn btn-primary" onClick={applyImports} disabled={!network || importReady.length === 0}>
            <IconCheck size={14} /> Apply and download deployment.json
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => setImports({ ...addresses } as Record<ContractKey, string>)}>
            Fill from this session
          </button>
          <span className="small faint">{importReady.length} of 4 addresses ready</span>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <h2>Storage endpoint</h2>
            <p className="small faint">
              Images, documents and metadata are written to the storage worker before the transaction is sent. This is
              the endpoint the build will use
            </p>
          </div>
          <button type="button" className="btn btn-sm btn-ghost" onClick={checkStorage} disabled={storageBusy}>
            <IconRefresh size={13} /> {storageBusy ? 'Checking' : 'Re-check'}
          </button>
        </div>
        <div className="rows">
          <div className="row">
            <div className="small">Endpoint</div>
            <div className="small mono">{storage?.endpoint ?? currentUploadBase() ?? 'same origin'}</div>
          </div>
          <div className="row">
            <div className="small">Status</div>
            <div className="small">
              {storageBusy ? 'Checking…' : storage?.ok ? 'Reachable' : storage ? `Unavailable${storage.error ? ` · ${storage.error}` : ''}` : 'Unknown'}
            </div>
          </div>
          <div className="row">
            <div className="small">Objects</div>
            <div className="small">
              {storage ? `${storage.objects} stored` : 'Storage not checked'}{storage?.bytes ? ` · ${(storage.bytes / 1024 / 1024).toFixed(1)} MB` : ''}
            </div>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <h2>Unlock registration on the active deployment</h2>
            <p className="small faint">
              The registry currently used by the app is {currentRegistry ? <span className="mono">{shortAddress(currentRegistry)}</span> : 'not configured'}.
              {live ? ` It holds ${live.categories} categories, ${live.types} asset types and ${live.assets} assets` : ''}
            </p>
          </div>
          {local ? <span className="badge warn">Local override active</span> : null}
        </div>

        {liveError ? <Notice tone="warn">{`Registry reads failed: ${liveError}`}</Notice> : null}

        {live && live.categories === 0 ? (
          <Notice tone="warn">
            No category exists, so <code>registerAsset</code> reverts with <code>UnknownCategory</code>. Connect the
            registry administrator wallet and publish a category and an asset type below, or deploy a fresh suite
            above
          </Notice>
        ) : null}

        <div className="grid-2" style={{ gap: 16 }}>
          <div>
            <h3>Category</h3>
            <Field label="Identifier" hint="Lowercase slug, becomes the categoryId">
              <input
                className="mono"
                value={bootCategory.id}
                onChange={(event) => setBootCategory({ ...bootCategory, id: event.target.value })}
              />
            </Field>
            <Field label="Name">
              <input value={bootCategory.name} onChange={(event) => setBootCategory({ ...bootCategory, name: event.target.value })} />
            </Field>
          </div>
          <div>
            <h3>Asset type</h3>
            <Field label="Identifier" hint="Must reference the category above">
              <input className="mono" value={bootType.id} onChange={(event) => setBootType({ ...bootType, id: event.target.value })} />
            </Field>
            <Field label="Name">
              <input value={bootType.name} onChange={(event) => setBootType({ ...bootType, name: event.target.value })} />
            </Field>
            <Field label="Category">
              <input className="mono" value={bootType.categoryId} onChange={(event) => setBootType({ ...bootType, categoryId: event.target.value })} />
            </Field>
          </div>
        </div>

        <div className="flex wrap" style={{ gap: 10, marginTop: 12 }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={bootstrapExisting}
            disabled={bootBusy || !signer || !currentRegistry}
          >
            {bootBusy ? 'Publishing…' : 'Publish taxonomy'}
          </button>
          <a className="btn btn-ghost" href="/admin">
            Open admin console
          </a>
        </div>
        {!signer ? <p className="small faint">Connect the administrator wallet to publish taxonomy on this registry</p> : null}
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <h2>Redeploying the suite</h2>
            <p className="small faint">The order matters, because every contract is wired to the one before it</p>
          </div>
        </div>
        <ol className="deploy-notes">
          <li>
            <span>
              <strong>1. AssetRegistry</strong>: the only constructor argument is the registry name. Everything else is
              added afterwards
            </span>
          </li>
          <li>
            <span>
              <strong>2. AssetPassport</strong>: takes the registry address. Then the registry grants it{' '}
              <code>MINTER_ROLE</code> through <code>setPassport</code>
            </span>
          </li>
          <li>
            <span>
              <strong>3. AssetMarketplace</strong> and <strong>4. AssetInsurance</strong>: each takes the registry
              address; the registry learns the marketplace with <code>setMarketplace</code>
            </span>
          </li>
          <li>
            <span>
              Publish the taxonomy (Admin → Taxonomy → Publish them), enrol at least two verifiers (Admin → Verifiers),
              then paste the four addresses here and download the updated <code>deployment.json</code>
            </span>
          </li>
          <li>
            <span>
              Artifacts for the “Deploy a contract from an artifact” panel are in{' '}
              <code>contracts/*.artifact.json</code>; the explorer verification input is{' '}
              <code>public/verify/standard-json-input.json</code>, compiled with solc 0.8.24, optimizer 200 runs, viaIR
            </span>
          </li>
        </ol>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <h2>What registration needs</h2>
            <p className="small faint">Both conditions are enforced by the contract, not by the interface</p>
          </div>
        </div>
        <ul className="deploy-notes">
          <li>
            <IconShield size={14} />
            <span>
              The caller must hold <code>VERIFIER_ROLE</code> or <code>DEFAULT_ADMIN_ROLE</code>. Enrol verifiers in the
              admin console
            </span>
          </li>
          <li>
            <IconCheck size={14} />
            <span>
              The category and asset type must exist, be active, and match each other, otherwise the call reverts with{' '}
              <code>UnknownCategory</code> / <code>UnknownAssetType</code>
            </span>
          </li>
          <li>
            <IconCheck size={14} />
            <span>
              The passport contract needs <code>MINTER_ROLE</code> on the registry; the deploy console grants it
              automatically on a fresh suite
            </span>
          </li>
        </ul>
      </section>
    </div>
  )
}
