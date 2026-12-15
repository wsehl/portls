#!/usr/bin/env node
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Argument from "effect/cli/Argument";
import * as CliError from "effect/cli/CliError";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Config from "effect/Config";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stdio from "effect/Stdio";
import * as Terminal from "effect/Terminal";

import packageJson from "../package.json" with { type: "json" };
import type { Listener } from "./Listener.ts";
import * as PortScanner from "./PortScanner.ts";
import { renderDetail, renderTable } from "./render.ts";
import type { RenderOptions } from "./render.ts";
import {
  builtInHidden,
  describeTargets,
  isBackgroundListener,
  parseTarget,
  selectListeners,
} from "./select.ts";
import type { Target } from "./select.ts";
import * as UserConfig from "./UserConfig.ts";

type Failure =
  | PortScanner.CommandError
  | PortScanner.SignalError
  | UserConfig.ConfigReadError
  | UserConfig.InvalidConfigError
  | Config.ConfigError;

/** Every failure's message is meant for the user; an invalid config also says what is wrong with it. */
const toUserError = (error: Failure) =>
  new CliError.UserError({
    cause: error,
    userMessage:
      error._tag === "InvalidConfigError"
        ? `${error.message}:\n${error.cause instanceof Error ? error.cause.message : String(error.cause)}`
        : error.message,
  });

const scanListeners = Effect.fn("scanListeners")(function* () {
  const scanner = yield* PortScanner.PortScanner;

  return yield* scanner.listeners.pipe(Effect.mapError(toUserError));
});

const nothingListening = (targets: ReadonlyArray<Target>) =>
  new CliError.UserError({
    cause: null,
    userMessage: `Nothing is listening ${describeTargets(targets)}`,
  });

const homeDirectory = Config.String("HOME").pipe(Config.withDefault(""));

/** Colour and truncation only make sense on an interactive terminal. Honours https://no-color.org. */
const renderOptions = Effect.fn("renderOptions")(function* () {
  const isTerminal = yield* Stdio.Stdio.use((stdio) => stdio.stdoutIsTerminal);
  const noColor = yield* Config.String("NO_COLOR").pipe(Config.option);
  const home = yield* homeDirectory;
  const width = isTerminal
    ? yield* Terminal.Terminal.use((terminal) => terminal.columns)
    : Infinity;

  return {
    color: isTerminal && Option.isNone(noColor),
    width,
    home,
  } satisfies RenderOptions;
});

const targetsArgument = (description: string) =>
  Argument.String("port|name|dir").pipe(
    Argument.mapTryCatch(
      parseTarget,
      () => "Ports must be between 1 and 65535",
    ),
    Argument.withDescription(description),
  );

/**
 * Targets select explicitly and never hide anything. Without them, background
 * listeners (system, apps, config `hide`) are left out unless `all`.
 */
const selectForDisplay = Effect.fn("selectForDisplay")(function* (
  listeners: ReadonlyArray<Listener>,
  {
    targets,
    all,
  }: { readonly targets: ReadonlyArray<Target>; readonly all: boolean },
) {
  if (targets.length > 0) {
    return selectListeners(listeners, targets);
  }

  if (all) {
    return listeners;
  }

  const config = yield* UserConfig.load().pipe(Effect.mapError(toUserError));
  const rules = {
    home: yield* homeDirectory,
    hide: [...builtInHidden, ...config.hide],
  };

  return listeners.filter((listener) => !isBackgroundListener(listener, rules));
});

const pls = Command.make(
  "pls",
  {
    targets: targetsArgument(
      "Ports (shown in full detail), process names or directories, e.g. `3000`, `vite` or `circles`",
    ).pipe(Argument.variadic()),
    all: Flag.Boolean("all").pipe(
      Flag.withAlias("a"),
      Flag.withDescription(
        "Include system services, GUI apps and hidden apps (those running from `/` or `~`, or listed in the config)",
      ),
      Flag.withDefault(false),
    ),
    long: Flag.Boolean("long").pipe(
      Flag.withAlias("l"),
      Flag.withDescription("Show full details for every listener"),
      Flag.withDefault(false),
    ),
    json: Flag.Boolean("json").pipe(
      Flag.withDescription("Print machine-readable JSON"),
      Flag.withDefault(false),
    ),
  },
  Effect.fn("pls")(function* ({ all, long, json, targets }) {
    const listeners = yield* scanListeners();
    const selected = yield* selectForDisplay(listeners, { targets, all });

    if (json) {
      return yield* Console.log(JSON.stringify(selected, null, 2));
    }

    if (targets.length > 0 && selected.length === 0) {
      return yield* nothingListening(targets);
    }

    const options = yield* renderOptions();

    // Asking for specific ports means wanting to inspect them; a name or directory can match many servers.
    const portsOnly =
      targets.length > 0 && targets.every(({ _tag }) => _tag === "Port");

    if (long || portsOnly) {
      return yield* Console.log(
        selected
          .map((listener) => renderDetail(listener, options))
          .join("\n\n"),
      );
    }

    // Only the default view hides anything; targets select explicitly.
    const hiddenCount =
      targets.length === 0 ? listeners.length - selected.length : 0;

    yield* Console.log(
      renderTable({ listeners: selected, hiddenCount }, options),
    );
  }),
).pipe(
  Command.withDescription(
    "See which processes are listening on which TCP ports, where they run and what started them",
  ),
  Command.withExamples([
    {
      command: "pls",
      description: "List listening ports, hiding system services",
    },
    { command: "pls --all", description: "List every listening port" },
    {
      command: "pls 3000 5173",
      description: "Show details for specific ports",
    },
    {
      command: "pls circles",
      description: "List servers running anywhere under a `circles` directory",
    },
    {
      command: "pls -l vite",
      description: "Show details for every `vite` server",
    },
    { command: "pls --json", description: "Print listeners as JSON" },
  ]),
);

const kill = Command.make(
  "kill",
  {
    targets: targetsArgument(
      "Ports, or process names or directories whose servers should all be stopped, e.g. `3000`, `vite` or `circles`",
    ).pipe(Argument.variadic({ min: 1 })),
    force: Flag.Boolean("force").pipe(
      Flag.withAlias("f"),
      Flag.withDescription("Send SIGKILL instead of SIGTERM"),
      Flag.withDefault(false),
    ),
  },
  Effect.fn("pls.kill")(function* ({ force, targets }) {
    const scanner = yield* PortScanner.PortScanner;
    const listeners = yield* scanListeners();
    // Same selection as `pls`, so `pls circles` previews exactly what `pls kill circles` stops.
    const requested = selectListeners(listeners, targets);

    // One process can listen on several of the requested ports; signal it only once.
    const processes = new Map(
      requested.map((listener) => [listener.pid, listener]),
    )
      .values()
      .toArray();

    if (processes.length === 0) {
      return yield* nothingListening(targets);
    }

    const signal = force ? "KILL" : "TERM";

    for (const process of processes) {
      yield* scanner
        .kill(process.pid, signal)
        .pipe(Effect.mapError(toUserError));
      yield* Console.log(
        `Sent SIG${signal} to ${process.label} (pid ${process.pid}) on :${process.port}`,
      );
    }
  }),
).pipe(
  Command.withDescription(
    "Stop whatever is listening on the given port(s), by process name or under a directory",
  ),
  Command.withExamples([
    {
      command: "pls kill 3000",
      description: "Gracefully stop the server on :3000",
    },
    {
      command: "pls kill -f 3000 3001",
      description: "Force-kill servers on :3000 and :3001",
    },
    {
      command: "pls kill circles",
      description: "Stop every server running under a `circles` directory",
    },
  ]),
);

pls.pipe(
  Command.withSubcommands([kill]),
  Command.run({ version: packageJson.version }),
  Effect.provide(
    PortScanner.layer.pipe(Layer.provideMerge(NodeServices.layer)),
  ),
  NodeRuntime.runMain,
);
