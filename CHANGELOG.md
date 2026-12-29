# @stellarsafe/sdk

## 0.2.0

### Minor Changes

- 9739b39: Export readable contract error descriptions and a helper to look them up by name or code.
- 534283e: Add a `propose…` helper for each governance action, such as `proposeAddMember`, `proposeSetBudget` and `proposeUnpause`, on both `TreasuryClient` and `ConnectedTreasury`.
- 60b0deb: Rewrite the offline policy helpers for the real contract's rules: `requiredApprovals` and `checkPayment` for asset policies and budgets, `budgetWindow` for UTC months, quarters and fixed periods, `actionDelay` for timelocks, `countedApprovers` for approval epochs, and `canApprove`, `canCancel` and `checkExecution` (including the independent-executor rule). They are advisory: the contract stays the authority. `canApprove` and `checkPayment` have new parameters; `getProposalState`, `periodIndex`, `periodBounds`, `monthlyPeriod`, `findDepartmentLimit` and `validatePolicyConfig` are gone.
- 6eb345f: **Breaking:** the SDK now works with the treasury in `stellarsafe-contracts` (release `v0.1.0-rc.1`, pinned in `contract.lock.json`). Earlier versions targeted a different contract interface and cannot drive it.
  
  - Every change is a proposal: `propose` or `proposePayment`, then `approve`, then `execute`, plus `revokeApproval`, `cancel`, `pause`, `deposit`, `prune` and `migrate`. These replace the previous member, policy and payment methods.
  - Roles are a bitmask (`Proposer`, `Approver`, `Executor`, `Guardian`) with helpers `toRoleMask`, `roleNames` and `hasRole`.
  - Rules are per token (`AssetPolicy` with approval tiers, `PaymentTimelock`), budgets are per department and token, and departments are numbers.
  - `getProposalState` explains why a proposal cannot be executed yet. Every other contract view has a method too.
  - `deployTreasury` takes the contract's `InitConfig`.
  - Error codes and events match the contract. Transaction results only include events emitted by the treasury itself.
  - Actions, periods, events and error codes added by a newer contract are reported as unknown instead of failing.
- 550b881: Read treasury token balances. `TreasuryClient.getBalances()` returns `{ token, balance }` for every token with an asset policy (or for the tokens you pass), read in parallel by simulating `balance()` on each token contract. A token whose call fails is reported with an `error` instead of failing the whole read. `TreasurySnapshot` (from `getSnapshot()` / `client.getTreasury()`) gains a `balances` field.

### Patch Changes

- 3af2683: Retry calls that an RPC server rejects because it is busy (`preflight queue full; retry later`).
- 1f5c343: Fix stale reads after a confirmed write on load-balanced RPC endpoints. Clients now wait for the RPC to reach the ledger of their last write before reading or simulating, never reuse a sequence number from a lagging node, and accept an explicit `minLedger` read option.

## 0.1.0

Initial release.

- `StellarSafeClient` with network presets (testnet, mainnet, futurenet, local, custom), retries, timeouts and network pinning.
- `TreasuryClient` typed reads: config, policy, members, roles, proposals, spending, snapshots.
- Typed writes for every contract function, returning simulated `PreparedTransaction`s with fee estimates.
- Signed-envelope integrity checks; SEP-43 wallet compatibility; `keypairSigner` and `connect()` for servers.
- Contract event decoding, paginated `getEvents` and resumable `streamEvents`.
- Advisory policy helpers: `checkPayment`, `requiredApprovals`, `getProposalState`, spending periods.
- Exact `parseAmount` / `formatAmount`.
- Typed error hierarchy with contract error code mapping, including errors from transactions that fail on-chain (`TransactionError.contractError`).
- `deployTreasury` and `uploadWasm`: constructor-based deployment (no front-runnable `initialize`).
- Relayed/sponsored fees: `PreparedTransaction.authRequired` and `signAuthEntries()` (SEP-43 `signAuthEntry`).
- `prepareRestore()` for archived contract state.
- Contract conformance tests against the compiled contract spec, and a testnet end-to-end suite.
