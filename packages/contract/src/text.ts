// Text rules shared by every contract schema, so the agent v1 contract and
// the profile treat text the same way, in Zod and in the JSON Schema export.
import { z } from "zod";

/** Free text never holds NUL: Postgres text and jsonb cannot store it. */
export const text = (max: number) =>
  z
    .string()
    .max(max)
    // eslint-disable-next-line no-control-regex -- rejecting NUL is the point
    .regex(/^[^\u0000]*$/, "NUL characters are not allowed");

// "Not blank" as one pattern so the JSON Schema export keeps it: any char
// outside JS's \s set (what String.trim strips), spelled out because
// Python's \s differs.
export const NOT_BLANK =
  /[^\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]/;
