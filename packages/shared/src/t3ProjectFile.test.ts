import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import { buildT3ProjectFileJsonSchema, T3ProjectFileFromJson } from "./t3ProjectFile.ts";

const decodeJson = Schema.decodeUnknownSync(T3ProjectFileFromJson);

describe("T3ProjectFileFromJson", () => {
  it("decodes lenient JSONC with comments and trailing commas", () => {
    const decoded = decodeJson(`{
      // team scripts
      "iconPath": "assets/logo.svg",
      "scripts": [
        { "name": "Dev", "command": "pnpm dev", "stopOnSettle": true, },
      ],
    }`);

    expect(decoded.iconPath).toBe("assets/logo.svg");
    expect(decoded.scripts?.[0]).toEqual({ name: "Dev", command: "pnpm dev", stopOnSettle: true });
  });
});

// Editors fetch docs/user/t3.schema.json, so it must match what the server accepts.
it("publishes the current schema in the user docs", async () => {
  const published = await import("../../../docs/user/t3.schema.json", { with: { type: "json" } });
  expect(published.default).toEqual(JSON.parse(JSON.stringify(buildT3ProjectFileJsonSchema())));
});
