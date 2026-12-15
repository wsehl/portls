import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import { parseTarget } from "./select.ts";
import type { Target } from "./select.ts";

export class ConfigReadError extends Schema.TaggedError<ConfigReadError>()(
  "ConfigReadError",
  {
    path: Schema.String,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Cannot read config ${this.path}`;
  }
}

/** The cause (a schema issue or a bad port) says what is wrong; the CLI shows it. */
export class InvalidConfigError extends Schema.TaggedError<InvalidConfigError>()(
  "InvalidConfigError",
  {
    path: Schema.String,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Invalid config ${this.path}`;
  }
}

/** `hide` entries are ports, or text read exactly like positional arguments. */
const ConfigFile = Schema.fromJsonString(
  Schema.Struct({
    hide: Schema.optional(
      Schema.Array(Schema.Union([Schema.Int, Schema.String])),
    ),
  }),
);

export interface UserConfig {
  readonly hide: ReadonlyArray<Target>;
}

/**
 * The optional user config at `$XDG_CONFIG_HOME/pls/config.json`, falling back
 * to `~/.config` as XDG specifies, on macOS too. A missing file is empty.
 */
export const load = Effect.fn("UserConfig.load")(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const home = yield* Config.String("HOME").pipe(Config.withDefault(""));
  const configHome = yield* Config.String("XDG_CONFIG_HOME").pipe(
    Config.withDefault(path.join(home, ".config")),
  );
  const file = path.join(configHome, "pls", "config.json");

  const text = yield* fileSystem.readFileString(file).pipe(
    Effect.map((contents): string | null => contents),
    Effect.catchIf(
      (error) => error.reason._tag === "NotFound",
      () => Effect.succeed(null),
    ),
    Effect.mapError((cause) => new ConfigReadError({ path: file, cause })),
  );

  if (text === null) {
    return { hide: [] } satisfies UserConfig;
  }

  const decoded = yield* Schema.decodeUnknownEffect(ConfigFile)(text, {
    onExcessProperty: "error",
  }).pipe(
    Effect.mapError((cause) => new InvalidConfigError({ path: file, cause })),
  );

  const hide = yield* Effect.forEach(decoded.hide ?? [], (entry) =>
    Effect.try({
      // The shell expands `~` in arguments; JSON needs it done here.
      try: () => parseTarget(String(entry).replace(/^~(?=\/)/, home)),
      catch: (cause) => new InvalidConfigError({ path: file, cause }),
    }),
  );

  return { hide } satisfies UserConfig;
});
