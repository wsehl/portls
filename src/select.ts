import { Port } from "./Listener.ts";
import type { Listener } from "./Listener.ts";

/**
 * What a positional argument (or a config `hide` entry) refers to: a port, or
 * text matched against both the listener's directory and its process name.
 */
export type Target =
  | { readonly _tag: "Port"; readonly port: Port }
  | { readonly _tag: "Fragment"; readonly fragment: string };

/**
 * All digits is a port (`3000`); anything else is a fragment (`circles`,
 * `acme/apps`, `orbstack`). A directory literally named `3000` can be given
 * as `3000/`. Throws on an out-of-range port.
 */
export const parseTarget = (text: string): Target =>
  /^\d+$/.test(text)
    ? { _tag: "Port", port: Port.make(Number(text)) }
    : { _tag: "Fragment", fragment: text };

/** Whether `needle` occurs in `haystack` as a contiguous run; an empty needle never does. */
const containsRun = (
  haystack: ReadonlyArray<string>,
  needle: ReadonlyArray<string>,
  { anchored }: { readonly anchored: boolean },
): boolean => {
  if (needle.length === 0) {
    return false;
  }

  const matchesAt = (start: number) =>
    needle.every((part, offset) => haystack[start + offset] === part);

  return anchored
    ? matchesAt(0)
    : haystack.some((_, start) => matchesAt(start));
};

const pathSegments = (path: string): Array<string> =>
  path.split("/").filter((segment) => segment !== "");

/**
 * Whether `cwd` contains `fragment` as whole path segments: `circles` matches
 * `~/Code/circles/apps/web` but not `~/Code/circles-old`. A fragment starting
 * with `/` must match from the root. A fragment without segments (`""`, `/`)
 * matches nothing, so a typo can never select every listener.
 */
export const isInDirectory = (cwd: string, fragment: string): boolean =>
  containsRun(pathSegments(cwd), pathSegments(fragment), {
    anchored: fragment.startsWith("/"),
  });

const words = (text: string): Array<string> =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== "");

/**
 * Whether the process is called `fragment`, ignoring case, as whole words:
 * `orbstack` matches `OrbStack Helper` and `code` matches `Code Helper (Plugin)`,
 * but `web` never matches `webpack`. Both the resolved label (`vite`) and the
 * executable (`node`) count.
 */
export const isNamed = (listener: Listener, fragment: string): boolean =>
  [listener.label, listener.name].some((name) =>
    containsRun(words(name), words(fragment), { anchored: false }),
  );

export const matchesTarget = (listener: Listener, target: Target): boolean =>
  target._tag === "Port"
    ? listener.port === target.port
    : isNamed(listener, target.fragment) ||
      (listener.cwd !== null && isInDirectory(listener.cwd, target.fragment));

/** Explicit selection: everything matching any target. Nothing is ever hidden here. */
export const selectListeners = (
  listeners: ReadonlyArray<Listener>,
  targets: ReadonlyArray<Target>,
): ReadonlyArray<Listener> =>
  listeners.filter((listener) =>
    targets.some((target) => matchesTarget(listener, target)),
  );

/**
 * Apps and system processes that listen on ports but are never dev servers.
 * Most run from `/` and are hidden anyway; these names also cover them when
 * started from a terminal inside a project, which gives them that cwd.
 * Matched like positional arguments. Containers' published ports go through
 * OrbStack and Docker Desktop, so those two must never be listed here.
 */
export const builtInHidden: ReadonlyArray<Target> = [
  // macOS: AirPlay Receiver, Continuity/Handoff, AirDrop, Shortcuts
  "ControlCenter",
  "rapportd",
  "sharingd",
  "siriactionsd",
  // Desktop apps with local helper servers
  "Raycast",
  "Spotify",
  "figma_agent",
  "Dropbox",
  "Discord",
  // Editor extension hosts (random language-server and helper ports)
  "Code Helper",
  "Cursor Helper",
  // Tailscale's network extension
  "IPNExtension",
].map(parseTarget);

export interface BackgroundRules {
  /** The user's home directory; empty when unknown. */
  readonly home: string;
  /** Built-in entries followed by the user's config. */
  readonly hide: ReadonlyArray<Target>;
}

/**
 * Dev servers run inside a project. GUI apps and daemons are started from `/`
 * by launchd/init, and some apps' bundled servers from the home
 * directory; neither is a project. Listeners matching a hide rule count too.
 */
export const isBackgroundListener = (
  listener: Listener,
  { home, hide }: BackgroundRules,
): boolean =>
  listener.cwd === "/" ||
  (home !== "" && listener.cwd === home) ||
  hide.some((target) => matchesTarget(listener, target));

/** e.g. `on :3000, matching circles`, for "nothing matched" errors. */
export const describeTargets = (targets: ReadonlyArray<Target>): string =>
  targets
    .map((target) =>
      target._tag === "Port"
        ? `on :${target.port}`
        : `matching ${target.fragment}`,
    )
    .join(", ");
