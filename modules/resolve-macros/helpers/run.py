"""Serialized macro execution and resumable operator steps."""
import fcntl
import json
import os
import tempfile
import uuid
from contextlib import contextmanager
from pathlib import Path

from grade import LEVELS, Session, assign_group, find_node, key, key_feedback, nodes, clear_lut, replace_tree, set_lut, set_node, switch_on, switch_rows, uid
from settings import Problem, need, write_settings, write_settings_step


def atomic(path, data):
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, encoding="utf-8", delete=False) as out:
        name = out.name
        try:
            json.dump(data, out, ensure_ascii=False, separators=(",", ":"))
            out.flush()
            os.fsync(out.fileno())
        except BaseException:
            os.unlink(name)
            raise
    try:
        os.replace(name, path)
    finally:
        if os.path.exists(name):
            os.unlink(name)


class Store:
    def __init__(self, root, scope):
        self.root = Path(root)
        self.run_file = self.root / ("run-" + key(scope)[:32] + ".json")
        self.switch_file = self.root / "node-states.json"

    @staticmethod
    def read(path, default):
        if not path.exists():
            return default
        return json.loads(path.read_text(encoding="utf-8"))

    def journal(self):
        return self.read(self.run_file, {"status": "idle"})

    def write(self, run):
        atomic(self.run_file, run)

    @contextmanager
    def lock(self):
        self.root.mkdir(parents=True, exist_ok=True, mode=0o700)
        with (self.root / "resolve.lock").open("a+b") as lock:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError as error:
                raise Problem("Another Resolve macro is running on this Mac.") from error
            yield

    def remembered(self, graph, token, default=True):
        return self.read(self.switch_file, {}).get(graph, {}).get(token, default)

    def remember(self, graph, token, value):
        states = self.read(self.switch_file, {})
        states.setdefault(graph, {})[token] = value
        atomic(self.switch_file, states)

    def forget(self, graph):
        states = self.read(self.switch_file, {})
        if graph in states:
            del states[graph]
            atomic(self.switch_file, states)


def public(run):
    return {k: v for k, v in run.items() if k in {
        "id", "macroId", "name", "status", "total", "completed", "index", "message", "results", "confirmation"}}


def switch_steps(steps):
    return [(i, s) for i, s in enumerate(steps) if isinstance(s, dict) and s.get("kind") == "switch"]


def with_feedback(run, session, store, readback):
    """The reply to a run, with its key's node state when the macro switches nodes. Steps this run
    switched use their own readback; any other is read the way a poll reads it."""
    reply = public(run)
    switches = switch_steps(run["steps"])
    if switches:
        try:
            reply["feedback"] = key_feedback([s for _, s in switches], switch_rows(session, switches, store, readback))
        except Exception as error:  # the run's result stands; the next poll shows the node
            reply["feedback"] = {"state": "unavailable", "message": str(error)}
    return reply


def node_states(store, connect, spec):
    """Read-only: what each subscribed key's Switch node steps find in Resolve now. Takes no lock, so
    a press is never refused because a poll is reading, and writes nothing."""
    macros = spec.get("macros")
    need(isinstance(macros, list) and len(macros) <= 256, "Invalid node state request.")
    session = Session(connect())
    states = {}
    for macro in macros:
        need(isinstance(macro, dict) and isinstance(macro.get("id"), str) and isinstance(macro.get("steps"), list),
             "Invalid node state request.")
        switches = switch_steps(macro["steps"][:64])
        states[macro["id"]] = key_feedback([s for _, s in switches], switch_rows(session, switches, store)) if switches \
            else {"state": "unavailable", "message": "This macro switches no node."}
    return {"macros": states}


def anchor(session):
    return [uid(session.project), uid(session.timeline) if session.timeline is not None else None,
            uid(session.clip) if session.clip is not None else None]


class WaitForEdit(Exception):
    def __init__(self, message, identity, confirmation):
        super().__init__(message)
        self.identity = identity
        self.confirmation = confirmation


def perform(session, step, store, waiting=None):
    kind = step["kind"]
    if kind in ("resolution", "color", "colorSpaces", "inherit"):
        return write_settings(session.project, session.settings_timeline(step), step)
    if kind == "settings":
        return write_settings_step(session.project, session.settings_timeline(step), step)
    if kind == "group":
        return assign_group(session, step)
    step = session.concrete(step)
    target = session.target(step)
    if waiting:
        need(waiting["target"] == target.identity, "The target graph changed while paused. Restore the original target before continuing.")
    if kind == "switch":
        return set_node(session, target, step, store)
    if kind == "replace":
        return replace_tree(session, target, step, store)
    if kind in ("lut", "addLut"):
        index = find_node(target.graph, step, optional=(kind == "addLut"))
        if index is None:
            reason = ""
            if not waiting and step.get("uiMode") == "auto":
                from visual import NeedsLabel, append_node
                try:
                    index, reason = append_node(session, target, step)
                except NeedsLabel as label:
                    raise WaitForEdit(str(label), target.identity, "Check node and apply LUT") from label
            if index is None:
                if waiting and waiting.get("message"):
                    raise WaitForEdit(waiting["message"], target.identity, "Check node and apply LUT")
                raise WaitForEdit(f"{reason}In {target.title}, append a serial node and label it “{step['node']}”. "
                                  "Continue to apply the LUT to that node.", target.identity, "Check node and apply LUT")
        if kind == "lut" and step.get("removeLut") is True:
            done = clear_lut(target, index)
        else:
            done = set_lut(session.project, target, index, step["lut"])
        if kind == "lut" and step.get("nodeOn") is True:
            done += " · " + switch_on(session, target, step, index, store)
        return done
    need(kind == "stillNode", "Unknown macro step.")
    index = find_node(target.graph, step)
    family, album, label, album_object, _ = session.still(step)
    source = step["sourceNode"]
    if waiting:
        return f"{target.title} · {step['node']} · {label} (operator confirmed the node copy)"
    reason = ""
    if step.get("uiMode") == "auto":
        from visual import copy_node
        done, reason = copy_node(session, target, step, album_object)
        if done:
            return f"{target.title} · {step['node']} · {label} (Color page drag sent)"
    raise WaitForEdit(f"{reason}In {target.title}, open {family} / {album}, right-click “{label}” and choose Display Node Graph. "
                      f"Drag source node “{source}” onto node {index} “{step['node']}”, then confirm the copy here.",
                      target.identity, "I copied the node · continue")


def run_macro(store, connect, command, spec):
    with store.lock():
        previous = store.journal()
        if command in ("resume", "cancel"):
            need(spec.get("runId") and spec["runId"] == previous.get("id"), "This run changed. Refresh the last run.")
        if command == "cancel":
            need(previous["status"] in ("waiting", "running"), "There is no unfinished run to cancel.")
            previous.update(status="cancelled", message="Run cancelled. The steps it finished stay as they are.")
            previous.pop("wait", None)
            store.write(previous)
            return public(previous)
        if command == "resume":
            need(previous["status"] == "waiting", "Only an operator step can be continued.")
            session = Session(connect())
            need(anchor(session) == previous["anchor"], "Restore the project, timeline and playhead clip used by this run.")
            run = previous
        else:
            need(command == "run", "Unknown execution request.")
            if previous["status"] == "waiting" and previous["macroId"] == spec.get("id"):
                return public(previous)
            need(previous["status"] not in ("waiting", "running"),
                 "A prior run is unfinished. Open Resolve in Hubble to continue or cancel it.")
            need(isinstance(spec.get("steps"), list) and 1 <= len(spec["steps"]) <= 64, "A macro needs 1–64 steps.")
            session = Session(connect())
            run = {"id": str(uuid.uuid4()), "macroId": spec["id"], "name": spec["name"], "steps": spec["steps"],
                   "total": len(spec["steps"]), "anchor": anchor(session), "results": [], "completed": 0}
        readback = {}
        for i in range(run["completed"], run["total"]):
            waiting = run.get("wait")
            step = run["steps"][i]
            if waiting:
                # A wrong graph or disambiguation should leave the checkpoint available.
                need(session.target(step).identity == waiting["target"], "Restore the target graph before continuing.")
            run.update(status="running", index=i + 1, message=f"Running step {i + 1} of {run['total']}.")
            store.write(run)
            try:
                result = perform(session, step, store, waiting)
            except WaitForEdit as pause:
                run.update(status="waiting", message=str(pause), confirmation=pause.confirmation, wait={"target": pause.identity, "message": str(pause)})
                store.write(run)
                return public(run)
            except Exception as error:
                run.update(status="error", message=f"Step {i + 1} of {run['total']} · {error}")
                store.write(run)
                return with_feedback(run, session, store, readback)
            if step.get("kind") == "switch" and session.switched is not None:
                readback[i], session.switched = session.switched, None
            run.pop("wait", None)
            run.pop("confirmation", None)
            run["completed"] = i + 1
            run["results"].append(result)
            store.write(run)
        run.update(status="done", message=f"{run['name']} completed all {run['total']} steps.")
        store.write(run)
        return with_feedback(run, session, store, readback)
