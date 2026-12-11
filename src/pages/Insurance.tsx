import HowItWorks from '../components/HowItWorks'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { formatEther, parseEther } from 'ethers'
import { useWallet } from '../lib/wallet'
import { writeContracts, sameAddress } from '../lib/contracts'
import {
  fetchAsset,
  fetchClaims,
  fetchInsurers,
  fetchInsuranceStats,
  fetchPolicies,
  type Asset,
  type Claim,
  type Insurer,
  type Policy,
} from '../lib/api'
import { gatewayUrl, uploadFile } from '../lib/ipfs'
import { formatAmount, formatDate, formatNumber, shortAddress } from '../lib/format'
import { humanError } from '../lib/errors'
import {
  listInsuranceRequests,
  reviewInsuranceRequest,
  submitInsuranceRequest,
  type InsuranceRequest,
} from '../lib/insuranceRequests'
import { useToast } from '../lib/toast'
import { EmptyState, Field, Loading, Modal, Notice, Tabs } from '../components/ui'
import { IconCheck, IconClose, IconExternal, IconPlus, IconRefresh, IconShield, IconUpload } from '../components/icons'

// Mirrors the ClaimStatus enum in AssetInsurance.sol.
const CLAIM_LABEL = ['Unknown', 'Pending', 'In review', 'Approved', 'Rejected', 'Paid'] as const
const CLAIM_TONE = ['neutral', 'warn', 'info', 'ok', 'bad', 'ok'] as const

function claimLabel(status: number) {
  return CLAIM_LABEL[status] ?? `Status ${status}`
}

function claimTone(status: number) {
  return CLAIM_TONE[status] ?? 'neutral'
}

function requestLabel(status: InsuranceRequest['status']) {
  if (status === 'approved') return 'Approved'
  if (status === 'rejected') return 'Rejected'
  return 'Pending'
}

function requestTone(status: InsuranceRequest['status']) {
  if (status === 'approved') return 'ok'
  if (status === 'rejected') return 'bad'
  if (status === 'pending') return 'warn'
  return 'neutral'
}

function expiry(policy: Policy) {
  if (!policy.active) return { label: 'Closed', tone: 'neutral' }
  if (policy.endAt * 1000 < Date.now()) return { label: 'Expired', tone: 'warn' }
  return { label: 'Active', tone: 'ok' }
}

export default function Insurance() {
  const { network, address, signer, networkReady, roles } = useWallet()
  const notify = useToast()
  const [tab, setTab] = useState<'policies' | 'claims' | 'insurers' | 'requests'>('policies')
  const [policies, setPolicies] = useState<Policy[]>([])
  const [claims, setClaims] = useState<Claim[]>([])
  const [insurers, setInsurers] = useState<Insurer[]>([])
  const [requests, setRequests] = useState<InsuranceRequest[]>([])
  const [stats, setStats] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const [busy, setBusy] = useState('')

  const [policyModal, setPolicyModal] = useState(false)
  const [assetId, setAssetId] = useState('')
  const [holder, setHolder] = useState('')
  const [coverage, setCoverage] = useState('')
  const [premium, setPremium] = useState('')
  const [days, setDays] = useState('365')
  const [lookup, setLookup] = useState<{ loading: boolean; asset: Asset | null; error: string }>({
    loading: false,
    asset: null,
    error: '',
  })

  const [requestModal, setRequestModal] = useState(false)
  const [reqAssetId, setReqAssetId] = useState('')
  const [reqCoverage, setReqCoverage] = useState('')
  const [reqPremium, setReqPremium] = useState('')
  const [reqDays, setReqDays] = useState('365')
  const [reqDetails, setReqDetails] = useState('')
  const [reqLookup, setReqLookup] = useState<{ loading: boolean; asset: Asset | null; error: string }>({
    loading: false,
    asset: null,
    error: '',
  })
  const [reviewFor, setReviewFor] = useState<InsuranceRequest | null>(null)
  const [reviewDecision, setReviewDecision] = useState<'approve' | 'reject'>('approve')
  const [reviewNote, setReviewNote] = useState('')

  const [claimModal, setClaimModal] = useState(false)
  const [claimPolicy, setClaimPolicy] = useState('')
  const [claimAmount, setClaimAmount] = useState('')
  const [claimDescription, setClaimDescription] = useState('')
  const [evidence, setEvidence] = useState<{ name: string; cid: string } | null>(null)
  const [uploading, setUploading] = useState(0)

  const [rejectFor, setRejectFor] = useState<Claim | null>(null)
  const [rejectNote, setRejectNote] = useState('')
  const [cancelFor, setCancelFor] = useState<Policy | null>(null)
  const [cancelNote, setCancelNote] = useState('')
  const [fundAmount, setFundAmount] = useState('')

  useEffect(() => {
    if (!network) return
    let alive = true
    setLoading(true)
    setError('')
    Promise.all([
      fetchPolicies(network, 0, 200).catch(() => []),
      fetchClaims(network, 0, 200).catch(() => []),
      fetchInsurers(network).catch(() => []),
      fetchInsuranceStats(network).catch(() => null),
      listInsuranceRequests('all').catch(() => []),
    ])
      .then(([nextPolicies, nextClaims, nextInsurers, nextStats, nextRequests]) => {
        if (!alive) return
        setPolicies(nextPolicies.sort((a, b) => b.id - a.id))
        setClaims(nextClaims.sort((a, b) => b.id - a.id))
        setInsurers(nextInsurers)
        setStats(nextStats)
        setRequests(nextRequests as InsuranceRequest[])
      })
      .catch((issue) => alive && setError(issue?.message ?? 'Insurance data could not be loaded'))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [network, refreshKey])

  const run = async (label: string, task: (contracts: any) => Promise<any>, success: string): Promise<boolean> => {
    if (!network || !signer) {
      notify({ title: 'Connect a wallet', body: 'This action settles on chain', tone: 'error' })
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

  const self = useMemo(
    () => (address ? insurers.find((item) => sameAddress(item.account, address)) ?? null : null),
    [insurers, address],
  )
  const canIssue = !!self?.active

  useEffect(() => {
    const id = Number(assetId)
    if (!network || !assetId.trim() || !/^\d+$/.test(assetId.trim())) {
      setLookup({ loading: false, asset: null, error: '' })
      return
    }
    let alive = true
    setLookup({ loading: true, asset: null, error: '' })
    fetchAsset(network, id)
      .then((asset) => {
        if (!alive) return
        if (!asset) {
          setLookup({ loading: false, asset: null, error: `Asset #${id} is not registered on this network` })
          return
        }
        setLookup({ loading: false, asset, error: '' })
        setHolder(asset.owner)
      })
      .catch(() => alive && setLookup({ loading: false, asset: null, error: 'The asset could not be read' }))
    return () => {
      alive = false
    }
  }, [assetId, network, refreshKey])

  useEffect(() => {
    const id = Number(reqAssetId)
    if (!network || !reqAssetId.trim() || !/^\d+$/.test(reqAssetId.trim())) {
      setReqLookup({ loading: false, asset: null, error: '' })
      return
    }
    let alive = true
    setReqLookup({ loading: true, asset: null, error: '' })
    fetchAsset(network, id)
      .then((asset) => {
        if (!alive) return
        if (!asset) {
          setReqLookup({ loading: false, asset: null, error: `Asset #${id} is not registered on this network` })
          return
        }
        setReqLookup({ loading: false, asset, error: '' })
      })
      .catch(() => alive && setReqLookup({ loading: false, asset: null, error: 'The asset could not be read' }))
    return () => {
      alive = false
    }
  }, [reqAssetId, network, refreshKey])

  const openRequest = () => {
    if (!address) {
      notify({ title: 'Connect a wallet', body: 'The request has to come from the asset owner', tone: 'error' })
      return
    }
    setReqAssetId('')
    setReqCoverage('')
    setReqPremium('')
    setReqDays('365')
    setReqDetails('')
    setReqLookup({ loading: false, asset: null, error: '' })
    setRequestModal(true)
  }

  const submitRequest = async () => {
    if (!signer || !address) {
      notify({ title: 'Connect a wallet', body: 'The request has to come from the asset owner', tone: 'error' })
      return
    }
    if (!reqLookup.asset || !reqCoverage || !reqPremium || !reqDays) {
      notify({ title: 'Complete the form', body: 'Asset, coverage, premium and term are required', tone: 'error' })
      return
    }
    if (!sameAddress(reqLookup.asset.owner, address)) {
      notify({ title: 'Not the asset owner', body: 'Only the wallet that owns this passport can request cover', tone: 'error' })
      return
    }
    if (!reqLookup.asset.verified || reqLookup.asset.status !== 1) {
      notify({ title: 'Asset not eligible', body: 'Cover can be requested for a verified and active asset', tone: 'error' })
      return
    }
    let coverageWei
    let premiumWei
    try {
      coverageWei = parseEther(reqCoverage)
      premiumWei = parseEther(reqPremium)
    } catch {
      notify({ title: 'Invalid amount', tone: 'error' })
      return
    }
    if (coverageWei <= 0n || premiumWei <= 0n) {
      notify({ title: 'Invalid amount', body: 'Coverage and premium have to be above zero', tone: 'error' })
      return
    }
    const duration = Number(reqDays)
    if (!Number.isInteger(duration) || duration <= 0 || duration > 3650) {
      notify({ title: 'Choose a term between 1 and 3650 days', tone: 'error' })
      return
    }
    setBusy('request')
    try {
      const request = await submitInsuranceRequest(signer, {
        assetId: reqLookup.asset.id,
        coverage: coverageWei.toString(),
        premium: premiumWei.toString(),
        durationDays: duration,
        details: reqDetails,
      })
      setRequests((current) => [request, ...current])
      notify({ title: 'Cover request sent', body: 'A verifier or administrator can review it now', tone: 'success' })
      setRequestModal(false)
      setTab('requests')
    } catch (issue: any) {
      notify({ title: 'Request failed', body: humanError(issue), tone: 'error' })
    } finally {
      setBusy('')
    }
  }

  const openIssueFromRequest = (request: InsuranceRequest) => {
    if (!canIssue) {
      notify({ title: 'Not an insurer', body: 'Only an active insurer can write the policy', tone: 'error' })
      return
    }
    setAssetId(String(request.assetId))
    setHolder(request.requester)
    setCoverage(formatEther(BigInt(request.coverage)))
    setPremium(formatEther(BigInt(request.premium)))
    setDays(String(request.durationDays))
    setPolicyModal(true)
  }

  const openReview = (request: InsuranceRequest, decision: 'approve' | 'reject') => {
    setReviewFor(request)
    setReviewDecision(decision)
    setReviewNote('')
  }

  const sendReview = async () => {
    if (!signer || !reviewFor) {
      notify({ title: 'Connect a reviewer wallet', tone: 'error' })
      return
    }
    if (reviewDecision === 'reject' && !reviewNote.trim()) {
      notify({ title: 'Write a reason', body: 'The owner needs to know why the request was rejected', tone: 'error' })
      return
    }
    setBusy('review')
    try {
      const updated = await reviewInsuranceRequest(signer, reviewFor.id, reviewDecision, reviewNote)
      setRequests((current) => current.map((item) => (item.id === updated.id ? updated : item)))
      notify({
        title: reviewDecision === 'approve' ? 'Request approved' : 'Request rejected',
        body: reviewDecision === 'approve' ? 'An insurer can now write the policy' : 'The owner can send a new request',
        tone: 'success',
      })
      setReviewFor(null)
      setReviewNote('')
    } catch (issue: any) {
      notify({ title: 'Review failed', body: humanError(issue), tone: 'error' })
    } finally {
      setBusy('')
    }
  }

  const resetPolicyForm = () => {
    setAssetId('')
    setHolder('')
    setCoverage('')
    setPremium('')
    setDays('365')
    setLookup({ loading: false, asset: null, error: '' })
  }

  const issuePolicy = async () => {
    if (!canIssue) {
      notify({ title: 'Not an insurer', body: 'Only an enrolled insurer can write cover', tone: 'error' })
      return
    }
    if (!lookup.asset || !holder || !coverage || !premium || !days) {
      notify({ title: 'Complete the form', body: 'Asset, holder, coverage, premium and duration are required', tone: 'error' })
      return
    }
    let coverageWei
    let premiumWei
    try {
      coverageWei = parseEther(coverage)
      premiumWei = parseEther(premium)
    } catch {
      notify({ title: 'Invalid amount', tone: 'error' })
      return
    }
    if (!sameAddress(holder.trim(), lookup.asset.owner)) {
      notify({ title: 'Holder does not match', body: 'Cover must name the wallet that owns the passport', tone: 'error' })
      return
    }
    const duration = Number(days)
    if (!Number.isInteger(duration) || duration <= 0) {
      notify({ title: 'Duration must be a whole number of days', tone: 'error' })
      return
    }
    const ok = await run(
      'issue',
      (contracts) =>
        contracts.insurance.issuePolicy(lookup.asset!.id, holder, coverageWei, premiumWei, duration, { value: premiumWei }),
      'Policy issued',
    )
    if (ok) {
      setPolicyModal(false)
      resetPolicyForm()
      setTab('policies')
    }
  }

  const fileClaim = async () => {
    if (!/^\d+$/.test(claimPolicy) || !claimAmount) {
      notify({ title: 'Complete the form', body: 'Policy and amount are required', tone: 'error' })
      return
    }
    if (!evidence?.cid) {
      notify({ title: 'Evidence is required', body: 'Attach the loss report or photographs before submitting', tone: 'error' })
      return
    }
    let amountWei
    try {
      amountWei = parseEther(claimAmount)
    } catch {
      notify({ title: 'Invalid amount', tone: 'error' })
      return
    }
    const ok = await run(
      'claim',
      (contracts) =>
        contracts.insurance.fileClaim(Number(claimPolicy), amountWei, evidence.cid, claimDescription.trim()),
      'Claim submitted',
    )
    if (ok) {
      setClaimModal(false)
      setEvidence(null)
      setClaimDescription('')
      setClaimAmount('')
      setClaimPolicy('')
      setTab('claims')
    }
  }

  const uploadEvidence = async (file: File) => {
    setUploading(1)
    try {
      const result = await uploadFile(file, file.name, 'document', (event) => setUploading(event.percent))
      setEvidence({ name: file.name, cid: result.cid })
      notify({ title: 'Evidence pinned', body: result.cid, tone: 'success' })
    } catch (issue: any) {
      notify({ title: 'Upload failed', body: issue?.message ?? 'Try again', tone: 'error' })
    } finally {
      setUploading(0)
    }
  }

  const rejectClaim = async () => {
    if (!rejectFor) return
    if (!rejectNote.trim()) {
      notify({ title: 'Add a reason', body: 'The claimant sees this note', tone: 'error' })
      return
    }
    const ok = await run(
      'reject',
      (contracts) => contracts.insurance.rejectClaim(rejectFor.id, rejectNote.trim()),
      'Claim rejected',
    )
    if (ok) {
      setRejectFor(null)
      setRejectNote('')
    }
  }

  const cancelPolicy = async () => {
    if (!cancelFor) return
    const ok = await run(
      'cancel',
      (contracts) => contracts.insurance.cancelPolicy(cancelFor.id, cancelNote.trim() || 'Cancelled by insurer'),
      'Policy closed',
    )
    if (ok) {
      setCancelFor(null)
      setCancelNote('')
    }
  }

  const fundInsurer = async (amount: string) => {
    const value = Number(amount)
    if (!Number.isFinite(value) || value <= 0) {
      notify({ title: 'Enter an amount', tone: 'error' })
      return
    }
    let wei
    try {
      wei = parseEther(amount)
    } catch {
      notify({ title: 'Invalid amount', tone: 'error' })
      return
    }
    const ok = await run('fund', (contracts) => contracts.insurance.fundInsurer({ value: wei }), 'Underwriting float topped up')
    if (ok) setFundAmount('')
  }

  const withdraw = async (amount: string) => {
    let wei
    try {
      wei = parseEther(amount)
    } catch {
      notify({ title: 'Invalid amount', tone: 'error' })
      return
    }
    const ok = await run('withdraw', (contracts) => contracts.insurance.withdrawFunds(wei), 'Funds withdrawn')
    if (ok) setFundAmount('')
  }

  const myPolicies = address ? policies.filter((policy) => sameAddress(policy.holder, address)) : []
  const myClaims = address ? claims.filter((claim) => sameAddress(claim.claimant, address)) : []
  const insurerName = (account: string) =>
    insurers.find((item) => sameAddress(item.account, account))?.name || shortAddress(account)
  const activePolicies = policies.filter((policy) => policy.active && policy.endAt * 1000 > Date.now())

  return (
    <div className="stack" style={{ gap: 18 }}>
      <section className="page-head">
        <div>
          <span className="eyebrow">Cover</span>
          <h1>Insurance</h1>
          <p>
            Enrolled insurers write cover against a verified passport. Premiums move with the policy, claims carry
            pinned evidence and every settlement is an on-chain event
          </p>
        </div>
        <div className="flex wrap" style={{ gap: 10 }}>
          <button type="button" className="btn" onClick={() => setRefreshKey((value) => value + 1)}>
            <IconRefresh size={16} /> Refresh
          </button>
          <button type="button" className="btn" onClick={openRequest}>
            <IconPlus size={16} /> Request cover
          </button>
          <button type="button" className="btn" onClick={() => setClaimModal(true)}>
            File a claim
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setPolicyModal(true)}>
            <IconShield size={16} /> Issue policy
          </button>
        </div>
      </section>

      <HowItWorks
        items={[
          'Owners request cover against a verified asset',
          'Verifiers and admins review each request',
          'Approved cover is written by an enrolled insurer',
          'Claims move through review before payout',
        ]}
      />

      {error ? <div className="banner error">{error}</div> : null}

      {address && !canIssue ? (
        <Notice>
          Cover can only be written by an insurer enrolled on the registry, and {roles.admin ? (
            <>
              You administer this deployment, so you can enrol an insurer from{' '}
              <Link to="/admin">Admin → Insurance</Link>
            </>
          ) : (
            <>ask a registry administrator to enrol this address before issuing a policy</>
          )}
        </Notice>
      ) : null}

      <section className="grid-4">
        <div className="stat">
          <div className="stat-label">Active policies</div>
          <div className="stat-value">{loading ? '…' : formatNumber(stats?.activePolicies ?? 0)}</div>
          <div className="stat-foot">{formatNumber(stats?.policies ?? 0)} issued in total</div>
        </div>
        <div className="stat">
          <div className="stat-label">Total coverage</div>
          <div className="stat-value">{loading ? '…' : formatAmount(formatEther(stats?.coverage ?? 0n))}</div>
          <div className="stat-foot">{network?.nativeCurrency.symbol}</div>
        </div>
        <div className="stat">
          <div className="stat-label">Open claims</div>
          <div className="stat-value">{loading ? '…' : formatNumber(stats?.pendingClaims ?? 0)}</div>
          <div className="stat-foot">{formatNumber(stats?.claims ?? 0)} filed in total</div>
        </div>
        <div className="stat">
          <div className="stat-label">Paid out</div>
          <div className="stat-value">{loading ? '…' : formatAmount(formatEther(stats?.paid ?? 0n))}</div>
          <div className="stat-foot">{formatNumber(stats?.paidClaims ?? 0)} settled claims</div>
        </div>
      </section>

      <Tabs
        tabs={[
          { id: 'policies', label: 'Policies', count: policies.length },
          { id: 'requests', label: 'Requests', count: requests.filter((item) => item.status === 'pending').length },
          { id: 'claims', label: 'Claims', count: claims.length },
          { id: 'insurers', label: 'Insurers', count: insurers.length },
        ]}
        value={tab}
        onChange={(value) => setTab(value as any)}
      />

      {tab === 'policies' ? (
        policies.length === 0 ? (
          loading ? (
            <Loading label="Loading cover" />
          ) : (
            <EmptyState
              title="No policy has been written"
              description="An enrolled insurer issues cover against a verified passport: coverage, premium and a term are anchored on chain"
            />
          )
        ) : (
          <div className="rows card flush">
            {policies.map((policy) => {
              const state = expiry(policy)
              const remaining = policy.coverage - policy.claimed
              const mine = sameAddress(policy.holder, address)
              const writable = sameAddress(policy.insurer, address) || roles.admin
              return (
                <div key={policy.id} className="row">
                  <div style={{ minWidth: 0 }}>
                    <div className="flex wrap" style={{ gap: 8 }}>
                      <Link className="strong small" to={`/assets/${policy.assetId}`}>
                        Asset #{policy.assetId}
                      </Link>
                      <span className={`badge ${state.tone}`}>{state.label}</span>
                      {mine ? <span className="badge info">Yours</span> : null}
                      <span className="small faint">Policy #{policy.id}</span>
                    </div>
                    <div className="small faint">
                      Holder {shortAddress(policy.holder)} · insurer {insurerName(policy.insurer)} ·{' '}
                      {formatDate(policy.startAt)} → {formatDate(policy.endAt)}
                    </div>
                    <div className="small faint">
                      {formatAmount(formatEther(policy.claimed))} of {formatAmount(formatEther(policy.coverage))}{' '}
                      claimed · {formatAmount(formatEther(remaining))} {network?.nativeCurrency.symbol} left
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div className="small strong">
                      {formatAmount(formatEther(policy.coverage))} {network?.nativeCurrency.symbol}
                    </div>
                    <div className="small faint">premium {formatAmount(formatEther(policy.premium))}</div>
                    <div className="flex" style={{ gap: 6, marginTop: 6, justifyContent: 'flex-end' }}>
                      {mine && policy.active && policy.endAt * 1000 > Date.now() ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          disabled={!!busy}
                          onClick={() => {
                            setClaimPolicy(String(policy.id))
                            setClaimModal(true)
                          }}
                        >
                          File claim
                        </button>
                      ) : null}
                      {writable && policy.active ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          disabled={!!busy}
                          onClick={() => {
                            setCancelFor(policy)
                            setCancelNote('')
                          }}
                        >
                          Close cover
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )
      ) : null}

      {tab === 'claims' ? (
        claims.length === 0 ? (
          loading ? (
            <Loading label="Loading claims" />
          ) : (
            <EmptyState
              title="No claim has been filed"
              description="A policy holder submits an amount, a description and pinned evidence. The insurer then reviews, approves or rejects it"
            />
          )
        ) : (
          <div className="rows card flush">
            {claims.map((claim) => {
              const reviewer = sameAddress(claim.insurer, address) || roles.admin
              return (
                <div key={claim.id} className="row">
                  <div style={{ minWidth: 0 }}>
                    <div className="flex wrap" style={{ gap: 8 }}>
                      <span className="strong small">Claim #{claim.id}</span>
                      <span className={`badge ${claimTone(claim.status)}`}>{claimLabel(claim.status)}</span>
                      {sameAddress(claim.claimant, address) ? <span className="badge info">Yours</span> : null}
                    </div>
                    <div className="small faint">
                      Asset #{claim.assetId} · policy #{claim.policyId} · claimant {shortAddress(claim.claimant)} ·{' '}
                      {formatDate(claim.submittedAt)}
                    </div>
                    {claim.description ? (
                      <div className="small" style={{ marginTop: 4 }}>
                        {claim.description}
                      </div>
                    ) : null}
                    {claim.reviewNote ? <div className="small faint">Reviewer note: {claim.reviewNote}</div> : null}
                    {claim.evidenceCID ? (
                      <a
                        className="small"
                        href={gatewayUrl(claim.evidenceCID)}
                        target="_blank"
                        rel="noreferrer"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 4 }}
                      >
                        <IconExternal size={12} /> Evidence
                      </a>
                    ) : null}
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div className="small strong">
                      {formatAmount(formatEther(claim.amount))} {network?.nativeCurrency.symbol}
                    </div>
                    {reviewer ? (
                      <div className="flex wrap" style={{ gap: 6, marginTop: 6, justifyContent: 'flex-end' }}>
                        {(claim.status === 1 || claim.status === 2) ? (
                          <>
                            {claim.status === 1 ? (
                              <button
                                type="button"
                                className="btn btn-sm"
                                disabled={!!busy}
                                onClick={() =>
                                  run(
                                    'review',
                                    (contracts) => contracts.insurance.reviewClaim(claim.id, 'Documents under review'),
                                    'Claim moved to review',
                                  )
                                }
                              >
                                Start review
                              </button>
                            ) : null}
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              disabled={!!busy}
                              onClick={() => run('approve', (contracts) => contracts.insurance.approveClaim(claim.id), 'Claim approved')}
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              disabled={!!busy}
                              onClick={() => {
                                setRejectFor(claim)
                                setRejectNote('')
                              }}
                            >
                              Reject
                            </button>
                          </>
                        ) : null}
                        {claim.status === 3 ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            disabled={!!busy}
                            onClick={() => run('pay', (contracts) => contracts.insurance.payClaim(claim.id), 'Claim paid')}
                          >
                            Pay claim
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>
              )
            })}
          </div>
        )
      ) : null}

      {tab === 'requests' ? (
        requests.length === 0 ? (
          loading ? (
            <Loading label="Loading cover requests" />
          ) : (
            <EmptyState
              title="No cover request yet"
              description="An asset owner can request cover, then a verifier or administrator reviews it before an insurer writes the policy"
            />
          )
        ) : (
          <div className="rows card flush">
            {requests.map((request) => {
              const mine = sameAddress(request.requester, address)
              const canReview = Boolean(address) && (roles.admin || roles.verifier) && !mine
              return (
                <div key={request.id} className="row">
                  <div style={{ minWidth: 0 }}>
                    <div className="flex wrap" style={{ gap: 8 }}>
                      <Link className="strong small" to={`/assets/${request.assetId}`}>
                        Asset #{request.assetId}
                      </Link>
                      <span className={`badge ${requestTone(request.status)}`}>{requestLabel(request.status)}</span>
                      {mine ? <span className="badge info">Yours</span> : null}
                    </div>
                    <div className="small faint">
                      Requested by {shortAddress(request.requester)} on {formatDate(request.created)}
                    </div>
                    <div className="small">
                      {formatAmount(formatEther(BigInt(request.coverage)))} {network?.nativeCurrency.symbol} cover ·{' '}
                      {formatAmount(formatEther(BigInt(request.premium)))} premium · {formatNumber(request.durationDays)} days
                    </div>
                    {request.details ? <div className="small muted">{request.details}</div> : null}
                    {request.review?.note ? (
                      <div className="small faint">
                        {request.review.decision === 'approve' ? 'Approval' : 'Rejection'} note: {request.review.note}
                      </div>
                    ) : null}
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div className="flex" style={{ gap: 6, marginTop: 6, justifyContent: 'flex-end' }}>
                      {request.status === 'pending' && canReview ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            disabled={!!busy}
                            onClick={() => openReview(request, 'approve')}
                          >
                            <IconCheck size={14} /> Approve
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            disabled={!!busy}
                            onClick={() => openReview(request, 'reject')}
                          >
                            <IconClose size={14} /> Reject
                          </button>
                        </>
                      ) : null}
                      {request.status === 'pending' && mine ? (
                        <span className="small faint">Waiting for review</span>
                      ) : null}
                      {request.status === 'approved' && canIssue ? (
                        <button type="button" className="btn btn-sm" disabled={!!busy} onClick={() => openIssueFromRequest(request)}>
                          Write policy
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )
      ) : null}

      {tab === 'insurers' ? (
        insurers.length === 0 ? (
          loading ? (
            <Loading label="Loading insurers" />
          ) : (
            <EmptyState
              title="No insurer enrolled"
              description="A registry administrator enrols insurers with a licence, capacity and an underwriting float"
            />
          )
        ) : (
          <div className="grid-2" style={{ alignItems: 'start' }}>
            {insurers.map((item) => {
              const isSelf = sameAddress(item.account, address)
              return (
                <div key={item.account} className="card">
                  <div className="flex between" style={{ gap: 10 }}>
                    <div style={{ minWidth: 0 }}>
                      <div className="flex wrap" style={{ gap: 8 }}>
                        <span className="strong">{item.name || shortAddress(item.account)}</span>
                        <span className={`badge ${item.active ? 'ok' : 'neutral'}`}>
                          {item.active ? 'Active' : 'Inactive'}
                        </span>
                        {isSelf ? <span className="badge info">You</span> : null}
                      </div>
                      <div className="small faint">
                        {item.license || 'No licence recorded'} · {shortAddress(item.account)}
                      </div>
                    </div>
                    <IconShield size={18} />
                  </div>

                  <div className="grid-2" style={{ gap: 10, marginTop: 12 }}>
                    <div>
                      <div className="small faint">Capacity</div>
                      <div className="small strong">
                        {formatAmount(formatEther(item.capacity))} {network?.nativeCurrency.symbol}
                      </div>
                    </div>
                    <div>
                      <div className="small faint">Underwriting float</div>
                      <div className="small strong">
                        {formatAmount(formatEther(item.funds))} {network?.nativeCurrency.symbol}
                      </div>
                    </div>
                    <div>
                      <div className="small faint">Policies</div>
                      <div className="small strong">{formatNumber(item.policiesIssued)}</div>
                    </div>
                    <div>
                      <div className="small faint">Claims paid</div>
                      <div className="small strong">
                        {formatAmount(formatEther(item.claimsPaid))} {network?.nativeCurrency.symbol}
                      </div>
                    </div>
                  </div>

                  {isSelf ? (
                    <div className="flex wrap" style={{ gap: 8, marginTop: 12 }}>
                      <input
                        value={fundAmount}
                        onChange={(event) => setFundAmount(event.target.value)}
                        placeholder="0.5"
                        inputMode="decimal"
                        style={{ maxWidth: 120 }}
                        aria-label="Amount"
                      />
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        disabled={!!busy}
                        onClick={() => fundInsurer(fundAmount)}
                      >
                        Fund
                      </button>
                      <button type="button" className="btn btn-sm" disabled={!!busy} onClick={() => withdraw(fundAmount)}>
                        Withdraw
                      </button>
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>
        )
      ) : null}

      {address && myPolicies.length > 0 ? (
        <Notice>
          You hold {myPolicies.length} {myPolicies.length === 1 ? 'policy' : 'policies'} ({activePolicies.filter((policy) => sameAddress(policy.holder, address)).length}{' '}
          active) and have filed {myClaims.length} {myClaims.length === 1 ? 'claim' : 'claims'}.
        </Notice>
      ) : null}

      <Modal
        open={policyModal}
        title="Issue a policy"
        subtitle="Cover is written against a verified passport by an enrolled insurer"
        onClose={() => setPolicyModal(false)}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setPolicyModal(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={issuePolicy}
              disabled={busy === 'issue' || !canIssue || !lookup.asset}
            >
              {busy === 'issue' ? <span className="spinner" /> : null} Issue policy
            </button>
          </>
        }
      >
        {!canIssue ? (
          <Notice tone="warn">
            {address
              ? 'This wallet is not an active insurer, so the registry will reject the transaction'
              : 'Connect the insurer wallet that will carry this policy'}
          </Notice>
        ) : null}
        <div className="form-grid">
          <Field label="Asset ID" required hint="the passport that carries cover">
            <input
              value={assetId}
              onChange={(event) => setAssetId(event.target.value.replace(/\D/g, ''))}
              placeholder="1"
              inputMode="numeric"
            />
          </Field>
          <Field label="Holder" required hint="owner of the passport">
            <input value={holder} onChange={(event) => setHolder(event.target.value)} placeholder="0x…" />
          </Field>
          <Field label="Coverage" required hint={network?.nativeCurrency.symbol}>
            <input value={coverage} onChange={(event) => setCoverage(event.target.value)} placeholder="10" inputMode="decimal" />
          </Field>
          <Field label="Premium" required hint="sent with the transaction">
            <input value={premium} onChange={(event) => setPremium(event.target.value)} placeholder="0.2" inputMode="decimal" />
          </Field>
          <Field label="Term" required hint="days">
            <input value={days} onChange={(event) => setDays(event.target.value.replace(/\D/g, ''))} placeholder="365" inputMode="numeric" />
          </Field>
          <div className="span-2">
            {lookup.loading ? <span className="small faint">Reading passport…</span> : null}
            {lookup.error ? <span className="small" style={{ color: 'var(--danger)' }}>{lookup.error}</span> : null}
            {lookup.asset ? (
              <div className="small">
                <strong>{lookup.asset.name}</strong> · {lookup.asset.assetRef} · owner {shortAddress(lookup.asset.owner)} ·{' '}
                {lookup.asset.verified && lookup.asset.status === 1
                  ? 'verified and active'
                  : !lookup.asset.verified
                    ? 'waiting for a verifier'
                    : 'not active'}
              </div>
            ) : null}
          </div>
        </div>
      </Modal>

      <Modal
        open={requestModal}
        title="Request cover"
        subtitle="Send the terms to the insurance desk for review"
        onClose={() => setRequestModal(false)}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setRequestModal(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={submitRequest}
              disabled={busy === 'request' || !reqLookup.asset || !reqCoverage || !reqPremium || !reqDays}
            >
              {busy === 'request' ? <span className="spinner" /> : null} Send request
            </button>
          </>
        }
      >
        <div className="form-grid">
          <Field label="Asset ID" required hint="a passport you own">
            <input
              value={reqAssetId}
              onChange={(event) => setReqAssetId(event.target.value.replace(/\D/g, ''))}
              placeholder="1"
              inputMode="numeric"
            />
          </Field>
          <Field label="Coverage" required hint={network?.nativeCurrency.symbol}>
            <input value={reqCoverage} onChange={(event) => setReqCoverage(event.target.value)} placeholder="10" inputMode="decimal" />
          </Field>
          <Field label="Premium" required hint="what the cover costs">
            <input value={reqPremium} onChange={(event) => setReqPremium(event.target.value)} placeholder="0.2" inputMode="decimal" />
          </Field>
          <Field label="Term" required hint="days">
            <input value={reqDays} onChange={(event) => setReqDays(event.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="365" inputMode="numeric" />
          </Field>
          <Field label="Details" className="span-2" hint="optional context for the reviewer">
            <textarea
              rows={3}
              maxLength={500}
              value={reqDetails}
              onChange={(event) => setReqDetails(event.target.value)}
              placeholder="What should the reviewer know about this cover"
            />
          </Field>
          <div className="span-2">
            {reqLookup.loading ? <span className="small faint">Reading passport…</span> : null}
            {reqLookup.error ? <span className="small" style={{ color: 'var(--danger)' }}>{reqLookup.error}</span> : null}
            {reqLookup.asset ? (
              <div className="small">
                {reqLookup.asset.name} · owner {shortAddress(reqLookup.asset.owner)} ·{' '}
                {reqLookup.asset.verified && reqLookup.asset.status === 1
                  ? 'verified and active'
                  : !reqLookup.asset.verified
                    ? 'waiting for a verifier'
                    : 'not active'}
                {address && !sameAddress(reqLookup.asset.owner, address) ? (
                  <div style={{ color: 'var(--danger)' }}>Only the asset owner can request cover</div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(reviewFor)}
        title={reviewDecision === 'approve' ? 'Approve cover request' : 'Reject cover request'}
        subtitle={`Asset #${reviewFor?.assetId ?? ''} requested by ${shortAddress(reviewFor?.requester ?? '')}`}
        onClose={() => setReviewFor(null)}
        width={480}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setReviewFor(null)}>
              Cancel
            </button>
            <button
              type="button"
              className={reviewDecision === 'approve' ? 'btn btn-primary' : 'btn btn-danger'}
              onClick={sendReview}
              disabled={busy === 'review'}
            >
              {busy === 'review' ? <span className="spinner" /> : null}{' '}
              {reviewDecision === 'approve' ? 'Approve request' : 'Reject request'}
            </button>
          </>
        }
      >
        <div className="stack" style={{ gap: 12 }}>
          <div className="small">
            {formatAmount(formatEther(BigInt(reviewFor?.coverage ?? '0')))} {network?.nativeCurrency.symbol} cover ·{' '}
            {formatAmount(formatEther(BigInt(reviewFor?.premium ?? '0')))} premium · {formatNumber(reviewFor?.durationDays ?? 0)} days
          </div>
          <Field label="Note" required={reviewDecision === 'reject'} hint={reviewDecision === 'approve' ? 'optional' : 'shown to the owner'}>
            <textarea
              rows={3}
              value={reviewNote}
              onChange={(event) => setReviewNote(event.target.value)}
              placeholder={reviewDecision === 'approve' ? 'Cover looks good' : 'Explain what needs to change'}
            />
          </Field>
        </div>
      </Modal>

      <Modal
        open={claimModal}
        title="File a claim"
        subtitle="Evidence is pinned and referenced from the claim record"
        onClose={() => setClaimModal(false)}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setClaimModal(false)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={fileClaim} disabled={busy === 'claim'}>
              {busy === 'claim' ? <span className="spinner" /> : null} Submit claim
            </button>
          </>
        }
      >
        <div className="form-grid">
          <Field label="Policy ID" required hint="a policy you hold">
            <input
              value={claimPolicy}
              onChange={(event) => setClaimPolicy(event.target.value.replace(/\D/g, ''))}
              placeholder="1"
              inputMode="numeric"
            />
          </Field>
          <Field label="Claim amount" required hint={network?.nativeCurrency.symbol}>
            <input value={claimAmount} onChange={(event) => setClaimAmount(event.target.value)} placeholder="1.5" inputMode="decimal" />
          </Field>
          <Field label="What happened" className="span-2">
            <textarea
              rows={3}
              value={claimDescription}
              onChange={(event) => setClaimDescription(event.target.value)}
              placeholder="Describe the loss and the documentation you attached"
            />
          </Field>
          <div className="span-2">
            <label className="field">
              <span className="small muted">Evidence</span>
              <span className="flex wrap" style={{ gap: 10 }}>
                <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
                  <IconUpload size={14} /> {uploading ? `Uploading ${uploading}%` : 'Upload evidence'}
                  <input
                    type="file"
                    hidden
                    onChange={(event) => {
                      const file = event.target.files?.[0]
                      if (file) void uploadEvidence(file)
                      event.target.value = ''
                    }}
                  />
                </label>
                {evidence ? (
                  <span className="small mono">{evidence.name}</span>
                ) : (
                  <span className="small faint">Required, PDF or image</span>
                )}
              </span>
            </label>
          </div>
        </div>
      </Modal>

      <Modal
        open={!!rejectFor}
        title={`Reject claim #${rejectFor?.id ?? ''}`}
        subtitle="The reason is stored on chain and shown to the claimant"
        onClose={() => setRejectFor(null)}
        width={460}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setRejectFor(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-danger" onClick={rejectClaim} disabled={busy === 'reject'}>
              {busy === 'reject' ? <span className="spinner" /> : null} Reject claim
            </button>
          </>
        }
      >
        <Field label="Reason" required>
          <textarea rows={3} value={rejectNote} onChange={(event) => setRejectNote(event.target.value)} placeholder="Missing fire brigade report" />
        </Field>
      </Modal>

      <Modal
        open={!!cancelFor}
        title={`Close policy #${cancelFor?.id ?? ''}`}
        subtitle="Cover ends immediately and the remaining capacity is released"
        onClose={() => setCancelFor(null)}
        width={460}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setCancelFor(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-danger" onClick={cancelPolicy} disabled={busy === 'cancel'}>
              {busy === 'cancel' ? <span className="spinner" /> : null} Close policy
            </button>
          </>
        }
      >
        <Field label="Note" hint="optional, recorded on chain">
          <input value={cancelNote} onChange={(event) => setCancelNote(event.target.value)} placeholder="Policy replaced by renewal" />
        </Field>
      </Modal>
    </div>
  )
}
