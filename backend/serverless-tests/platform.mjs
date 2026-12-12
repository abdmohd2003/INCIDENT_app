import { test } from "node:test";
import assert from "node:assert/strict";
import { productionOnly } from "../netlify/lib/production.mjs";

test("accepts the published production deployment using platform context", () => {
  assert.doesNotThrow(() =>
    productionOnly({ deploy: { context: "production", published: true } }),
  );
});
test("rejects previews and branch deployments", () => {
  for (const context of ["deploy-preview", "branch-deploy"])
    assert.throws(() =>
      productionOnly({ deploy: { context, published: false } }),
    );
});
test("rejects superseded production deployments", () => {
  assert.throws(() =>
    productionOnly({ deploy: { context: "production", published: false } }),
  );
});
