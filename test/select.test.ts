import { assert, describe, it } from "@effect/vitest";

import { Listener, Pid, Port } from "../src/Listener.ts";
import {
  isBackgroundListener,
  isInDirectory,
  matchesTarget,
  parseTarget,
} from "../src/select.ts";

const listener = (fields: {
  readonly name: string;
  readonly label?: string;
  readonly cwd: string | null;
}) =>
  new Listener({
    port: Port.make(3000),
    addresses: ["127.0.0.1"],
    pid: Pid.make(1234),
    name: fields.name,
    label: fields.label ?? fields.name,
    user: "me",
    command: fields.name,
    cwd: fields.cwd,
    uptimeSeconds: null,
    launcher: null,
    ancestry: [],
  });

describe("isInDirectory", () => {
  const cwd = "/Users/me/Code/anyrange/circles/apps/frontend";

  it.each([
    ["circles", true],
    ["anyrange/circles", true],
    ["circles/apps/", true],
    ["/Users/me/Code/anyrange", true],
    // Whole segments only, so a sibling project is never caught by accident.
    ["circ", false],
    ["circles-old", false],
    ["anyrange/apps", false],
    // Absolute fragments are anchored at the root.
    ["/Code/anyrange", false],
    // No segments: never matches everything.
    ["", false],
    ["/", false],
  ] as const)("%s → %s", (fragment, expected) => {
    assert.strictEqual(isInDirectory(cwd, fragment), expected);
  });
});

describe("parseTarget", () => {
  it("reads all-digit arguments as ports and anything else as directories", () => {
    assert.deepStrictEqual(parseTarget("3000"), {
      _tag: "Port",
      port: Port.make(3000),
    });
    assert.deepStrictEqual(parseTarget("circles"), {
      _tag: "Fragment",
      fragment: "circles",
    });
    assert.deepStrictEqual(parseTarget("3000/"), {
      _tag: "Fragment",
      fragment: "3000/",
    });
  });

  it("rejects out-of-range ports", () => {
    assert.throws(() => parseTarget("70000"));
  });
});

describe("matchesTarget", () => {
  const helper = listener({ name: "OrbStack Helper", cwd: "/Users/me/Code" });
  const vite = listener({
    name: "node",
    label: "vite",
    cwd: "/Users/me/Code/web",
  });

  it.each([
    [helper, "orbstack", true],
    [helper, "OrbStack Helper", true],
    [helper, "helper", true],
    // Whole words only.
    [helper, "orb", false],
    // Both the resolved tool and the executable.
    [vite, "vite", true],
    [vite, "node", true],
    // Directories still match.
    [vite, "web", true],
    [vite, "webpack", false],
  ] as const)("%#: %s", (subject, fragment, expected) => {
    assert.strictEqual(matchesTarget(subject, parseTarget(fragment)), expected);
  });
});

describe("isBackgroundListener", () => {
  const rules = { home: "/Users/me", hide: [parseTarget("raycast")] };

  it.each([
    ["system daemon", listener({ name: "rapportd", cwd: "/" }), true],
    [
      "app started from home",
      listener({ name: "Some App", cwd: "/Users/me" }),
      true,
    ],
    [
      "hidden by name",
      listener({ name: "Raycast", cwd: "/Users/me/Code/x" }),
      true,
    ],
    [
      "project server",
      listener({ name: "vite", cwd: "/Users/me/Code/x" }),
      false,
    ],
    ["unknown directory", listener({ name: "vite", cwd: null }), false],
  ] as const)("%s → %s", (_, subject, expected) => {
    assert.strictEqual(isBackgroundListener(subject, rules), expected);
  });
});
