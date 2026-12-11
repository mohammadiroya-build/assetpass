# Protocol contracts

Solidity sources for the four AssetPass contracts, exactly as verified on the LitVM LiteForge
explorer:

| Contract | Responsibility |
| --- | --- |
| `AssetRegistry.sol` | Asset ledger, categories, asset types, verifiers, status lifecycle |
| `AssetPassport.sol` | ERC-721 passport minted per registered asset |
| `AssetMarketplace.sol` | Fixed-price secondary market with protocol fee |
| `AssetInsurance.sol` | Insurer registry, policies and claim workflow |

OpenZeppelin 5.x dependencies are vendored under `dependencies/` so the build is reproducible
offline.

## Live deployment

| Contract | Address |
| --- | --- |
| AssetRegistry | `0xD2898B87667AD0eF7efea08F4b00C544BFE739e0` |
| AssetPassport | `0x0dc494EA5e526d2d7F4503580Cd3F6c65a0B1999` |
| AssetMarketplace | `0x13d3f9a5c1Bf513548e37129C0Cb24720a10D14f` |
| AssetInsurance | `0x3d102a78184EB394B0c28F96a3AF6EfC253704A0` |

Chain id `4441`, deployer `0x7a5d72d2B9aA5345802511c4C49EEc8E86826192`, block `79808725`.
The addresses the interface uses come from `../public/deployment.json`; the two lists are checked
against each other by `../scripts/check-contracts.mjs`.

## Lifecycle notes

- `AssetStatus`: `None 0`, `Active 1`, `Locked 2`, `Revoked 3`, `Archived 4`. Locking requires
  `Active`, unlocking requires `Locked` and a reason string, revoking works from `Active` or
  `Locked`, and archiving is refused on a revoked asset.
- `ClaimStatus`: `None 0`, `Pending 1`, `UnderReview 2`, `Approved 3`, `Rejected 4`, `Paid 5`.
- `issuePolicy` is payable and requires an active insurer as `msg.sender`, a verified asset in
  `Active` status, a holder who is the current registry owner, and `msg.value` equal to the
  premium. Coverage cannot exceed free capacity.
- `verifyAsset` reverts when an asset is already verified. Re-attestation is not a silent no-op,
  which is why the interface hides the button once the flag is set.
- `setAssetOwner` is restricted to the marketplace; ownership moves through `safeTransferFrom` on
  the passport, which blocks transfers while the asset is not transferable.
- Passport `tokenId` always equals the registry `assetId`, and `MINTER_ROLE` is granted to the
  registry so minting can only happen during registration.

## Rebuild

```bash
npm init -y && npm i solc@0.8.24 ethers@6
node build.js        # writes <Contract>.artifact.json with ABI + bytecode
```

`build.js` compiles with solc 0.8.24, optimiser 200 runs, `viaIR: true`, `evmVersion: shanghai`
and `metadata.bytecodeHash: "ipfs"`. Those settings reproduce the deployed runtime bytecode byte
for byte, which is what the app's deployment console asserts.

`standard-json-input.json` is the same compiler input in the format the explorer accepts for
verification.

Replacing a contract means deploying it, re-running the wiring calls in each constructor, updating
`../public/deployment.json`, and redeploying the assets. The frontend needs no code change.

— ROYA
