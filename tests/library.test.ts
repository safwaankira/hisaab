import { createParser, mergeStatements } from "@openuidev/react-lang";
import { describe, expect, it } from "vitest";
import { library } from "../src/library";
import { samples } from "../src/samples";

const parser = () => createParser(library.toJSONSchema(), library.root);

describe("recorded replies are valid OpenUI Lang for this library", () => {
  for (const s of samples) {
    it(s.label, () => {
      const r = parser().parse(s.recorded);
      expect(r.meta.errors ?? []).toEqual([]);
      expect(r.meta.unresolved).toEqual([]);
      expect(r.root?.typeName).toBe("Screen");
    });
    for (const [ask, patch] of Object.entries(s.followUps ?? {})) {
      it(s.label + " + " + ask, () => {
        const r = parser().parse(mergeStatements(s.recorded, patch));
        expect(r.meta.errors ?? []).toEqual([]);
        expect(r.meta.unresolved).toEqual([]);
      });
    }
  }
});
