import { assert, describe, it } from "@effect/vitest";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";

import { Port } from "../src/Listener.ts";
import * as UserConfig from "../src/UserConfig.ts";

const withConfigFile = (contents: string | null) =>
  Layer.mergeAll(
    Path.layer,
    ConfigProvider.layer(ConfigProvider.fromEnvRecord({ HOME: "/home/me" })),
    FileSystem.layerNoop({
      readFileString: (path) =>
        contents === null || path !== "/home/me/.config/pls/config.json"
          ? Effect.fail(
              PlatformError.systemError({
                _tag: "NotFound",
                module: "FileSystem",
                method: "readFileString",
                pathOrDescriptor: path,
              }),
            )
          : Effect.succeed(contents),
    }),
  );

describe("UserConfig.load", () => {
  it.effect("treats a missing file as an empty config", () =>
    Effect.gen(function* () {
      const config = yield* UserConfig.load();
      assert.deepStrictEqual(config, { hide: [] });
    }).pipe(Effect.provide(withConfigFile(null))),
  );

  it.effect("reads hide entries like positional arguments", () =>
    Effect.gen(function* () {
      const config = yield* UserConfig.load();
      assert.deepStrictEqual(config.hide, [
        { _tag: "Port", port: Port.make(32_222) },
        { _tag: "Fragment", fragment: "helium" },
        { _tag: "Fragment", fragment: "/home/me/Code/legacy" },
      ]);
    }).pipe(
      Effect.provide(
        withConfigFile('{ "hide": [32222, "helium", "~/Code/legacy"] }'),
      ),
    ),
  );

  it.effect.each([
    '{ "hide": [99999] }',
    '{ "hide": "helium" }',
    // Typos fail loudly instead of silently doing nothing.
    '{ "hdie": ["helium"] }',
    "not json",
  ])("rejects %s with the file path", (contents) =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(UserConfig.load());
      assert.include(error.message, "/home/me/.config/pls/config.json");
    }).pipe(Effect.provide(withConfigFile(contents))),
  );
});
