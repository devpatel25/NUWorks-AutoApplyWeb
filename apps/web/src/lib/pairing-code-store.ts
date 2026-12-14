// FR-ONB-3 server-only pairing code store and session check. Red-test stub.
import type { CodeStore, UserLookup } from "./pairing-code-route";

export const codeStore: CodeStore = {
  async replaceCode() {},
};

export const lookupUser: UserLookup = async () => "stub";
