import HowItWorks from '../components/HowItWorks'
import { useEffect, useState } from 'react'
import { useWallet } from '../lib/wallet'
import { readContracts, writeContracts, sameAddress, zeroAddress } from '../lib/contracts'
import {
  fetchAssetTypes,
  fetchCategories,
  fetchMarketplaceStats,
  fetchInsuranceStats,
  fetchInsurers,
  fetchStats,
  fetchVerifiers,
  type AssetType,
  type Category,
  type Insurer,
  type RegistryStats,
  type VerifierRecord,
} from '../lib/api'
import { formatAmount, formatDate, formatNumber, shortAddress } from '../lib/format'
import { formatEther, parseEther } from 'ethers'
import { humanError } from '../lib/errors'
import { useToast } from '../lib/toast'
import { ASSET_TYPES, CATEGORIES } from '../lib/taxonomy'
import { EmptyState, Field, Loading, Notice, Tabs } from '../components/ui'
import { IconLock, IconPlus, IconRefresh, IconShield, IconUnlock } from '../components/icons'

const slug = (value: string) =>
  value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)

const CONTRACT_KEYS = ['AssetRegistry', 'AssetPassport', 'AssetMarketplace', 'AssetInsurance'] as const

const contractLabels: Record<(typeof CONTRACT_KEYS)[number], string> = {
  AssetRegistry: 'Asset registry',
  AssetPassport: 'Asset passport (ERC-721)',
  AssetMarketplace: 'Asset marketplace',
  AssetInsurance: 'Asset insurance',
}

export default function Admin() {
  const { network, address, signer, networkReady, roles } = useWallet()
  const notify = useToast()
  const [tab, setTab] = useState<'taxonomy' | 'verifiers' | 'insurance' | 'protocol'>('taxonomy')
  const [categories, setCategories] = useState<Category[]>([])
  const [types, setTypes] = useState<AssetType[]>([])
  const [verifiers, setVerifiers] = useState<VerifierRecord[]>([])
  const [insurers, setInsurers] = useState<Insurer[]>([])
  const [insuranceTotals, setInsuranceTotals] = useState<any>(null)
  const [stats, setStats] = useState<RegistryStats | null>(null)
  const [market, setMarket] = useState<{ paused: boolean } | null>(null)
  const [registryPaused, setRegistryPaused] = useState<boolean | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const [busy, setBusy] = useState('')

  const [categoryName, setCategoryName] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [categoryDescription, setCategoryDescription] = useState('')
  const [typeName, setTypeName] = useState('')
  const [typeId, setTypeId] = useState('')
  const [typeCategory, setTypeCategory] = useState('')
  const [verifierAccount, setVerifierAccount] = useState('')
  const [verifierName, setVerifierName] = useState('')
  const [verifierRegion, setVerifierRegion] = useState('')
  const [insurerAccount, setInsurerAccount] = useState('')
  const [insurerName, setInsurerName] = useState('')
  const [insurerLicense, setInsurerLicense] = useState('')
  const [insurerCapacity, setInsurerCapacity] = useState('')

  useEffect(() => {
    if (!network || !address || !roles.admin) {
      setLoading(false)
      return
    }
    let alive = true
    setLoading(true)
    setError('')
    Promise.all([
      fetchCategories(network),
      fetchAssetTypes(network),
      fetchVerifiers(network),
      fetchInsurers(network).catch(() => []),
      fetchInsuranceStats(network).catch(() => null),
      fetchStats(network),
      fetchMarketplaceStats(network).catch(() => null),
      readContracts(network).registry?.paused().catch(() => null) ?? Promise.resolve(null),
    ])
      .then(([nextCategories, nextTypes, nextVerifiers, nextInsurers, nextInsurance, nextStats, nextMarket, pausedFlag]) => {
        if (!alive) return
        setCategories(nextCategories)
        setTypes(nextTypes)
        setVerifiers(nextVerifiers)
        setInsurers(nextInsurers)
        setInsuranceTotals(nextInsurance)
        setStats(nextStats)
        setMarket(nextMarket ? { paused: nextMarket.paused } : null)
        setRegistryPaused(typeof pausedFlag === 'boolean' ? pausedFlag : null)
        if (!typeCategory && nextCategories[0]) setTypeCategory(nextCategories[0].id)
      })
      .catch((issue) => alive && setError(issue?.message ?? 'Registry configuration could not be loaded'))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [network, refreshKey, address, roles.admin])

  const run = async (label: string, task: (contracts: any) => Promise<any>, success: string): Promise<boolean> => {
    if (!network || !signer) {
      notify({ title: 'Connect a wallet', body: 'Administration settles on chain', tone: 'error' })
      return false
    }
    if (!networkReady) {
      notify({ title: 'Wrong network', body: 'Switch the wallet to the registry network', tone: 'error' })
      return false
    }
    setBusy(label)
    try {
      const contracts = writeContracts(network, signer)
      const tx = await task(contracts)
      await tx.wait()
      notify({ title: success, tone: 'success' })
      setRefreshKey((value) => value + 1)
      return true
    } catch (issue: any) {
      notify({ title: 'Transaction failed', body: humanError(issue), tone: 'error' })
      return false
    } finally {
      setBusy('')
    }
  }

  const addCategory = async () => {
    const name = categoryName.trim()
    const id = slug(categoryId || name)
    if (!name || !id) {
      notify({ title: 'Name and ID are required', tone: 'error' })
      return
    }
    await run('category', (contracts) => contracts.registry.addCategory(id, name, categoryDescription.trim()), 'Category added')
    setCategoryName('')
    setCategoryId('')
    setCategoryDescription('')
  }

  const addType = async () => {
    const name = typeName.trim()
    const id = slug(typeId || name)
    if (!name || !id || !typeCategory) {
      notify({ title: 'Name, ID and category are required', tone: 'error' })
      return
    }
    await run('type', (contracts) => contracts.registry.addAssetType(id, name, typeCategory), 'Asset type added')
    setTypeName('')
    setTypeId('')
  }

  const addVerifier = async () => {
    if (!/^0x[a-fA-F0-9]{40}$/.test(verifierAccount.trim()) || zeroAddress(verifierAccount.trim())) {
      notify({ title: 'Enter a valid verifier address', tone: 'error' })
      return
    }
    if (!verifierName.trim()) {
      notify({ title: 'Verifier name is required', tone: 'error' })
      return
    }
    await run(
      'verifier',
      (contracts) => contracts.registry.addVerifier(verifierAccount.trim(), verifierName.trim(), verifierRegion.trim()),
      'Verifier enrolled',
    )
    setVerifierAccount('')
    setVerifierName('')
    setVerifierRegion('')
  }

  const bootstrapNeeded = !loading && categories.length === 0
  const missingCategories = CATEGORIES.filter((item) => !categories.some((known) => known.id === item.id))
  const missingTypes = ASSET_TYPES.filter((item) => !types.some((known) => known.id === item.id))
  const missingCount = missingCategories.length + missingTypes.length

  const addInsurer = async () => {
    const account = insurerAccount.trim()
    if (!/^0x[a-fA-F0-9]{40}$/.test(account) || zeroAddress(account)) {
      notify({ title: 'Enter a valid insurer address', tone: 'error' })
      return
    }
    if (!insurerName.trim()) {
      notify({ title: 'A trading name is required', tone: 'error' })
      return
    }
    let capacity
    try {
      capacity = parseEther(insurerCapacity || '0')
    } catch {
      notify({ title: 'Capacity is not a valid amount', tone: 'error' })
      return
    }
    if (capacity <= 0n) {
      notify({ title: 'Capacity must be greater than zero', tone: 'error' })
      return
    }
    const ok = await run(
      'insurer',
      (contracts) => contracts.insurance.addInsurer(account, insurerName.trim(), insurerLicense.trim(), capacity),
      'Insurer enrolled',
    )
    if (ok) {
      setInsurerAccount('')
      setInsurerName('')
      setInsurerLicense('')
      setInsurerCapacity('')
    }
  }

  const publishTaxonomy = async () => {
    for (const item of missingCategories) {
      await run('taxonomy', (contracts) => contracts.registry.addCategory(item.id, item.name, item.description), `Category ${item.name} added`)
    }
    for (const item of missingTypes) {
      await run('taxonomy', (contracts) => contracts.registry.addAssetType(item.id, item.name, item.categoryId), `Asset type ${item.name} added`)
    }
  }

  if (!address) {
    return (
      <div className="stack" style={{ gap: 18 }}>
        <section className="page-head">
          <div>
            <span className="eyebrow">Registry governance</span>
            <h1>Admin console</h1>
            <p>This console is available to the protocol administrators only</p>
          </div>
        </section>
        <EmptyState
          title="Connect an administrator wallet"
          description="Administration is scoped to the account that holds the admin role on the registry"
        />
      </div>
    )
  }

  if (!roles.admin) {
    return (
      <div className="stack" style={{ gap: 18 }}>
        <section className="page-head">
          <div>
            <span className="eyebrow">Registry governance</span>
            <h1>Admin console</h1>
            <p>This console is available to the protocol administrators only</p>
          </div>
        </section>
        <EmptyState
          title="Administrator access required"
          description={`The connected account ${shortAddress(address)} does not hold the admin role`}
        />
      </div>
    )
  }

  return (
    <div className="stack" style={{ gap: 18 }}>
      <section className="page-head">
        <div>
          <span className="eyebrow">Registry governance</span>
          <h1>Admin console</h1>
          <p>
            Maintain the taxonomy, enrol verifiers and control the protocol switches. Every change is a signed
            transaction from an account holding the admin role
          </p>
        </div>
        <button type="button" className="btn" onClick={() => setRefreshKey((value) => value + 1)}>
          <IconRefresh size={16} /> Refresh
        </button>
      </section>

      <HowItWorks
        items={[
          'Manage categories, asset types and verifiers',
          'Enrol insurers and watch protocol health',
          'Changes apply to the registry right away',
        ]}
      />

      {error ? <div className="banner error">{error}</div> : null}

      {bootstrapNeeded ? (
        <Notice tone="warn">
          The registry has no categories yet, so registration stays closed. Add at least one category and one asset type
          to open it
        </Notice>
      ) : null}

      <section className="grid-4">
        <div className="stat">
          <div className="stat-label">Categories</div>
          <div className="stat-value">{loading ? '…' : formatNumber(categories.length)}</div>
          <div className="stat-foot">{formatNumber(categories.filter((item) => item.active).length)} active</div>
        </div>
        <div className="stat">
          <div className="stat-label">Asset types</div>
          <div className="stat-value">{loading ? '…' : formatNumber(types.length)}</div>
          <div className="stat-foot">{formatNumber(types.filter((item) => item.active).length)} active</div>
        </div>
        <div className="stat">
          <div className="stat-label">Verifiers</div>
          <div className="stat-value">{loading ? '…' : formatNumber(verifiers.length)}</div>
          <div className="stat-foot">{formatNumber(verifiers.filter((item) => item.active).length)} active</div>
        </div>
        <div className="stat">
          <div className="stat-label">Registry state</div>
          <div className="stat-value" style={{ fontSize: 20 }}>
            {registryPaused === null ? '…' : registryPaused ? 'Paused' : 'Open'}
          </div>
          <div className="stat-foot">Marketplace {market?.paused ? 'paused' : 'open'}</div>
        </div>
      </section>

      <Tabs
        tabs={[
          { id: 'taxonomy', label: 'Taxonomy', count: categories.length + types.length },
          { id: 'verifiers', label: 'Verifiers', count: verifiers.length },
          { id: 'insurance', label: 'Insurance', count: insurers.length },
          { id: 'protocol', label: 'Protocol' },
        ]}
        value={tab}
        onChange={(value) => setTab(value as any)}
      />

      {loading && categories.length === 0 && types.length === 0 ? <Loading label="Loading configuration" /> : null}

      {tab === 'taxonomy' && !loading && missingCount > 0 ? (
        <Notice tone="warn">
          {missingCount} categories and asset types from the registration form are not on chain yet:{' '}
          <button type="button" className="link" style={{ background: 'none', border: 0, cursor: 'pointer', padding: 0 }} onClick={publishTaxonomy} disabled={busy === 'taxonomy'}>
            {busy === 'taxonomy' ? 'Publishing…' : 'Publish them'}
          </button>
        </Notice>
      ) : null}

      {tab === 'taxonomy' ? (
        <div className="split">
          <div className="card stack" style={{ gap: 14 }}>
            <div className="flex between">
              <h3 style={{ fontSize: 16 }}>Categories</h3>
              <span className="badge neutral">{formatNumber(categories.length)}</span>
            </div>
            {categories.length === 0 ? (
              <EmptyState title="No category yet" description="Categories group asset types, for example machinery or real estate" />
            ) : (
              <div className="rows">
                {categories.map((item) => (
                  <div key={item.id} className="row">
                    <div>
                      <div className="flex" style={{ gap: 8 }}>
                        <span className="strong small">{item.name}</span>
                        <span className={`badge ${item.active ? 'ok' : 'neutral'}`}>{item.active ? 'Active' : 'Inactive'}</span>
                      </div>
                      <div className="small faint">
                        <span className="mono">{item.id}</span> · {item.description || 'No description'} · {formatDate(item.addedAt)}
                      </div>
                    </div>
                    <span className="mono small muted">{formatNumber(types.filter((type) => type.categoryId === item.id).length)} types</span>
                  </div>
                ))}
              </div>
            )}
            <div className="form-grid">
              <Field label="Name" required>
                <input value={categoryName} onChange={(event) => setCategoryName(event.target.value)} placeholder="Industrial machinery" maxLength={48} />
              </Field>
              <Field label="ID" hint={slug(categoryId || categoryName) || 'auto'}>
                <input value={categoryId} onChange={(event) => setCategoryId(event.target.value)} placeholder="machinery" maxLength={40} />
              </Field>
              <Field label="Description" className="span-2">
                <input value={categoryDescription} onChange={(event) => setCategoryDescription(event.target.value)} placeholder="Heavy equipment, production lines and tooling" maxLength={120} />
              </Field>
            </div>
            <button type="button" className="btn btn-primary" onClick={addCategory} disabled={busy === 'category'}>
              {busy === 'category' ? <span className="spinner" /> : <IconPlus size={16} />} Add category
            </button>
          </div>

          <div className="card stack" style={{ gap: 14 }}>
            <div className="flex between">
              <h3 style={{ fontSize: 16 }}>Asset types</h3>
              <span className="badge neutral">{formatNumber(types.length)}</span>
            </div>
            {types.length === 0 ? (
              <EmptyState title="No asset type yet" description="A type belongs to a category and is chosen during registration" />
            ) : (
              <div className="rows">
                {types.map((item) => (
                  <div key={item.id} className="row">
                    <div>
                      <div className="flex" style={{ gap: 8 }}>
                        <span className="strong small">{item.name}</span>
                        <span className={`badge ${item.active ? 'ok' : 'neutral'}`}>{item.active ? 'Active' : 'Inactive'}</span>
                      </div>
                      <div className="small faint">
                        <span className="mono">{item.id}</span> · {categories.find((category) => category.id === item.categoryId)?.name ?? item.categoryId}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="form-grid">
              <Field label="Name" required>
                <input value={typeName} onChange={(event) => setTypeName(event.target.value)} placeholder="CNC milling machine" maxLength={48} />
              </Field>
              <Field label="ID" hint={slug(typeId || typeName) || 'auto'}>
                <input value={typeId} onChange={(event) => setTypeId(event.target.value)} placeholder="cnc-mill" maxLength={40} />
              </Field>
              <Field label="Category" required className="span-2">
                <select value={typeCategory} onChange={(event) => setTypeCategory(event.target.value)}>
                  <option value="">Select a category</option>
                  {categories.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <button type="button" className="btn btn-primary" onClick={addType} disabled={busy === 'type' || categories.length === 0}>
              {busy === 'type' ? <span className="spinner" /> : <IconPlus size={16} />} Add asset type
            </button>
          </div>
        </div>
      ) : null}

      {tab === 'verifiers' ? (
        <div className="stack" style={{ gap: 16 }}>
          <Notice tone="neutral">
            Keep this role separate from the administrator wallet. Enrolling at least two verifiers means one lost key
            cannot stop the queue, and every decision carries the name of the wallet that signed it
          </Notice>

          <div className="card stack" style={{ gap: 14 }}>
            <h3 style={{ fontSize: 16 }}>Enrol a verifier</h3>
            <div className="form-grid">
              <Field label="Account" required>
                <input value={verifierAccount} onChange={(event) => setVerifierAccount(event.target.value)} placeholder="0x…" className="mono" />
              </Field>
              <Field label="Name" required>
                <input value={verifierName} onChange={(event) => setVerifierName(event.target.value)} placeholder="Northwind Inspections" maxLength={48} />
              </Field>
              <Field label="Region" className="span-2">
                <input value={verifierRegion} onChange={(event) => setVerifierRegion(event.target.value)} placeholder="EU / Benelux" maxLength={40} />
              </Field>
            </div>
            <button type="button" className="btn btn-primary" onClick={addVerifier} disabled={busy === 'verifier'}>
              {busy === 'verifier' ? <span className="spinner" /> : <IconShield size={16} />} Enrol verifier
            </button>
          </div>

          {verifiers.length === 0 ? (
            <EmptyState title="No verifier enrolled" description="Enrolled accounts can attest passports from the verifier workspace" />
          ) : (
            <div className="rows card flush">
              {verifiers.map((item) => (
                <div key={item.account} className="row">
                  <div>
                    <div className="flex" style={{ gap: 8 }}>
                      <span className="strong small">{item.name || shortAddress(item.account)}</span>
                      <span className={`badge ${item.active ? 'ok' : 'neutral'}`}>{item.active ? 'Active' : 'Suspended'}</span>
                      {sameAddress(item.account, address) ? <span className="badge info">You</span> : null}
                    </div>
                    <div className="small faint">
                      <span className="mono">{item.account}</span> · {item.region || 'no region'} · {formatNumber(item.attestations)} attestations
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={busy === `status-${item.account}`}
                    onClick={() =>
                      run(
                        `status-${item.account}`,
                        (contracts) => contracts.registry.setVerifierStatus(item.account, !item.active),
                        item.active ? 'Verifier suspended' : 'Verifier reactivated',
                      )
                    }
                  >
                    {item.active ? 'Suspend' : 'Activate'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {tab === 'insurance' ? (
        <>
          <div className="grid-4">
            <div className="stat">
              <div className="stat-label">Insurers</div>
              <div className="stat-value">{formatNumber(insurers.length)}</div>
              <div className="stat-foot">{formatNumber(insurers.filter((item) => item.active).length)} active</div>
            </div>
            <div className="stat">
              <div className="stat-label">Policies</div>
              <div className="stat-value">{formatNumber(insuranceTotals?.policies ?? 0)}</div>
              <div className="stat-foot">{formatNumber(insuranceTotals?.activePolicies ?? 0)} active</div>
            </div>
            <div className="stat">
              <div className="stat-label">Cover written</div>
              <div className="stat-value">{formatAmount(formatEther(insuranceTotals?.coverage ?? 0n))}</div>
              <div className="stat-foot">{network?.nativeCurrency.symbol}</div>
            </div>
            <div className="stat">
              <div className="stat-label">Claims paid</div>
              <div className="stat-value">{formatAmount(formatEther(insuranceTotals?.paid ?? 0n))}</div>
              <div className="stat-foot">{formatNumber(insuranceTotals?.paidClaims ?? 0)} settled</div>
            </div>
          </div>

          <div className="split">
            <div className="card stack" style={{ gap: 14 }}>
              <div className="flex between">
                <h3 style={{ fontSize: 16 }}>Enrolled insurers</h3>
                <span className="badge neutral">{formatNumber(insurers.length)}</span>
              </div>
              {insurers.length === 0 ? (
                <EmptyState
                  title="No insurer yet"
                  description="Cover cannot be written until at least one insurer is enrolled with a licence and a capacity"
                />
              ) : (
                <div className="stack-sm">
                  {insurers.map((item) => (
                    <div key={item.account} className="card" style={{ background: 'var(--panel-soft)' }}>
                      <div className="flex between wrap" style={{ gap: 8 }}>
                        <div className="stack" style={{ gap: 2 }}>
                          <span className="small strong">{item.name}</span>
                          <code className="small faint">{shortAddress(item.account, 6)}</code>
                        </div>
                        <span className={`badge ${item.active ? 'ok' : 'neutral'}`}>
                          {item.active ? 'Active' : 'Inactive'}
                        </span>
                      </div>
                      <div className="small faint" style={{ marginTop: 6 }}>
                        {item.license || 'No licence recorded'} · capacity{' '}
                        {formatAmount(formatEther(item.capacity))} {network?.nativeCurrency.symbol} · float{' '}
                        {formatAmount(formatEther(item.funds))}
                      </div>
                      <div className="flex wrap" style={{ gap: 8, marginTop: 10 }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={!!busy}
                          onClick={() =>
                            run(
                              'insurer-status',
                              (contracts) => contracts.insurance.setInsurerStatus(item.account, !item.active),
                              item.active ? 'Insurer suspended' : 'Insurer reactivated',
                            )
                          }
                        >
                          {item.active ? 'Suspend' : 'Reactivate'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          disabled={!!busy}
                          onClick={() => {
                            const next = window.prompt('New capacity in ' + (network?.nativeCurrency.symbol ?? 'native token'), formatEther(item.capacity))
                            if (!next) return
                            let capacity
                            try {
                              capacity = parseEther(next)
                            } catch {
                              notify({ title: 'Capacity is not a valid amount', tone: 'error' })
                              return
                            }
                            void run(
                              'insurer-capacity',
                              (contracts) => contracts.insurance.setInsurerCapacity(item.account, capacity),
                              'Capacity updated',
                            )
                          }}
                        >
                          Set capacity
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          disabled={!!busy}
                          onClick={() =>
                            run(
                              'insurer-remove',
                              (contracts) => contracts.insurance.removeInsurer(item.account),
                              'Insurer removed',
                            )
                          }
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="card stack" style={{ gap: 12 }}>
              <h3 style={{ fontSize: 16 }}>Enrol an insurer</h3>
              <p className="small muted">
                The insurer account signs its own policies, funds its own float and settles claims. Nothing here grants
                it registry rights
              </p>
              <Field label="Insurer address" required>
                <input value={insurerAccount} onChange={(event) => setInsurerAccount(event.target.value)} placeholder="0x…" />
              </Field>
              <Field label="Trading name" required>
                <input value={insurerName} onChange={(event) => setInsurerName(event.target.value)} placeholder="Northwind Underwriting" maxLength={48} />
              </Field>
              <Field label="Licence" hint="optional reference">
                <input value={insurerLicense} onChange={(event) => setInsurerLicense(event.target.value)} placeholder="FCA-123456" maxLength={48} />
              </Field>
              <Field label="Capacity" required hint={network?.nativeCurrency.symbol}>
                <input value={insurerCapacity} onChange={(event) => setInsurerCapacity(event.target.value)} placeholder="100" inputMode="decimal" />
              </Field>
              <button type="button" className="btn btn-primary" onClick={addInsurer} disabled={busy === 'insurer'}>
                {busy === 'insurer' ? <span className="spinner" /> : <IconPlus size={16} />} Enrol insurer
              </button>
            </div>
          </div>
        </>
      ) : null}

      {tab === 'protocol' ? (
        <>
        <div className="split">
          <div className="card stack" style={{ gap: 12 }}>
            <h3 style={{ fontSize: 16 }}>Asset registry</h3>
            <p className="small muted">
              Pausing blocks new registrations and ownership changes. Existing passports stay readable and verifiable
            </p>
            <div className="flex between">
              <span className="small">Current state</span>
              <span className={`badge ${registryPaused ? 'warn' : 'ok'}`}>{registryPaused === null ? 'Unknown' : registryPaused ? 'Paused' : 'Open'}</span>
            </div>
            <button
              type="button"
              className={`btn ${registryPaused ? 'btn-primary' : 'btn-danger'}`}
              disabled={!!busy || registryPaused === null}
              onClick={() =>
                run('registry-switch', (contracts) => (registryPaused ? contracts.registry.unpause() : contracts.registry.pause()), registryPaused ? 'Registry resumed' : 'Registry paused')
              }
            >
              {busy === 'registry-switch' ? <span className="spinner" /> : registryPaused ? <IconUnlock size={16} /> : <IconLock size={16} />}
              {registryPaused ? 'Resume registry' : 'Pause registry'}
            </button>
            <div className="divider" />
            <div className="flex between">
              <span className="small">Passports registered</span>
              <span className="small strong">{formatNumber(stats?.total ?? 0)}</span>
            </div>
            <div className="flex between">
              <span className="small">Attestations</span>
              <span className="small strong">{formatNumber(stats?.attestations ?? 0)}</span>
            </div>
            <div className="flex between">
              <span className="small">Locked</span>
              <span className="small strong">{formatNumber(stats?.locked ?? 0)}</span>
            </div>
          </div>

          <div className="card stack" style={{ gap: 12 }}>
            <h3 style={{ fontSize: 16 }}>Marketplace</h3>
            <p className="small muted">
              Pausing the marketplace stops new listings and purchases. Active listings resume when the protocol is
              unpaused
            </p>
            <div className="flex between">
              <span className="small">Current state</span>
              <span className={`badge ${market?.paused ? 'warn' : 'ok'}`}>{market ? (market.paused ? 'Paused' : 'Open') : 'Unknown'}</span>
            </div>
            <button
              type="button"
              className={`btn ${market?.paused ? 'btn-primary' : 'btn-danger'}`}
              disabled={!!busy || !market}
              onClick={() =>
                run('market-switch', (contracts) => (market?.paused ? contracts.marketplace.unpause() : contracts.marketplace.pause()), market?.paused ? 'Marketplace resumed' : 'Marketplace paused')
              }
            >
              {busy === 'market-switch' ? <span className="spinner" /> : market?.paused ? <IconUnlock size={16} /> : <IconLock size={16} />}
              {market?.paused ? 'Resume marketplace' : 'Pause marketplace'}
            </button>
            <div className="divider" />
            <p className="small faint">
              Administrators can also withdraw a listing that breaks the listing rules; open it from the passport page
              under marketplace controls
            </p>
          </div>
        </div>

        <div className="card stack" style={{ gap: 12 }}>
          <h3 style={{ fontSize: 16 }}>Deployed contracts</h3>
          <p className="small muted">
            These are the addresses this interface reads and writes. Source verification is reported by the network
            explorer
          </p>
          {network ? (
            CONTRACT_KEYS.map((key) => {
              const entry = network.contracts[key]
              if (!entry?.address) return null
              return (
                <div key={key} className="flex between wrap" style={{ gap: 10 }}>
                  <div className="stack" style={{ gap: 2 }}>
                    <span className="small strong">{contractLabels[key]}</span>
                    <code className="small faint">{entry.address}</code>
                  </div>
                  <div className="flex" style={{ gap: 8, alignItems: 'center' }}>
                    <span className={`badge ${entry.verified ? 'ok' : 'warn'}`}>
                      {entry.verified ? 'Source verified' : 'Not verified'}
                    </span>
                    {entry.contractSize ? <span className="small faint">{formatNumber(entry.contractSize)} B</span> : null}
                    <a className="btn btn-sm" href={`${network.explorerUrl.replace(/\/$/, '')}/address/${entry.address}`} target="_blank" rel="noreferrer">
                      Explorer
                    </a>
                  </div>
                </div>
              )
            })
          ) : (
            <p className="small faint">The network configuration is still loading</p>
          )}
        </div>
        </>
      ) : null}
    </div>
  )
}
