# AssetPass

AssetPass gives a real-world object a passport that lives on a blockchain and anyone can check
You describe the thing once, add photographs and the paperwork that came with it, and from then
on the object has a permanent record: who registered it, who inspected it, who owns it today,
where it has been traded, and whether somebody is currently insuring it

This is a working product rather than a prototype. The four contracts are deployed and verified
on LitVM LiteForge Testnet, the interface is served from a Cloudflare Worker, and uploaded files
are stored in a storage layer that belongs to this project instead of a public IPFS gateway that
might vanish next year

- dApp: <https://assetpass.pages.dev>
- Network: LitVM LiteForge Testnet, chain id `4441`, gas token `zkLTC`
- Explorer: <https://explorer.testnet.liteforge.zeeve.net>

The Worker serves the single-page app and also hosts the storage and review API that the app
writes to. `public/deployment.json` points every build at it, so the interface and its data stay in
step

Built and maintained by **ROYA**

## Contents

- [What it does](#what-it-does)
- [Architecture](#architecture)
- [Contracts](#contracts)
- [Wallets](#wallets)
- [Insurance desk](#insurance-desk)
- [Taxonomy](#taxonomy)
- [Testing Library](#testing-library)
- [Storage endpoint](#storage-endpoint)
- [Submission API](#submission-api)
- [Metadata schema](#metadata-schema)
- [How an asset gets verified](#how-an-asset-gets-verified)
- [Gas](#gas)
- [Running it locally](#running-it-locally)
- [Deploying](#deploying)
- [Tests and checks](#tests-and-checks)
- [Operational notes](#operational-notes)
- [Roadmap](#roadmap)
- [License](#license)

## What it does

**Registration.** A guided wizard collects the asset reference, name, category and type, the
owner address, technical specifications (as many label/value/unit rows as you need), optional
manufacturer details and up to eight photographs. Images are resized and compressed in the
browser, EXIF metadata is stripped, and every file is uploaded and pinned before the transaction
is signed, so a failed upload never costs gas

**Image handling.** Each thumbnail has its own `Replace` and `Remove` actions. Replacing swaps the
file inside the same slot, keeps the cover/gallery role and resets the upload state so the new
file is pinned separately. Removing the cover promotes the next image automatically, and the grid
keeps a clear empty state instead of collapsing

**Passport.** Registration mints an ERC-721 token to the owner. The token URI resolves to a
self-contained metadata document: ERC-721 fields for wallets and marketplaces plus a structured
`technical` block with specs, documents, location and provenance

**Verification.** Addresses holding `VERIFIER_ROLE` (or the admin role) can attest an asset, flag
it, or revoke a passport. Every decision is an on-chain event, so the audit trail is the chain
itself and nothing has to be trusted to a private database

**Marketplace.** Assets can be listed at a price, updated, delisted and purchased. Fees are set in
basis points and paid to the fee recipient chosen at deployment. Ownership moves through the
registry and the passport together, so the two records never disagree

**Insurance.** Insurers with a declared capacity can issue policies against a verified, active
asset. The premium is paid in the same transaction that creates the policy; the holder can then
file a claim with evidence, and the insurer reviews, approves, rejects with a note, or pays out
Capacity can be topped up and withdrawn, and the admin console can enrol, suspend or remove an
insurer

**Admin and verifier consoles.** Taxonomy, verifiers, insurers, pause switches and fee changes are
all ordinary transactions. There is no hidden backend that quietly edits state

**Inspector.** Paste any metadata CID or transaction hash and the app fetches the document,
validates it against the schema and shows what the chain says about it

## Architecture

```
Browser ──ethers v6──► RPC (LitVM) ──► AssetRegistry / AssetPassport
   │                                     AssetMarketplace / AssetInsurance
   │
   └──upload──► Cloudflare Worker ──► Durable Object (SQLite) ──► /ipfs/:cid gateway
```

The frontend is a static SPA. Reads go through an RPC provider, so a visitor can browse the whole
registry without connecting a wallet; a signature is requested only when something has to be
written. Content is addressed by CIDv1 (raw, sha2-256) computed inside the worker, which means
uploading the same file twice returns the same address and writes it once

### Repository layout

```
.
├─ contracts/                Solidity sources, vendored OpenZeppelin, compile script
├─ public/
│  ├─ deployment.json        Networks, contract addresses and storage endpoint
│  ├─ testing-library/       Six sample records, each with photographs, PDFs, asset.json
│  └─ verify/                Standard JSON input used for explorer verification
├─ scripts/
│  ├─ check-contracts.mjs    ABI / artifact / deployment.json consistency check
│  ├─ build-library.py       Rebuilds the sample photographs, PDFs and manifests
│  └─ register-library.mjs   Signs sample records and sends them to the review queue
├─ src/
│  ├─ abi/                   Contract ABIs as JSON
│  ├─ components/            Shell, wallet button, uploaders, wizard, review modal, primitives
│  ├─ lib/
│  │  ├─ wallet.tsx          EIP-6963 discovery, connection state, roles
│  │  ├─ walletconnect.ts    WalletConnect session for browsers without an extension
│  │  ├─ deployment.ts       Config loading, browser overrides
│  │  ├─ contracts.ts        Providers, read/write contract handles
│  │  ├─ gas.ts              Minimal gas quoting for every write
│  │  ├─ metadata.ts         assetpass/asset@2 builder and validator
│  │  ├─ ipfs.ts             Upload client, gateway URLs, endpoint failover
│  │  ├─ upload.ts           Draft state, image replacement, sequential uploads
│  │  ├─ review.ts           Submission client: sign, list, withdraw, decide
│  │  ├─ library.ts          Sample-record loader and wizard prefill
│  │  ├─ taxonomy.ts         Categories and asset types offered at registration
│  │  └─ api.ts              Typed contract reads
│  └─ pages/                 Dashboard, assets, detail, marketplace, insurance, verifier,
│                            admin, inspector, testing library
└─ worker/
   ├─ wrangler.toml
   └─ src/
      ├─ index.ts            Upload API, content gateway, SPA fallback, headers, limits
      └─ review.ts           Submission queue, signature checks, review decisions
```

## Contracts

| Contract | Address | Size |
| --- | --- | --- |
| AssetRegistry | `0xD2898B87667AD0eF7efea08F4b00C544BFE739e0` | 16,688 B |
| AssetPassport | `0x0dc494EA5e526d2d7F4503580Cd3F6c65a0B1999` | 6,716 B |
| AssetMarketplace | `0x13d3f9a5c1Bf513548e37129C0Cb24720a10D14f` | 6,848 B |
| AssetInsurance | `0x3d102a78184EB394B0c28F96a3AF6EfC253704A0` | 13,289 B |

Deployed from `0x7a5d72d2B9aA5345802511c4C49EEc8E86826192` at block `79808725`. All four report a
full source match on the explorer, not a partial one, and they are wired to each other: the
registry knows the passport and the marketplace, the marketplace and the insurance contract read
from the registry, and the passport grants `MINTER_ROLE` to the registry so a passport can only be
minted as part of a registration

Compiler settings used for both deployment and verification:

```
solc 0.8.24+commit.e11b9ed9
optimizer enabled, 200 runs
viaIR enabled
evmVersion shanghai
metadata.bytecodeHash ipfs
```

The metadata hash is embedded on purpose: with it the explorer can compare full bytecode and
report a verified match instead of a bytecode-only match

`contracts/build.js` reproduces the bytecode from source, and
`public/verify/standard-json-input.json` is the exact input the explorer needs if a contract ever
has to be verified again. `npm run check:contracts` fails the build whenever an ABI, an artifact
and `public/deployment.json` drift apart

### Roles

| Role | Held by | Can |
| --- | --- | --- |
| `DEFAULT_ADMIN_ROLE` | the deploying wallet, or a multisig it hands over to | Enrol and suspend verifiers, publish or remove categories and asset types, set fees and insurers, point the registry at a passport or marketplace, pause, lock, revoke and archive assets |
| `VERIFIER_ROLE` | the accounts enrolled through `addVerifier` | Register an asset (which counts as attesting it), verify an active asset, update metadata |
| `MINTER_ROLE` | the registry contract | Mint the passport for an asset, granted by `setPassport` |
| Insurer | accounts enabled on `AssetInsurance` | Issue, review and settle cover for verified assets |

Three rules keep this honest:

- **Separation of duties.** The administrator wallet is not the operational approver. Keep it cold,
  connect it only to enrol verifiers, publish taxonomy, change fees or pause, and use a dedicated
  wallet for daily review work. A single key that can both approve assets and rewrite the taxonomy
  is the setup an auditor flags first
- **Two verifiers at least.** `removeVerifier` and `setVerifierStatus` exist so a compromised wallet
  can be suspended without a redeploy; enrolling two means one lost key never stops the queue
- **No self-review.** The review endpoint refuses a decision when the reviewer address equals the
  submitter address, and the interface hides both buttons in that case. The contract cannot enforce
  this, because it never sees the submission, so it is enforced where the queue lives

### Administrator duties

The list below is the whole operational surface of the admin role; nothing outside it needs the
administrator key

| Duty | When | Where |
| --- | --- | --- |
| Enrol verifiers with a name and region | Once at launch, and whenever a reviewer joins or leaves | Admin → Verifiers |
| Suspend or re-activate a verifier | Key compromise, staff change, holiday cover | Admin → Verifiers |
| Publish the taxonomy the form offers | After a fresh deployment, or when a new type is added | Admin → Taxonomy |
| Enable insurers and set their capacity | When an underwriting desk is onboarded | Admin → Insurance |
| Set fees and protocol switches, pause the registry | Deliberate changes and incidents only | Admin → Protocol |
| Lock, unlock, revoke or archive an asset | Disputed title, fraud, court order | Asset page, administrator actions |

Routine approvals are **not** on that list on purpose. If an administrator is approving submissions
day to day, the verifier set is not doing its job

### Enrolment runbook

1. Connect the administrator wallet on `/admin`
2. Admin → Verifiers: paste the reviewer address, a display name and a region, then sign
   `addVerifier`. Each enrolment is a transaction and emits `VerifierAdded`
3. Ask the reviewer to open `/verifier` and connect. The page shows their record, their region and
   their attestation count; submissions appear as cards
4. Approving a submission sends `registerAsset` from the reviewer wallet, so the passport is minted
   to the owner and the asset is verified in the same transaction. Rejecting only writes a note
   into the queue and costs no gas
5. To retire a reviewer, open Admin → Verifiers and suspend the account. Their past attestations
   stay in the history; their ability to sign new ones stops immediately

### Handing the admin role to a multisig

`DEFAULT_ADMIN_ROLE` can be granted to a Safe or any multisig, and the deployer key can renounce it
afterwards, so the highest privilege in the system needs several signatures. Grant the role first,
confirm the multisig can transact on chain `4441`, and only then renounce. Nothing in the interface
assumes the administrator is a single EOA: the Admin page simply checks the role of the connected
address

## Wallets

Wallets are discovered through EIP-6963, so every installed extension announces itself with its
own name and icon instead of whichever one won the `window.ethereum` race. Where a browser still
only exposes the legacy injected object, the app falls back to it after a short delay

The connect button is a picker: it lists what is installed, shows the brand, and offers a link to
download a wallet when nothing answers. Once connected it shows the wallet name and icon, the
short address with a copy button, the network and the roles the address holds. From the same menu
you can copy the address, open it in the explorer, switch account, switch network (the chain is
added automatically when the wallet does not know it yet) and disconnect

WalletConnect appears in the same picker for anyone browsing without an extension, which is the
usual case on a phone. Choosing it opens the official WalletConnect dialog, so the visitor either
picks a wallet from the list or pairs one by scanning the code, and the session then runs in the
browser that is already open. Registering an asset, reviewing a submission and every other signed
action continue in that same tab, with no app switch and nothing to install

The session is exposed as a standard EIP-1193 provider, so the address, roles, network check,
account switch and disconnect flow behave exactly as they do for an extension. The relay needs a
project id: set `walletConnect.projectId` in `public/deployment.json`, or provide
`VITE_WALLETCONNECT_PROJECT_ID` at build time, and the option appears. When no project id is
present the picker leaves WalletConnect out and extension discovery works as before

Disconnect is a real disconnect. It clears the address, signer, provider, chain id and cached
roles from memory, removes the `assetpass.wallet.connected` and `assetpass.wallet.id` keys from
local storage, and asks the extension to revoke this site's permission. A visitor who pressed
Disconnect is never silently reconnected on the next page load; the stored opt-in flag is what
drives reconnect, and that flag is gone. Only wallets that keep handing an account back without
asking need the extension-side revocation, which is exactly what the extra call covers

## Insurance desk

`AssetInsurance` keeps its own capacity per insurer. To issue cover the caller must be an active
insurer with enough free capacity, the asset must exist, be verified and be `Active`, the holder
must be the current registry owner, and `msg.value` must equal the premium, and the contract checks
all of that rather than trusting the form

The interface mirrors those rules instead of guessing: the insurer panel only appears for an
address the contract recognises, the asset is looked up before a policy can be drafted, evidence is
required before a claim can be filed, and a policy shows `Pending`, `In review`, `Approved`,
`Rejected` or `Paid` straight from the chain. Review, approve, reject-with-note, pay out and close
are separate actions, and a modal only closes once the transaction is actually mined, so a rejected
signature leaves the form open with the reason still in it

## Taxonomy

The registry only accepts a category and asset type it already knows about, so the form and the
chain have to agree. The interface ships twelve categories and fifty types:

| Category | Asset types |
| --- | --- |
| Precious Metals & Commodities | Gold, Silver, Platinum, Palladium, Crude Oil |
| Real Estate | Residential, Commercial, Industrial, Hospitality, Land |
| Financial Instruments | Bonds, Equities, Funds, Private credit |
| Agriculture & Livestock | Farmland, Crops, Livestock, Orchards, Cold storage |
| Industrial Equipment | Heavy machinery, Robotics, Medical equipment, CNC tooling, Process plant |
| Energy Assets | Solar array, Wind farm, Power grid, Battery storage, Hydro plant |
| Vehicles and Fleets | Commercial vehicle, Passenger fleet, Motorcycles, Trailers |
| Aviation & Marine | Aircraft, Helicopter, Yacht, Marine vessel |
| Collectibles & Art | Artwork, Sculpture, Antiques, Memorabilia |
| Watches & Jewellery | Watches, Jewellery, Gemstones |
| Technology Hardware | Servers, Network equipment, Telecom equipment |
| Litecoin Native Assets | LTC-20, Runes, Ordinals |

The list lives in `src/lib/taxonomy.ts`. Ids are stable slugs: renaming a label is safe, changing
an id creates a new on-chain entry. When the registry is missing something the form offers, for
example on a fresh deployment, the Admin → Taxonomy page publishes the missing categories and types in
one pass

## Testing Library

`/testing-library` is a working set of complete sample records. Nothing in a record belongs to a
person, and the files are served from `public/testing-library/<slug>/` together with an `asset.json`
manifest and an `index.json` catalogue

| Slug | Reference | Record |
| --- | --- | --- |
| `gold-bullion-1kg` | AP-AU-1002 | 1 kg cast gold bar, assay card and custody history |
| `rooftop-solar-248kwp` | AP-SOL-2204 | 248 kWp rooftop array, commissioning and yield records |
| `five-axis-cnc-kx800` | AP-CNC-3310 | Five-axis machining centre with calibration log |
| `feeder-container-vessel` | AP-MRV-7002 | 1,850 TEU feeder container vessel, class and survey papers |
| `steel-chronograph-1968` | AP-WCH-9009 | 1968 steel chronograph with service book and provenance |
| `lisbon-apartment-t3` | AP-RES-4413 | Three-room apartment with deed, energy certificate and survey |

Each record carries two photographs, three PDFs, eight specifications and an inspection record
(date, body, result, note)

Every record supports three actions:

- **Use this asset** sends `?register=1&library=<slug>` to `/assets`. The registration wizard opens
  with the identity fields, category, asset type, description, manufacturer, model, serial number,
  year, condition, location, inspection record (date, body, result, note), specifications,
  photographs and documents already filled in. The images and PDFs are fetched from the library and attached as
  `File` objects, so nothing is downloaded or uploaded by hand before the form opens; the CID
  uploads happen when the form is submitted. Two optional fields stay empty on purpose: **Owner**,
  because it belongs to the person registering and defaults to their connected wallet, and
  **External URL**, because a link has to point at a page that actually exists
- **Refresh random asset** switches to a different record, never the one already on screen
- **PDF** opens a document in a new tab so a reviewer can read it before registering

A record disappears from the library once it has been used from this browser or its reference already
exists on chain, so an approved record cannot be registered twice. Another available record opens
automatically in its place

The category and type keys in each manifest match the taxonomy published on chain
(`precious-metals-commodities/gold`, `energy/solar-array`, and so on). If a record points at a
category that is missing from the registry, the wizard leaves the field empty and the validation
message explains what to pick instead

`scripts/build-library.py` regenerates the library: it composes the photographs, renders the three
PDFs per record with a shared layout, and writes both the manifests and the index. It is a plain
Python script with no third-party dependency

Owners can withdraw a pending submission from **Assets → Your submissions → Withdraw**. The action is
signed by the owning wallet, removes the record from the queue and frees the reference for a corrected
submission

To register library records from the command line, run

```bash
VERIFIER_PRIVATE_KEY=0x… node scripts/register-library.mjs gold-bullion-1kg lisbon-apartment-t3
```

The registry only accepts `registerAsset` from an account holding `VERIFIER_ROLE` or
`DEFAULT_ADMIN_ROLE`; without a key the script runs as a dry run and prints exactly what it would
upload and send

## Storage endpoint

Images, documents and metadata are written to the storage worker before the transaction is sent. The
endpoint is resolved at boot from the `storage` block in `public/deployment.json`:

```json
"storage": {
  "uploadBase": "https://storage.example.com",
  "gatewayBase": "",
  "fallbackUploadBases": [],
  "proxyTemplate": ""
}
```

`uploadBase` is tried first, then each entry in `fallbackUploadBases`, then the same origin as a last
resort. A `proxyTemplate` containing `{url}` wraps every candidate, which is the escape hatch for
networks where the worker hostname is filtered; the app also remembers the last healthy endpoint in
`localStorage`

**Client addresses.** The worker relies on Cloudflare's `cf-connecting-ip` header, falling back to the
first `x-forwarded-for` hop. It never blocks a country or a provider: addresses are only used to count
uploads and submissions per ten minutes, and those limits are generous (600 uploads, 180 submissions
by default, tuned with `RATE_LIMIT_UPLOADS` and `RATE_LIMIT_SUBMISSIONS`). Requests that arrive without
any client address are not rate limited at all, so shared networks, carrier-grade NAT and proxy
setups cannot lock users out

## Metadata schema

`schema: "assetpass/asset@2"`

```jsonc
{
  "schema": "assetpass/asset@2",
  "name": "…",
  "description": "…",
  "image": "ipfs://<cid of the cover>",
  "external_url": "…",
  "reference": "AP-AU-1002",
  "category": { "key": "precious-metals-commodities", "label": "Precious Metals & Commodities" },
  "assetType": { "key": "gold", "label": "Gold" },
  "images": [{ "cid": "…", "role": "main", "order": 0, "caption": "…" }],
  "attributes": [{ "trait_type": "Category", "value": "…" }],
  "properties": {
    "technical_specs": [{ "label": "…", "value": "…", "unit": "…" }],
    "documents": [{ "name": "…", "cid": "…", "mime": "application/pdf", "size": 0 }],
    "identity": { "manufacturer": "…", "model": "…", "serial_number": "…", "year": "…", "condition": "…" },
    "location": { "country": "…", "city": "…" },
    "inspection": { "date": "2026-09-18", "body": "Swiss Assay Bureau", "result": "pass", "note": "…" },
    "registry": {
      "contract_standard": "ERC-721",
      "metadata_standard": "ERC721 Metadata JSON",
      "network": "LitVM LiteForge Testnet",
      "owner": "0x…",
      "token_id": ""
    }
  },
  "documents": [{ "name": "…", "cid": "…", "mime": "application/pdf", "size": 0 }],
  "network": "LitVM LiteForge Testnet",
  "createdAt": "2026-12-10T16:00:00.000Z"
}
```

Wallets and marketplaces read the ERC-721 fields (`name`, `description`, `image`, `attributes`);
`properties` is what makes the record useful to an engineer, an insurer or a buyer. `inspection` is
only written when at least one of its four values is present, `attributes` carry one trait per
technical spec so filters keep working, and every CID is a raw CIDv1 over sha2-256 of the file

## Submission API

The review queue is served by the worker, not by a database anyone can write to. Every request is
authorised by a wallet signature over a fixed message, so the worker never holds a private key and
a stolen URL is useless on its own

| Method and path | Purpose |
| --- | --- |
| `POST /api/upload` | Multipart `file` plus `kind` (`image`, `document`, `metadata`). Returns `cid`, `uri`, `size`, `sha256` |
| `GET /ipfs/<cid>` | Serves a stored object with its recorded content type, edge cached |
| `POST /api/submissions` | Sends an asset for review |
| `GET /api/submissions?status=pending` | Queue listing, optionally filtered with `submitter=0x…` |
| `GET /api/submissions/<id>` | One submission with its draft and review result |
| `POST /api/submissions/<id>/review` | Approve with a transaction hash, or reject with a reason |
| `DELETE /api/submissions/<id>` | Owner withdraws a submission that is still pending |
| `GET /api/health` | Object count, byte count and the configured upload ceiling |

Signature messages, exactly as hashed by `personal_sign`:

```
AssetPass submission

Reference: <reference>
Name: <name>
Draft: <sha256 hex of the draft JSON string>
Issued: <ISO 8601, accepted for 15 minutes>

AssetPass review

Submission: <id>
Decision: <approve|reject>
Transaction|Reason: <tx hash or reason>
Issued: <ISO 8601>

AssetPass cancel

Submission: <id>
Issued: <ISO 8601>
```

The worker recovers the signer from each signature and compares it with the address in the payload
before it does anything. A review is only accepted from an address that holds `VERIFIER_ROLE` or
`ADMIN_ROLE` on the registry, and an approval must carry a transaction hash whose receipt exists,
succeeded, was sent by the same reviewer and contains an `AssetRegistered` event from the registry
A submission is capped at 64 KB of JSON, 25 pending items per wallet, and one pending item per
reference, so a resubmission needs the old one withdrawn or reviewed first. A reviewer cannot decide
on a submission their own wallet sent, and an approval is rejected unless the registration event in
that transaction carries the same reference and the same owner as the submission

## How an asset gets verified

Anyone with a wallet can send an asset in. They fill in the form, add photos and papers, and sign
the submission with their wallet; that signature costs nothing and proves who sent it. Nothing
goes on chain at this point

The submission appears in the queue on the Verifier page as a card with the cover photo and the
main facts. A verifier opens it, reads the photos and documents, fixes small mistakes if there are
any (a typo in the name, the wrong type, a blurry extra photo) and then approves or rejects it
Approving registers the asset from the verifier wallet, so it comes out verified straight away
Rejecting needs a short note, and the owner sees that note on the Assets page

Reviews are done by people, so it can take a few hours. The queue lives in the same worker that
stores the files; the worker verifies every signature and asks the registry whether the reviewer
really holds a verifier or admin role before it accepts a decision

**Who can approve today.** The registry currently has no enrolled verifiers, so `totalVerifiers()`
is zero and the only address that can approve a submission is the deployer wallet
`0x7a5d72d2B9aA5345802511c4C49EEc8E86826192`. To add reviewers, connect that wallet and grant
`VERIFIER_ROLE` from Admin → Roles; until then a pending submission stays pending no matter who
opens the Verifier page. Nothing in the flow pretends otherwise: the queue only renders for an enrolled
verifier or an administrator, and the decide buttons only appear for an address that holds the role

**Withdrawing.** An owner can take a pending submission back from **Assets → Your submissions →
Withdraw**. The request is signed by their wallet, the row is deleted from the queue, and the
reference becomes available again for a corrected submission. This is the intended path after a
rejection or a change of mind, since one pending item per reference is allowed

## Gas

Every write goes through `src/lib/gas.ts` instead of the wallet's default proposal. Wallets
routinely suggest a fee cap of twice the base fee and a gas limit with a wide margin, which on a
chain with a flat `0.01 gwei` base fee means paying roughly double for nothing. The helper quotes
each call against the node:

- gas limit = `estimateGas` + 20% headroom, never below 21,000
- fee cap = base fee + priority tip, plus the 12.5% one-block headroom the protocol allows
- priority fee = the node's own suggestion, which is zero on this network
- legacy `gasPrice` is used only when the chain exposes no base fee

A registration therefore settles at the network's minimum standard price while keeping enough
headroom that a base-fee movement cannot strand the transaction

## Running it locally

```bash
npm install
npm run dev              # http://localhost:5173
```

Uploads go to the hosted worker by default. To point them at a local worker, change `uploadBase` in
the `storage` block of `public/deployment.json` to `http://127.0.0.1:8787` and clear
`gatewayBase`; nothing else in the code has to move

```bash
npm run typecheck        # tsc, no emit
npm run build            # type-check, then bundle into dist/
npm run preview          # serve the built bundle, no worker
npm run worker:dev       # worker plus assets on http://127.0.0.1:8787
npm run worker:deploy    # test, build, then deploy to Cloudflare
npm run test             # typecheck plus the contract consistency check
npm run library:register # sign and send sample records to the review queue
```

Node 20 is what the project is tested on. Wrangler 3 is pinned for that reason; Wrangler 4 wants
Node 22 or newer

## Deploying

`worker/wrangler.toml` binds the worker, the static assets in `../dist` and the `BlobStore`
Durable Object, and runs the worker before assets so `/api/*` and `/ipfs/*` are never swallowed by
the SPA fallback

```bash
export CLOUDFLARE_API_TOKEN=…
export CLOUDFLARE_ACCOUNT_ID=…
npm run worker:deploy
```

Always deploy with `npm run worker:deploy`. Uploading `dist/` on its own through the Cloudflare
dashboard publishes the static files without the worker, so `/api/*` answers 404 and the
registration form reports that the pinning service is unreachable

### Publishing the static build to Cloudflare Pages

The same `dist/` folder can be served by Pages; the interface only needs the storage worker for
`/api/*` and `/ipfs/*`, and `public/deployment.json` already points at it, so a Pages copy uploads
and reads exactly like the worker-hosted one

```bash
npm run build
npx wrangler pages deploy dist --project-name=assetpass
```

Or upload the folder in the dashboard: **Workers & Pages → Create → Pages → Upload assets**, then
drop in the contents of `dist/`, not the folder itself. The project needs no build command, no
framework preset and no environment variables; routing is a plain SPA fallback, and every deep link
(`/assets/12`, `/testing-library`) resolves because the app routes on the client

A token needs `Cloudflare Pages:Edit` on the account to publish. A token limited to Workers can
rebuild the worker and cannot touch the Pages project, which is the usual reason a deploy fails
with a membership error. When in doubt about which build is live, compare the filename of the
`index-*.js` bundle in the page source with the one in `dist/assets/`

### Environment variables

Set on the worker, all optional, all with safe defaults:

| Name | Default | Effect |
| --- | --- | --- |
| `MAX_UPLOAD_BYTES` | `12582912` | Largest file the upload endpoint accepts |
| `ALLOWED_ORIGINS` | `*` | Comma separated origins allowed by CORS |
| `RATE_LIMIT_UPLOADS` | `600` | Uploads per client address per ten minutes |
| `RATE_LIMIT_SUBMISSIONS` | `180` | Submission API calls per address per ten minutes |


Contract addresses are never hardcoded in the bundle. They come from `public/deployment.json`,
which is read at runtime, so pointing the interface at a new deployment is a file change and a
redeploy of the assets, not a rebuild

## Tests and checks

```bash
npm test
```

That runs the TypeScript compiler in no-emit mode and then `scripts/check-contracts.mjs`, which
asserts that every method the interface calls exists in the ABI it calls it on, that each ABI
matches its compiled artifact, and that `public/deployment.json` points at the same four addresses
as the artifacts. It catches the class of bug that hurts most in a dApp: a renamed function or a
replaced deployment that only shows up when a user presses a button

Manual smoke path used before every release: connect a wallet, register an asset with two images
and one document, watch it appear on the dashboard, verify it from a verifier account, list it on
the marketplace, issue a policy as an insurer, file and approve a claim, then disconnect and
reload to confirm the wallet does not come back on its own

## Operational notes

Reads are served by the RPC provider directly and are stateless, so read traffic scales with the
network rather than with this app

Uploads are written by a single Durable Object. Files are stored in 1 MB parts, which keeps every
row well under the SQLite row limit and lets a 12 MB datasheet go through like a thumbnail. That
gives atomic deduplication and a stable CID for every file, and it is comfortable for a testnet
with a few dozen users. It is not intended as a production CDN: at thousands of concurrent
uploads the write path would be the first thing to shard by CID prefix or move to object storage
Nothing in the frontend assumes otherwise, and the gateway is read-through cached at the edge, so
serving traffic is already independent of that write path

Security headers are set by the worker: a strict content security policy, `nosniff`,
`no-referrer`, a frame policy and a permissions policy that allows only camera and clipboard

Submissions live in the same Durable Object as the files, in a small table queried by id, status
and submitter. Nothing personal is stored beyond the wallet address that signed the submission and
the review decision attached to it; the queue is readable but every write needs a signature

Admin data is not public. The Admin route stays out of the navigation for anyone without the role,
and the page itself refuses to load taxonomy, role and fee data unless the connected address
actually holds `DEFAULT_ADMIN_ROLE` on chain, so a typed URL or a hand-edited menu shows a refusal
instead of the console

## Roadmap

- Batch registration for fleets, so twenty vehicles do not mean twenty wizards
- Per-asset document versioning, so a replaced datasheet keeps its history
- Optional verifier staking, where a wrongly approved asset costs the verifier something
- Insurance premiums in a stable denomination, since a volatile premium is hard to underwrite

## License

Released under the MIT license, and the vendored OpenZeppelin sources keep their own MIT license headers

---

Author: **ROYA** · 2026
