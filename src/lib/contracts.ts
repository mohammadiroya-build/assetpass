import { BrowserProvider, Contract, JsonRpcProvider } from 'ethers'
import type { Signer } from 'ethers'
import registryAbi from '../abi/AssetRegistry.json'
import passportAbi from '../abi/AssetPassport.json'
import marketplaceAbi from '../abi/AssetMarketplace.json'
import insuranceAbi from '../abi/AssetInsurance.json'
import { addressOf, type NetworkConfig } from './deployment'
import { withMinimalGas } from './gas'

export const ABIS = {
  AssetRegistry: registryAbi as any[],
  AssetPassport: passportAbi as any[],
  AssetMarketplace: marketplaceAbi as any[],
  AssetInsurance: insuranceAbi as any[],
}

const providers = new Map<string, JsonRpcProvider>()

export function readProvider(network: NetworkConfig): JsonRpcProvider {
  const key = `${network.rpcUrl}|${network.chainId}`
  const existing = providers.get(key)
  if (existing) return existing
  const provider = new JsonRpcProvider(network.rpcUrl, network.chainId, { staticNetwork: true })
  providers.set(key, provider)
  return provider
}

export function readContracts(network: NetworkConfig) {
  const get = (key: keyof typeof ABIS) => {
    const address = addressOf(network, key as any)
    return address ? new Contract(address, ABIS[key], readProvider(network)) : null
  }
  return {
    registry: get('AssetRegistry'),
    passport: get('AssetPassport'),
    marketplace: get('AssetMarketplace'),
    insurance: get('AssetInsurance'),
  }
}

export function writeContracts(network: NetworkConfig, signer: Signer) {
  const get = (key: keyof typeof ABIS) => {
    const address = addressOf(network, key as any)
    return address ? withMinimalGas(new Contract(address, ABIS[key], signer)) : null
  }
  return {
    registry: get('AssetRegistry'),
    passport: get('AssetPassport'),
    marketplace: get('AssetMarketplace'),
    insurance: get('AssetInsurance'),
  }
}

export async function providerFor(walletProvider: any): Promise<BrowserProvider> {
  return new BrowserProvider(walletProvider)
}

export function sameAddress(a?: string | null, b?: string | null): boolean {
  return !!a && !!b && a.toLowerCase() === b.toLowerCase()
}

export function zeroAddress(address?: string | null): boolean {
  return !address || /^0x0{40}$/i.test(address)
}
