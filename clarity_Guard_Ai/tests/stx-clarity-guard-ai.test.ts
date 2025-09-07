import { describe, expect, it } from "vitest";

describe("Clarity Smart Contract Linter Tests", () => {
  const accounts = simnet.getAccounts();
  const deployer = accounts.get("deployer");
  const user1 = accounts.get("wallet_1");
  const user2 = accounts.get("wallet_2");

  describe("Subscription Management", () => {
    it("should allow user to subscribe to basic tier", () => {
      const subscribeResult = simnet.callPublicFn(
        "clarity-linter",
        "subscribe",
        [Cl.uint(1)], // TIER_BASIC
        user1
      );

      expect(subscribeResult.result).toBeOk(Cl.bool(true));
    });

    it("should reject subscription with invalid tier", () => {
      const subscribeResult = simnet.callPublicFn(
        "clarity-linter",
        "subscribe",
        [Cl.uint(99)], // Invalid tier
        user1
      );

      expect(subscribeResult.result).toBeErr(Cl.uint(102)); // ERR_INVALID_SUBSCRIPTION
    });

    it("should correctly set subscription details for professional tier", () => {
      // Subscribe to professional tier
      simnet.callPublicFn(
        "clarity-linter",
        "subscribe",
        [Cl.uint(2)], // TIER_PROFESSIONAL
        user1
      );

      // Check subscription status
      const statusResult = simnet.callReadOnlyFn(
        "clarity-linter",
        "get-subscription-status",
        [Cl.principal(user1)],
        user1
      );

      expect(statusResult.result).toBeOk(
        Cl.tuple({
          tier: Cl.uint(2),
          active: Cl.bool(true),
          "analyses-remaining": Cl.uint(1000),
          "expiry-block": Cl.uint(simnet.blockHeight + 4320)
        })
      );
    });

    it("should track different subscription tiers correctly", () => {
      // Subscribe user1 to basic
      simnet.callPublicFn(
        "clarity-linter",
        "subscribe",
        [Cl.uint(1)],
        user1
      );

      // Subscribe user2 to enterprise
      simnet.callPublicFn(
        "clarity-linter",
        "subscribe",
        [Cl.uint(3)],
        user2
      );

      // Check user1 status
      const user1Status = simnet.callReadOnlyFn(
        "clarity-linter",
        "get-subscription-status",
        [Cl.principal(user1)],
        user1
      );

      // Check user2 status
      const user2Status = simnet.callReadOnlyFn(
        "clarity-linter",
        "get-subscription-status",
        [Cl.principal(user2)],
        user2
      );

      expect(user1Status.result).toBeOk(
        Cl.tuple({
          tier: Cl.uint(1),
          active: Cl.bool(true),
          "analyses-remaining": Cl.uint(100),
          "expiry-block": Cl.uint(simnet.blockHeight + 4320)
        })
      );

      expect(user2Status.result).toBeOk(
        Cl.tuple({
          tier: Cl.uint(3),
          active: Cl.bool(true),
          "analyses-remaining": Cl.uint(999999),
          "expiry-block": Cl.uint(simnet.blockHeight + 4320)
        })
      );
    });
  });

  describe("Contract Analysis", () => {
    it("should perform contract analysis for subscribed user", () => {
      // First subscribe user
      simnet.callPublicFn(
        "clarity-linter",
        "subscribe",
        [Cl.uint(1)], // Basic tier
        user1
      );

      const sampleContract = "(define-constant test-var u42)";
      const contractHash = new Uint8Array(32).fill(1); // Mock hash

      const analysisResult = simnet.callPublicFn(
        "clarity-linter",
        "analyze-contract",
        [
          Cl.stringAscii(sampleContract),
          Cl.buffer(contractHash)
        ],
        user1
      );

      expect(analysisResult.result).toBeOk(
        Cl.tuple({
          "severity-score": Cl.uint(3),
          "suggestions-count": Cl.uint(2),
          "analysis-id": Cl.buffer(contractHash)
        })
      );
    });

    it("should reject analysis for unsubscribed user", () => {
      const sampleContract = "(define-constant test-var u42)";
      const contractHash = new Uint8Array(32).fill(2);

      const analysisResult = simnet.callPublicFn(
        "clarity-linter",
        "analyze-contract",
        [
          Cl.stringAscii(sampleContract),
          Cl.buffer(contractHash)
        ],
        user2 // User2 is not subscribed
      );

      expect(analysisResult.result).toBeErr(Cl.uint(102)); // ERR_INVALID_SUBSCRIPTION
    });

    it("should track usage limits correctly", () => {
      // Subscribe with basic tier (100 analyses limit)
      simnet.callPublicFn(
        "clarity-linter",
        "subscribe",
        [Cl.uint(1)],
        user1
      );

      // Perform one analysis
      const sampleContract = "(define-constant test-var u42)";
      const contractHash = new Uint8Array(32).fill(3);

      simnet.callPublicFn(
        "clarity-linter",
        "analyze-contract",
        [
          Cl.stringAscii(sampleContract),
          Cl.buffer(contractHash)
        ],
        user1
      );

      // Check remaining analyses
      const statusResult = simnet.callReadOnlyFn(
        "clarity-linter",
        "get-subscription-status",
        [Cl.principal(user1)],
        user1
      );

      expect(statusResult.result).toBeOk(
        Cl.tuple({
          tier: Cl.uint(1),
          active: Cl.bool(true),
          "analyses-remaining": Cl.uint(99), // Should be 99 after 1 analysis
          "expiry-block": Cl.uint(simnet.blockHeight + 4320)
        })
      );
    });

    it("should store and retrieve analysis results", () => {
      // Subscribe user
      simnet.callPublicFn(
        "clarity-linter",
        "subscribe",
        [Cl.uint(2)], // Professional tier
        user1
      );

      const sampleContract = "(define-public (test-fn) (ok true))";
      const contractHash = new Uint8Array(32).fill(4);

      // Perform analysis
      simnet.callPublicFn(
        "clarity-linter",
        "analyze-contract",
        [
          Cl.stringAscii(sampleContract),
          Cl.buffer(contractHash)
        ],
        user1
      );

      // Retrieve analysis results
      const analysisResult = simnet.callReadOnlyFn(
        "clarity-linter",
        "get-analysis-result",
        [Cl.buffer(contractHash)],
        user1
      );

      expect(analysisResult.result).toBeSome(
        Cl.tuple({
          timestamp: Cl.uint(simnet.blockHeight),
          "severity-score": Cl.uint(3),
          "suggestions-count": Cl.uint(2),
          "gas-optimization": Cl.uint(8),
          "security-issues": Cl.uint(2),
          status: Cl.stringAscii("completed")
        })
      );
    });
  });

  describe("Admin Functions", () => {
    it("should allow owner to pause contract", () => {
      const pauseResult = simnet.callPublicFn(
        "clarity-linter",
        "pause-contract",
        [],
        deployer
      );

      expect(pauseResult.result).toBeOk(Cl.bool(true));

      const isPausedResult = simnet.callReadOnlyFn(
        "clarity-linter",
        "is-paused",
        [],
        deployer
      );

      expect(isPausedResult.result).toBe(Cl.bool(true));
    });

    it("should reject pause from non-owner", () => {
      const pauseResult = simnet.callPublicFn(
        "clarity-linter",
        "pause-contract",
        [],
        user1
      );

      expect(pauseResult.result).toBeErr(Cl.uint(100)); // ERR_UNAUTHORIZED
    });

    it("should allow owner to unpause contract", () => {
      // First pause
      simnet.callPublicFn(
        "clarity-linter",
        "pause-contract",
        [],
        deployer
      );

      // Then unpause
      const unpauseResult = simnet.callPublicFn(
        "clarity-linter",
        "unpause-contract",
        [],
        deployer
      );

      expect(unpauseResult.result).toBeOk(Cl.bool(true));

      const isPausedResult = simnet.callReadOnlyFn(
        "clarity-linter",
        "is-paused",
        [],
        deployer
      );

      expect(isPausedResult.result).toBe(Cl.bool(false));
    });

    it("should allow owner to withdraw fees", () => {
      // First, have a user subscribe to generate fees
      simnet.callPublicFn(
        "clarity-linter",
        "subscribe",
        [Cl.uint(1)],
        user1
      );

      const withdrawResult = simnet.callPublicFn(
        "clarity-linter",
        "withdraw-fees",
        [Cl.uint(500000)], // 0.5 STX
        deployer
      );

      expect(withdrawResult.result).toBeOk(Cl.bool(true));
    });
  });

  describe("Edge Cases", () => {
    it("should handle expired subscriptions", () => {
      // Subscribe user
      simnet.callPublicFn(
        "clarity-linter",
        "subscribe",
        [Cl.uint(1)],
        user1
      );

      // Advance blocks beyond expiry (4320 blocks)
      simnet.mineEmptyBlocks(4321);

      // Try to analyze contract with expired subscription
      const sampleContract = "(define-constant test-var u42)";
      const contractHash = new Uint8Array(32).fill(5);

      const analysisResult = simnet.callPublicFn(
        "clarity-linter",
        "analyze-contract",
        [
          Cl.stringAscii(sampleContract),
          Cl.buffer(contractHash)
        ],
        user1
      );

      expect(analysisResult.result).toBeErr(Cl.uint(102)); // ERR_INVALID_SUBSCRIPTION
    });

    it("should handle usage limit exhaustion", () => {
      // Subscribe with basic tier (100 analyses)
      simnet.callPublicFn(
        "clarity-linter",
        "subscribe",
        [Cl.uint(1)],
        user1
      );

      // Simulate exhausting the limit by setting usage to limit
      // Note: This would require additional contract functions to manipulate state for testing
      // For now, we'll test the logic flow
      
      const sampleContract = "(define-constant test-var u42)";
      
      // Perform analyses up to limit
      for (let i = 0; i < 100; i++) {
        const contractHash = new Uint8Array(32).fill(i);
        simnet.callPublicFn(
          "clarity-linter",
          "analyze-contract",
          [
            Cl.stringAscii(sampleContract),
            Cl.buffer(contractHash)
          ],
          user1
        );
      }

      // Try one more analysis (should fail)
      const finalHash = new Uint8Array(32).fill(101);
      const finalResult = simnet.callPublicFn(
        "clarity-linter",
        "analyze-contract",
        [
          Cl.stringAscii(sampleContract),
          Cl.buffer(finalHash)
        ],
        user1
      );

      expect(finalResult.result).toBeErr(Cl.uint(101)); // ERR_INSUFFICIENT_PAYMENT
    });

    it("should return none for non-existent analysis results", () => {
      const nonExistentHash = new Uint8Array(32).fill(99);
      
      const analysisResult = simnet.callReadOnlyFn(
        "clarity-linter",
        "get-analysis-result",
        [Cl.buffer(nonExistentHash)],
        user1
      );

      expect(analysisResult.result).toBeNone();
    });

    it("should return error for non-existent subscription status", () => {
      const statusResult = simnet.callReadOnlyFn(
        "clarity-linter",
        "get-subscription-status",
        [Cl.principal(user2)], // User2 never subscribed
        user1
      );

      expect(statusResult.result).toBeErr(Cl.uint(102)); // ERR_INVALID_SUBSCRIPTION
    });
  });
});