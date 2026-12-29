/** Roles, limits, budget accounting and relayed fees. */
import { beforeAll, describe, expect, it } from "vitest";
import { type ContractErrorName, checkPayment } from "../../../src/index.js";
import {
  enabled,
  expectContractError,
  type Harness,
  networkName,
  SETUP_TIMEOUT,
  setup,
  XLM,
} from "./harness.js";

describe.skipIf(!enabled)(`limits on ${networkName}`, () => {
  let h: Harness;
  beforeAll(async () => {
    h = await setup("limits", 30n * XLM);
  }, SETUP_TIMEOUT);

  it("enforces roles", async () => {
    const { safe, payment, signers } = h;
    await expectContractError(
      safe.proposePayment({ proposer: signers.stranger.address, ...payment(XLM) }),
      "Unauthorized",
    );
    await expectContractError(
      safe.proposePayment({ proposer: signers.carol.address, ...payment(XLM) }),
      "Unauthorized",
    );
    await expectContractError(safe.pause({ guardian: signers.alice.address }), "Unauthorized");
  });

  it("blocks recipients, tokens, departments, amounts and lifetimes outside the rules", async () => {
    const { safe, payment, signers } = h;
    const config = await safe.getConfig();
    /** The contract rejects the proposal, and `checkPayment` predicts it. */
    const blocked = async (p: ReturnType<typeof payment>, name: ContractErrorName) => {
      const { ttl, ...pay } = p;
      const [policy, budget, recipientAllowed, timelock] = await Promise.all([
        safe.getAssetPolicy(pay.token),
        safe.getBudget(pay.department, pay.token),
        safe.isRecipientAllowed(pay.to),
        safe.getPaymentTimelock(pay.token),
        expectContractError(safe.proposePayment({ proposer: signers.bob.address, ...p }), name),
      ]);
      const context = { config, policy, budget, recipientAllowed, timelock, ttl };
      expect(checkPayment(pay, context).map((v) => v.code)).toContain(name);
    };
    await Promise.all([
      blocked(payment(XLM, { to: signers.stranger.address }), "RecipientNotAllowed"),
      blocked(payment(XLM, { token: safe.contractId }), "AssetNotAllowed"),
      blocked(payment(XLM, { department: 2 }), "BudgetNotFound"),
      blocked(payment(51n * XLM), "AmountExceedsCap"),
      blocked(payment(21n * XLM), "BudgetExceeded"),
      blocked({ ...payment(XLM), ttl: 90_000n }, "InvalidTtl"),
    ]);
  });

  it("expires proposals", async () => {
    const { safe, as, tx, payment } = h;
    const { result: id } = await tx(
      "propose 1 XLM for 1 second",
      as.bob.proposePayment({ ...payment(XLM), ttl: 1n }),
    );
    await h.waitUntil((await safe.getProposal(id)).expiresAt + 1n);
    expect((await safe.getProposalState(id)).status).toBe("Expired");
    await h.checkHelpers(id);
  });

  it("checks what was already spent when executing", async () => {
    const { safe, as, tx, payment, signers } = h;
    const { result: first } = await tx("propose 4 XLM", as.bob.proposePayment(payment(4n * XLM)));
    await tx("carol approves", as.carol.approve({ proposalId: first }));
    await tx("execute: 4 XLM paid", as.alice.execute({ proposalId: first }));

    // 4 of 20 XLM are spent, so 17 can be proposed and approved but not paid.
    const { result: id } = await tx("propose 17 XLM", as.bob.proposePayment(payment(17n * XLM)));
    await tx("bob approves", as.bob.approve({ proposalId: id }));
    await tx("carol approves", as.carol.approve({ proposalId: id }));
    expect((await safe.getProposalState(id)).blockedBy?.name).toBe("BudgetExceeded");
    await expectContractError(
      safe.execute({ executor: signers.alice.address, proposalId: id }),
      "BudgetExceeded",
    );
    const revoked = await tx("carol revokes", as.carol.revokeApproval({ proposalId: id }));
    expect(revoked.events[0]?.type).toBe("approval_revoked");
    await tx("bob cancels", as.bob.cancel({ proposalId: id }));
    expect((await safe.getProposal(id)).status).toBe("Cancelled");
  });

  it("lets a relayer pay fees while the member authorizes", async () => {
    const { safe, as, tx, payment, signers } = h;
    const { result: id } = await tx("propose 1 XLM", as.bob.proposePayment(payment(XLM)));
    const approver = signers.carol.address;
    const prepared = await safe.approve(
      { approver, proposalId: id },
      { source: signers.stranger.address },
    );
    expect(prepared.authRequired).toEqual([approver]);
    const authorized = await prepared.signAuthEntries(signers.carol);
    expect(authorized.authRequired).toEqual([]);
    const res = await tx(
      "approve, fee paid by a relayer",
      authorized.signAndSubmit(signers.stranger, h.submit),
    );
    expect(res.events[0]).toMatchObject({ type: "proposal_approved", data: { approver } });
    await tx("execute: 1 XLM paid", as.alice.execute({ proposalId: id }));
  });

  it("indexes the history", async () => {
    expect(new Set(await h.history())).toEqual(
      new Set([
        "treasury_initialized",
        "deposited",
        "proposal_created",
        "proposal_approved",
        "approval_revoked",
        "proposal_cancelled",
        "payment_executed",
        "proposal_executed",
      ]),
    );
  });
});
