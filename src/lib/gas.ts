import type { Contract, ContractTransactionResponse } from 'ethers'

// Gas limit and fee cap are quoted from the chain instead of the wallet defaults.
const GAS_HEADROOM_BPS = 1200n
const BASE_FEE_HEADROOM_NUM = 9n
const BASE_FEE_HEADROOM_DEN = 8n
const MIN_GAS_LIMIT = 21000n

export type GasOverrides = {
  gasLimit?: bigint
  maxFeePerGas?: bigint
  maxPriorityFeePerGas?: bigint
  gasPrice?: bigint
  type?: number
}

function bigish(value: unknown): bigint | undefined {
  if (typeof value === 'bigint') return value
  if (typeof value === 'number' && Number.isFinite(value)) return BigInt(Math.trunc(value))
  if (typeof value === 'string' && value !== '') {
    try {
      return BigInt(value)
    } catch {
      return undefined
    }
  }
  return undefined
}

function isRevert(error: any): boolean {
  return error?.code === 'CALL_EXCEPTION' || !!error?.revert || /execution reverted/i.test(String(error?.message ?? ''))
}

function looksLikeOverrides(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false
  return ['gasLimit', 'gas', 'maxFeePerGas', 'gasPrice', 'maxPriorityFeePerGas', 'value', 'nonce', 'type'].some((key) =>
    key in (value as Record<string, unknown>),
  )
}

export async function quoteNetworkFees(provider: any): Promise<{
  maxFeePerGas?: bigint
  maxPriorityFeePerGas?: bigint
  gasPrice?: bigint
  type?: number
}> {
  const block = await provider.getBlock('latest').catch(() => null)
  const baseFee = bigish(block?.baseFeePerGas)
  const suggestion = await provider.getFeeData().catch(() => null)
  const tip = bigish(suggestion?.maxPriorityFeePerGas) ?? 0n
  const legacy = bigish(suggestion?.gasPrice) ?? bigish(block?.baseFeePerGas)

  if (baseFee !== undefined) {
    const capped = (baseFee * BASE_FEE_HEADROOM_NUM) / BASE_FEE_HEADROOM_DEN
    return {
      type: 2,
      maxPriorityFeePerGas: tip,
      maxFeePerGas: capped + tip,
    }
  }
  if (legacy !== undefined) {
    return { gasPrice: legacy }
  }
  return {}
}

export async function quoteCallGas(
  contract: Contract,
  method: string,
  args: unknown[],
  overrides?: Record<string, unknown>,
): Promise<GasOverrides> {
  const provider = (contract.runner as any)?.provider
  // A payable call can only be estimated with the value it will carry, so the
  // explicit value is forwarded to the estimate as well.
  const estimateArgs: any[] = [...(args as any[])]
  const value = overrides?.value
  if (value !== undefined) estimateArgs.push({ value })
  const estimate = await contract
    .getFunction(method)!
    .estimateGas(...estimateArgs)
    .catch((error: any) => {
      if (isRevert(error)) throw error
      return null
    })
  const measured = bigish(estimate)
  const fees = provider ? await quoteNetworkFees(provider) : {}
  if (measured === undefined) return fees as GasOverrides
  const padded = (measured * (10000n + GAS_HEADROOM_BPS)) / 10000n
  const gasLimit = padded > MIN_GAS_LIMIT ? padded : MIN_GAS_LIMIT
  return { gasLimit, ...fees }
}

export function withMinimalGas(contract: Contract): Contract {
  return new Proxy(contract, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver)
      if (typeof prop !== 'string' || typeof value !== 'function' || !/^[a-z]/.test(prop)) {
        return typeof value === 'function' ? value.bind(target) : value
      }
      let mutating = false
      try {
        const fragment = target.interface.getFunction(prop)
        mutating = !!fragment && fragment.stateMutability !== 'view' && fragment.stateMutability !== 'pure'
      } catch {
        mutating = false
      }
      if (!mutating) return value.bind(target)

      return async (...args: any[]): Promise<ContractTransactionResponse> => {
        const last = args[args.length - 1]
        const explicit = looksLikeOverrides(last) ? (args.pop() as Record<string, unknown>) : {}
        const quoted = await quoteCallGas(target, prop, args, explicit).catch((error: any) => {
          if (isRevert(error)) throw error
          return null
        })
        const overrides: Record<string, unknown> = { ...(quoted ?? {}), ...explicit }
        return value.apply(target, [...args, overrides])
      }
    },
  })
}
