/** Governance: timelocked changes and approval epochs. */
import { beforeAll, describe, expect, it } from "vitest";
import {
  DELAY,
  enabled,
  expectContractError,
  type Harness,
  HOUR,
  networkName,
  SETUP_TIMEOUT,
  setup,
  XLM,
} from "./harness.js";

describe.skipIf(!enabled)(`governance on ${networkName}`, () => {
  let h: Harness;
  beforeAll(async () => {
    h = await setup("governance", 10n * XLM);
  }, SETUP_TIMEOUT);

  it("applies a budget change after its timelock, which resets payment approvals", async () => {
    const { safe, as, tx, payment, signers, xlm } = h;
    const executor = signers.alice.address;
    const { result: paymentId } = await tx("propose 1 XLM", as.bob.proposePayment(payment(XLM)));
    await tx("carol approves the payment", as.carol.approve({ proposalId: paymentId }));

    const budget = { limit: 40n * XLM, period: { type: "CalendarQuarter" as const } };
    const { result: id } = await tx(
      "propose SetBudget",
      as.alice.proposeSetBudget({ department: 1, token: xlm, budget, ttl: HOUR }),
    );
    await tx("alice approves SetBudget", as.alice.approve({ proposalId: id }));
    const second = await tx("bob approves SetBudget", as.bob.approve({ proposalId: id }));
    expect(second.events.map((e) => e.type)).toEqual(["proposal_approved", "proposal_ready"]);
    const state = await safe.getProposalState(id);
    expect(state.blockedBy?.name).toBe("TimelockActive");
    await expectContractError(safe.execute({ executor, proposalId: id }), "TimelockActive");
    await h.checkHelpers(paymentId);

    await h.waitUntil(state.readyAt ?? 0n);
    const executed = await tx("execute SetBudget", as.alice.execute({ proposalId: id }));
    expect(executed.events.map((e) => e.type)).toEqual(["config_updated", "proposal_executed"]);
    expect(await safe.getBudget(1, xlm)).toMatchObject(budget);
    expect((await safe.getConfig()).version).toBe(1);

    // The payment was approved under the old budget: carol must approve again.
    expect((await safe.getProposal(paymentId)).approvals).toHaveLength(1);
    expect(await safe.getProposalState(paymentId)).toMatchObject({
      approvals: 0,
      blockedBy: { name: "InsufficientApprovals" },
    });
    await h.checkHelpers(paymentId);
    await tx("carol approves the payment again", as.carol.approve({ proposalId: paymentId }));
    await h.checkHelpers(paymentId); // approvals of two epochs
    await tx("execute: 1 XLM paid", as.alice.execute({ proposalId: paymentId }));
  }, 240_000);

  it("rejects proposals that could not outlive their timelock", async () => {
    const { safe, signers } = h;
    await expectContractError(
      safe.proposeSetIndependentExecutor({
        proposer: signers.alice.address,
        enabled: true,
        ttl: DELAY,
      }),
      "InvalidTtl",
    );
  });

  it("accepts a proposal from every governance helper", async () => {
    const { safe, signers, recipient, xlm, init } = h;
    const base = { proposer: signers.alice.address, ttl: HOUR };
    const token = xlm;
    const member = signers.bob.address;
    const policy = init.assetPolicies[0]?.policy;
    if (!policy) throw new Error("setup has no asset policy");
    // Simulated only: the contract checks each one, and nothing is submitted.
    const prepared = await Promise.all([
      safe.proposeAddMember({ ...base, member: signers.stranger.address, roles: ["Approver"] }),
      safe.proposeUpdateMember({ ...base, member, roles: ["Proposer", "Approver", "Executor"] }),
      safe.proposeRemoveMember({ ...base, member }),
      safe.proposeSetGovernanceThreshold({ ...base, threshold: 3 }),
      safe.proposeSetGovernanceDelay({ ...base, seconds: 60n }),
      safe.proposeSetMaxProposalTtl({ ...base, seconds: 48n * HOUR }),
      safe.proposeSetAssetPolicy({ ...base, token, policy }),
      safe.proposeRemoveAssetPolicy({ ...base, token }),
      safe.proposeSetBudget({
        ...base,
        department: 2,
        token,
        budget: { limit: XLM, period: { type: "Fixed", seconds: HOUR } },
      }),
      safe.proposeRemoveBudget({ ...base, department: 1, token }),
      safe.proposeSetAllowlistEnabled({ ...base, enabled: false }),
      safe.proposeSetRecipientAllowed({ ...base, recipient, allowed: false }),
      safe.proposeUnpause(base),
      safe.proposeUpgrade({ ...base, wasmHash: "ab".repeat(32) }),
      safe.proposeSetIndependentExecutor({ ...base, enabled: true }),
      safe.proposeSetPaymentTimelock({
        ...base,
        token,
        timelock: { delayFrom: XLM, delay: 60n },
      }),
      safe.proposeRemovePaymentTimelock({ ...base, token }),
    ]);
    const next = await safe.getProposalCount();
    expect(prepared.map((p) => BigInt(p.result))).toEqual(prepared.map(() => BigInt(next)));
  });
});
