"""Verified visible-Color-page operations with an explicit guided fallback."""
import json
import os
import shutil
import stat
import subprocess
import tempfile
import time
from pathlib import Path

from grade import LEVELS, Session, find_node, nodes, uid
from settings import Problem, need, properties


def executable():
    # Hubble stages package assets read-only. Its per-generation scratch is private.
    root = os.environ.get("HUBBLE_HELPER_SCRATCH")
    bundled = Path(__file__).with_name("ResolveColorPage.bin")
    if not root or not bundled.is_file():
        return None
    folder = Path(root) / "resolve-color-page"
    folder.mkdir(mode=0o700, exist_ok=True)
    target = folder / "ResolveColorPage"
    if not target.exists():
        with tempfile.NamedTemporaryFile(dir=folder, delete=False) as out:
            name = out.name
            try:
                with bundled.open("rb") as src:
                    shutil.copyfileobj(src, out)
                os.fchmod(out.fileno(), stat.S_IRUSR | stat.S_IXUSR)
            except BaseException:
                os.unlink(name)
                raise
        os.replace(name, target)
    return target


def clip_layers(layer=None):
    tool = executable()
    need(tool is not None, "The local Resolve Color page helper is unavailable.")
    args = [str(tool), "clip-layers"]
    if layer is not None:
        need(layer in ("IDT", "ADJ"), "Choose IDT or ADJ.")
        args.append(layer)
    try:
        out = subprocess.run(args, capture_output=True, text=True, timeout=4, check=True)
        result = json.loads(out.stdout)
    except (subprocess.SubprocessError, OSError, ValueError) as error:
        raise Problem("Could not read the Resolve node graph selector.") from error
    need(result.get("status") == "ok", result.get("message") or "Resolve’s node graph selector is unavailable.")
    if layer is not None:
        need(result.get("active") == layer and result.get("graph") == "Clip - " + layer,
             "Resolve did not confirm the requested clip layer.")
    names = result.get("layers")
    return {**{k: result[k] for k in ("graph", "active", "available")},
            "layers": names if isinstance(names, list) and all(isinstance(n, str) for n in names) else []}


def eligible(session, target, step):
    live = Session(session.resolve)
    if live.timeline is None or uid(live.project) != uid(session.project) or uid(live.timeline) != uid(session.timeline):
        raise Problem("The active project or timeline changed during the macro.")
    if target.level == "clip" and (live.clip is None or uid(live.clip) != target.owner_id):
        raise Problem("The active clip changed during the macro.")
    if target.level in ("pre", "post"):
        group = live.clip.GetColorGroup() if live.clip is not None else None
        if group is None or group.GetName() != target.owner_name:
            return "The named group is outside the visible clip. "
    if target.level == "clip" and (int(properties(session.project).get("nodeStackLayers", "1")) != 1 or step.get("layer", 1) != 1):
        return "This clip uses multiple node-stack layers. "
    return ""


def gesture(session, target, args, album=None):
    tool = executable()
    if tool is None:
        return False, "The local Color page helper is unavailable. "
    if session.resolve.GetCurrentPage() != "color":
        if not session.resolve.OpenPage("color"):
            return False, "The Color page could not be opened. "
    if album is not None:
        if not session.project.GetGallery().SetCurrentStillAlbum(album):
            return False, "The gallery album could not be opened. "
    try:
        out = subprocess.run([str(tool), args[0], LEVELS[target.level], *args[1:]],
                             capture_output=True, text=True, timeout=23, check=True)
        reply = json.loads(out.stdout)
    except (subprocess.SubprocessError, OSError, ValueError) as error:
        raise Problem("The Color page helper lost contact. Check the target graph before running the macro again.") from error
    if reply.get("status") == "sent":
        return True, ""
    message = str(reply.get("message", "The Color page could not verify the visible target."))
    if reply.get("status") == "uncertain":
        raise Problem(message + " Inspect the graph before retrying.")
    return False, message + " "


class NeedsLabel(Problem):
    pass


def append_node(session, target, step):
    reason = eligible(session, target, step)
    if reason:
        return None, reason
    before = nodes(target.graph)
    sent, reason = gesture(session, target, ["append"])
    if not sent:
        return None, reason
    for _ in range(12):
        revised = session.target(step)
        after = nodes(revised.graph)
        if len(after) == len(before) + 1 and after[:-1] == before and not after[-1]["label"]:
            index = after[-1]["index"]
            if session.release >= (21, 1, 2):
                labelled = revised.graph.SetNodeLabel(index, step["node"])
            else:
                labelled, _ = gesture(session, revised, ["label", str(index), step["node"]])
            if not labelled:
                raise NeedsLabel(f"Node {index} was appended in {target.title}. Label that new node “{step['node']}”, then continue to apply its LUT.")
            for _ in range(10):
                if revised.graph.GetNodeLabel(index) == step["node"]:
                    break
                time.sleep(0.1)
            need(find_node(revised.graph, step) == index, "The new node could not be verified. Inspect the graph before retrying.")
            target.graph = revised.graph
            return index, ""
        time.sleep(0.1)
    raise Problem("Append Node was sent but a single new node could not be verified in the requested graph. Inspect Resolve before retrying.")


def copy_node(session, target, step, album):
    reason = eligible(session, target, step)
    if reason:
        return False, reason
    index = find_node(target.graph, step)
    before = nodes(target.graph)
    sent, reason = gesture(session, target, ["copy", step["still"], step["sourceNode"], step["node"], str(index)], album)
    if sent:
        after = nodes(session.target(step).graph)
        need(len(before) == len(after) and all(b == a for b, a in zip(before, after) if b["index"] != index),
             "The visible node graph changed during the copy. Inspect the graph before running the macro again.")
    return sent, reason
