/**
 * Storing a salvo in a Quartz router's salvo memory, exactly as Evertz Application Note 65,
 * "Quartz Routing Switcher Remote Control Protocol", revision 1.4, section 3.11 ("Queue salvo
 * commands") documents it. These are the only salvo writes Hubble sends to any router.
 *
 * - `.QC{n}` makes salvo n the current salvo, creating it if it doesn't exist; `.QC0` deselects.
 *   Success is `.A` (the section's examples table echoes `.QC{n}` instead); failure is `.QC0`.
 * - `.QR{n}` empties salvo n: `.A` when it exists.
 * - `.QS{level}{dest},{srce}` loads one crosspoint into the current salvo, in Set Xpt's format:
 *   `.A` when it is set. The note shows one level letter per message; Hubble sends one each.
 * - `.F{n}` (section 3.3), the same as `.QF{n}`, fires a salvo. The note says the queue salvos
 *   "are the same set as the system salvos created by WinSetup", numbered 1 to 32, each holding
 *   up to 2048 crosspoints, and that only the SC-1000 (V2.36) and EQX (after January 2010)
 *   support the queue commands. It does not say whether a salvo stored this way outlasts a
 *   restart of the router.
 *
 * Any error before the end of a message is `.E` (section 4.2).
 */

/** AN65 section 3.11: salvos 1 to 32. */
export const QUARTZ_SALVO_COUNT = 32;
/** AN65 section 3.11: "Each salvo can hold up to 2048 crosspoints." */
export const QUARTZ_SALVO_CROSSPOINTS = 2048;
/** Quartz names levels by letter, V first (AN65 section 3.1). */
export const QUARTZ_SALVO_LEVELS = "VABCDEFGHIJKLMNOPQRSTUWXYZ";

/** Words for the router that can't take the queue commands. */
export const QUARTZ_SALVO_SUPPORT =
  "Evertz documents storing salvos for an EQX from January 2010 on and an SC-1000 from V2.36";

export interface QuartzSalvoCrosspoint {
  readonly destination: number;
  readonly level: number;
  readonly source: number;
}

/** One message of the store, and what the router answers when it worked. */
export interface QuartzSalvoStep {
  readonly command: string;
  /** `select`: `.A` or `.QC{n}` echoed; anything else (`.QC0`, `.E`) is a refusal. */
  readonly expect: "ack" | "select";
  /** What the step does, in the operator's words, for a refusal. */
  readonly doing: string;
  /** The closing deselect: the salvo is stored by then, so a refusal of it changes nothing. */
  readonly optional?: true;
}

/**
 * Every message that stores `crosspoints` as router salvo `salvo`, in order: select it (making
 * it), empty it, load each crosspoint, deselect. Throws before anything is sent when the salvo
 * can't be stored as given.
 */
export function quartzSalvoStoreSteps(
  salvo: number,
  crosspoints: readonly QuartzSalvoCrosspoint[],
  levels: number,
): readonly QuartzSalvoStep[] {
  if (!Number.isInteger(salvo) || salvo < 1 || salvo > QUARTZ_SALVO_COUNT)
    throw new RangeError(`Quartz keeps salvos 1 to ${String(QUARTZ_SALVO_COUNT)}`);
  if (crosspoints.length === 0) throw new RangeError("There are no routes to store");
  if (crosspoints.length > QUARTZ_SALVO_CROSSPOINTS)
    throw new RangeError(
      `A Quartz salvo holds ${String(QUARTZ_SALVO_CROSSPOINTS)} routes at most; this one has ${String(crosspoints.length)}`,
    );
  const steps: QuartzSalvoStep[] = [
    { command: `.QC${String(salvo)}\r`, expect: "select", doing: `selecting salvo ${String(salvo)}` },
    { command: `.QR${String(salvo)}\r`, expect: "ack", doing: `emptying salvo ${String(salvo)}` },
  ];
  for (const { destination, level, source } of crosspoints) {
    const letter = level >= 1 && level <= levels ? QUARTZ_SALVO_LEVELS[level - 1] : undefined;
    if (letter === undefined)
      throw new RangeError(`Level ${String(level)} is outside this Quartz's ${String(levels)} levels`);
    if (!address(destination) || !address(source))
      throw new RangeError("A route is outside the Quartz's addresses");
    steps.push({
      command: `.QS${letter}${String(destination)},${String(source)}\r`,
      expect: "ack",
      doing: `storing destination ${String(destination)} level ${letter}`,
    });
  }
  steps.push({ command: ".QC0\r", expect: "select", doing: "finishing", optional: true });
  return steps;
}

/** Whether a reply frame (without its CR) answers a step as it should. Null: not its answer. */
export function quartzSalvoReply(step: QuartzSalvoStep, frame: string): boolean | null {
  if (frame === ".E") return false;
  if (frame === ".A") return true;
  if (step.expect === "select") {
    const selected = /^\.QC([0-9]+)$/u.exec(frame);
    if (selected === null) return null;
    // `.QC0` answers a failed select; for the closing `.QC0` it is the deselect's echo.
    return step.command === ".QC0\r" || Number(selected[1]) !== 0;
  }
  return null;
}

/**
 * Why a store stopped, in the operator's words. Past the emptying step the router's salvo was
 * already changed, so it says so.
 */
export function quartzSalvoRefused(
  salvo: number,
  steps: readonly QuartzSalvoStep[],
  index: number,
  reason?: string,
): string {
  const step = steps[index];
  const message = step?.command.trim() ?? "a salvo message";
  const said = reason ?? `Quartz refused ${message} while ${step?.doing ?? "storing it"}`;
  const changed = index >= 2 ? ` Router salvo ${String(salvo)} may now hold part of it.` : "";
  return `${said}.${changed} ${QUARTZ_SALVO_SUPPORT}.`;
}

function address(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 1 && value <= 65_536;
}

/**
 * A Quartz's salvo memory, answering the section 3.11 messages as the note documents them. The
 * simulated Quartz keeps one, so Hubble's store goes through the same messages as on a router.
 */
export class QuartzSalvoMemory {
  readonly #salvos = new Map<number, Map<string, QuartzSalvoCrosspoint>>();
  #current: number | null = null;

  constructor(
    private readonly limits: {
      readonly sources: number;
      readonly destinations: number;
      readonly levels: number;
    },
  ) {}

  /** The reply to one message (with or without its CR). */
  reply(message: string): string {
    const command = message.replace(/\r$/u, "");
    const select = /^\.QC([0-9]{1,3})$/u.exec(command);
    if (select !== null) {
      const salvo = Number(select[1]);
      if (salvo === 0) {
        this.#current = null;
        return ".A";
      }
      if (salvo > QUARTZ_SALVO_COUNT) return ".QC0";
      if (!this.#salvos.has(salvo)) this.#salvos.set(salvo, new Map());
      this.#current = salvo;
      return ".A";
    }
    const reset = /^\.QR([0-9]{1,3})$/u.exec(command);
    if (reset !== null) {
      const salvo = this.#salvos.get(Number(reset[1]));
      if (salvo === undefined) return ".E";
      salvo.clear();
      return ".A";
    }
    const load = /^\.QS([A-Z]+)([0-9]+),([0-9]+)$/u.exec(command);
    if (load !== null) {
      const salvo = this.#current === null ? undefined : this.#salvos.get(this.#current);
      const destination = Number(load[2]);
      const source = Number(load[3]);
      if (
        salvo === undefined ||
        destination < 1 ||
        destination > this.limits.destinations ||
        source < 1 ||
        source > this.limits.sources
      )
        return ".E";
      const levels = [...(load[1] ?? "")].map((letter) => QUARTZ_SALVO_LEVELS.indexOf(letter) + 1);
      if (levels.some((level) => level < 1 || level > this.limits.levels)) return ".E";
      const added = levels.filter((level) => !salvo.has(`${String(destination)}:${String(level)}`));
      if (salvo.size + added.length > QUARTZ_SALVO_CROSSPOINTS) return ".E";
      for (const level of levels)
        salvo.set(`${String(destination)}:${String(level)}`, { destination, level, source });
      return ".A";
    }
    const destroy = /^\.QD([0-9]{1,3})$/u.exec(command);
    if (destroy !== null) {
      const salvo = Number(destroy[1]);
      if (!this.#salvos.delete(salvo)) return ".E";
      if (this.#current === salvo) this.#current = null;
      return ".A";
    }
    const list = /^\.QL([0-9]{1,3})?$/u.exec(command);
    if (list !== null) {
      const salvo = list[1] === undefined ? this.#current : Number(list[1]);
      return `.QL${String(salvo ?? 0)},${String(salvo === null ? 0 : (this.#salvos.get(salvo)?.size ?? 0))}`;
    }
    return ".E";
  }

  /** What `.F{n}` or `.QF{n}` fires: the salvo's crosspoints, none for a salvo never stored. */
  contents(salvo: number): readonly QuartzSalvoCrosspoint[] {
    return [...(this.#salvos.get(salvo)?.values() ?? [])];
  }
}
