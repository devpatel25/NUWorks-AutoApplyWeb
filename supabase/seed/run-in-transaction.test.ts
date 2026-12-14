// A failed rollback (dead connection) must not hide the error that caused it.
import { describe, expect, it } from "vitest";
import { runInTransaction } from "./apply-seed.ts";

describe("runInTransaction", () => {
  const db = (rollbackFails: boolean) => ({
    log: [] as string[],
    async query(sql: string) {
      this.log.push(sql);
      if (sql === "rollback" && rollbackFails)
        throw new Error("connection lost");
    },
  });

  it("commits on success", async () => {
    const d = db(false);
    await runInTransaction(d, async () => {});
    expect(d.log).toEqual(["begin", "commit"]);
  });

  it("rethrows the original error when rollback also fails", async () => {
    const d = db(true);
    await expect(
      runInTransaction(d, async () => {
        throw new Error("seed insert failed");
      }),
    ).rejects.toThrow("seed insert failed");
    expect(d.log).toEqual(["begin", "rollback"]);
  });
});
