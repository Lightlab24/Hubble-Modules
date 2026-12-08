"""Resolve graph and gallery operations. Graph handles never outlive an operation."""
import hashlib
import json
import os
import tempfile
from pathlib import Path
from settings import Problem, need, positive, text

LEVELS = {"pre": "Group Pre-Clip", "clip": "Clip", "post": "Group Post-Clip", "timeline": "Timeline"}
LUT_ROOTS = (Path("/Library/Application Support/Blackmagic Design/DaVinci Resolve/LUT"),
             Path.home() / "Library/Application Support/Blackmagic Design/DaVinci Resolve/LUT")
RESOLVE_CONFIG = Path.home() / "Library/Preferences/Blackmagic Design/DaVinci Resolve/config.dat"
LUT_EXTENSIONS = {".cube", ".3dl", ".dat", ".ilut", ".olut", ".vlt", ".look", ".csp", ".mga", ".itx", ".lut", ".dctl"}


def sequence(value, what):
    need(isinstance(value, (list, tuple)), f"Resolve could not list {what}.")
    return list(value)


def unique(items, name):
    need(len(items) > 0, f"No match for {name}.")
    need(len(items) == 1, f"Multiple matches for {name}. Narrow the target before running.")
    return items[0]


def uid(obj):
    ident = obj.GetUniqueId() if obj is not None else None
    need(isinstance(ident, str) and ident, "Resolve did not return a stable target ID.")
    return ident


def key(parts):
    return hashlib.sha256(json.dumps(parts, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def nodes(graph):
    count = graph.GetNumNodes()
    need(type(count) is int and count >= 0, "Resolve could not read this node graph.")
    rows = []
    for index in range(1, count + 1):
        label = graph.GetNodeLabel(index)
        if label is None:
            label = ""
        need(isinstance(label, str), f"Resolve could not read node {index}. Refresh the graph.")
        rows.append({"index": index, "label": label})
    return rows


def find_node(graph, step, optional=False):
    name = text(step.get("node"), "node label")
    matches = [n["index"] for n in nodes(graph) if n["label"] == name]
    tie = step.get("index", 0)
    if not matches and optional:
        return None
    if len(matches) > 1 and tie:
        need(tie in matches, f"Node {tie} is no longer labelled “{name}”.")
        return tie
    return unique(matches, f"node “{name}”")


class Target:
    def __init__(self, session, step, resolved_group=None):
        level = step["level"]
        need(level in LEVELS, "Choose a graph level.")
        self.level = level
        self.title = LEVELS[level]
        self.context = [uid(session.project), uid(session.timeline), level]
        self.owner_name = ""
        self.owner_id = ""
        if level == "timeline":
            self.graph = session.timeline.GetNodeGraph()
        elif level == "clip":
            clip = session.current_clip()
            layer = positive(step.get("layer", 1), "clip layer")
            self.graph = clip.GetNodeGraph(layer)
            self.owner_id, self.owner_name = uid(clip), clip.GetName()
            version = clip.GetCurrentVersion() or {}
            self.context += [self.owner_id, layer, version]
            self.title += f" layer {layer} · {self.owner_name}"
        else:
            name = step.get("group", "")
            group = resolved_group
            if group is None:
                group = session.named_group(name) if name else session.current_clip().GetColorGroup()
            need(group is not None, "The current clip has no color group. Choose a group or assign the clip first.")
            self.owner_name = group.GetName()
            self.context = [uid(session.project), level, self.owner_name]
            self.graph = group.GetPreClipNodeGraph() if level == "pre" else group.GetPostClipNodeGraph()
            self.title += f" · {self.owner_name}"
        need(self.graph is not None, f"Resolve could not open {self.title}.")
        self.identity = key(self.context)


class Session:
    def __init__(self, resolve):
        self.resolve = resolve
        self.version = resolve.GetVersionString()
        self.release = tuple(int(x) for x in resolve.GetVersion()[:3])
        self.project = resolve.GetProjectManager().GetCurrentProject()
        need(self.project is not None, "Open a Resolve project first.")
        self.timeline = self.project.GetCurrentTimeline()
        self.clip = self.timeline.GetCurrentVideoItem() if self.timeline is not None else None
        self.switched = None  # the last Switch node step's readback in this run
        self.lookups = {}  # node lookups already made by switch_rows in this session

    def timelines(self):
        count = self.project.GetTimelineCount()
        need(type(count) is int and count >= 0, "Resolve could not enumerate project timelines.")
        for index in range(1, count + 1):
            timeline = self.project.GetTimelineByIndex(index)
            if timeline is not None:
                yield timeline

    def settings_timeline(self, step):
        name = step.get("timelineName", "") if step.get("scope") == "timeline" else ""
        return unique([t for t in self.timelines() if t.GetName() == name], f"timeline “{name}”") if name else self.timeline

    def current_clip(self):
        need(self.clip is not None, "Move the playhead over a video clip on the active timeline.")
        return self.clip

    def target(self, step, resolved_group=None):
        need(self.timeline is not None, "Open a timeline before targeting a graph.")
        return Target(self, self.concrete(step), resolved_group)

    def clip_layer_count(self):
        """Layers of the playhead clip's node stack, by asking for each graph in turn."""
        clip = self.current_clip()
        count = 0
        for layer in range(1, 17):
            if clip.GetNodeGraph(layer) is None:
                break
            count = layer
        return count

    def auto_places(self):
        """Every node layer the playhead clip passes through, in Resolve's order."""
        places = []
        group = self.clip.GetColorGroup() if self.clip is not None else None
        if group is not None:
            places.append({"level": "pre", "group": ""})
        if self.clip is not None:
            places += [{"level": "clip", "layer": layer} for layer in range(1, self.clip_layer_count() + 1)]
        if group is not None:
            places.append({"level": "post", "group": ""})
        places.append({"level": "timeline"})
        return places

    def concrete(self, step):
        """A step on Auto finds the one node layer holding its node; any other step is returned as is."""
        if step.get("level") != "auto":
            return step
        need(self.timeline is not None, "Open a timeline before targeting a graph.")
        name = text(step.get("node"), "node label")
        found = []
        for place in self.auto_places():
            candidate = {**step, **place}
            target = Target(self, candidate)
            if any(row["label"] == name for row in nodes(target.graph)):
                found.append((candidate, target.title))
        need(found, f"No node named “{name}” on any node layer of this clip.")
        need(len(found) == 1, f"“{name}” is on more than one node layer ({', '.join(title for _, title in found)}). "
                              "Choose its node layer in the step.")
        return found[0][0]

    def groups(self):
        return sequence(self.project.GetColorGroupsList(), "color groups")

    def named_group(self, name):
        return unique([g for g in self.groups() if g.GetName() == name], f"group “{name}”")

    def albums(self, family_filter=""):
        gallery = self.project.GetGallery()
        need(gallery is not None, "Resolve could not open the gallery.")
        for family, load in (("Gallery", gallery.GetGalleryStillAlbums), ("PowerGrade", gallery.GetGalleryPowerGradeAlbums)):
            if family_filter and family != family_filter:
                continue
            for album in sequence(load(), "gallery albums"):
                yield family, gallery.GetAlbumName(album), album

    def stills(self, step):
        family, album_name = step.get("family", ""), step.get("album", "")
        for current_family, name, album in self.albums(family):
            if album_name and album_name != name:
                continue
            for still in sequence(album.GetStills(), "stills"):
                label = album.GetLabel(still)
                if label:
                    yield current_family, name, label, album, still

    def still(self, step):
        name = text(step.get("still"), "gallery still label")
        matches = [s for s in self.stills(step) if s[2] == name]
        if len(matches) > 1 and step.get("family") and step.get("album"):
            raise Problem(f"Multiple stills named “{name}” in {step['family']} / {step['album']}. Give the intended still a unique label in Resolve.")
        return unique(matches, f"still “{name}” in the selected albums")


def reads_node_state(session):
    """Resolve 21.2 added Graph.GetNodeEnabled. 21.1.x can switch a node but not read it."""
    return session.release >= (21, 2, 0)


def switch_token(session, graph, step, index):
    # An index is only part of a named switch identity when it disambiguates duplicates.
    duplicate = sum(n["label"] == step["node"] for n in nodes(graph)) > 1 if not reads_node_state(session) else False
    return key([step["node"], index if duplicate else None])


def read_enabled(graph, index):
    state = graph.GetNodeEnabled(index)
    need(type(state) is bool, "Resolve could not read the node’s enabled state.")
    return state


def switch_readback(target, step, index, enabled, observed):
    """One switch step's node as a key shows it. key names the node, so two steps on it count once."""
    return {"key": f"{target.identity}:{index}", "where": f"{target.title} · {step['node']}",
            "enabled": enabled, "observed": observed}


def node_state(session, step, store):
    """What a switch step's node is now, found exactly as a run finds it. Reads only: nothing is
    switched or remembered. On 21.1.x the state is the one this module last set, and unknown until it
    has set one, since that Resolve cannot read a node and so cannot see one switched by hand."""
    need(step.get("mode") in ("on", "off", "toggle"), "Choose On, Off or Toggle.")
    step = session.concrete(step)
    target = session.target(step)
    index = find_node(target.graph, step)
    if reads_node_state(session):
        return switch_readback(target, step, index, read_enabled(target.graph, index), True)
    enabled = store.remembered(target.identity, switch_token(session, target.graph, step, index), None)
    need(enabled is not None, f"Resolve {session.version} can’t read whether {step['node']} is on. "
                              "The key shows it once Hubble has switched the node.")
    return switch_readback(target, step, index, enabled, False)


def key_feedback(steps, rows):
    """A key running Switch node steps is lit when every node is in the state its step sets: On for
    On and Toggle, Off for Off. When steps switch the same node, the last one decides. Any node that
    can't be read makes the key unavailable. rows yields one readback (or {"error"}) per step.
    switches lists each step's node and state in step order, so the module can show what a press
    will leave before Resolve answers, on this key and on every other key that switches the node."""
    wanted = {}
    switches = []
    for step, row in zip(steps, rows):
        if "error" in row:
            return {"state": "unavailable", "message": row["error"]}
        wanted[row["key"]] = (step.get("mode") != "off", row)
        switches.append({"key": row["key"], "mode": step.get("mode"), "on": row["enabled"]})
    nodes_now = [{"where": row["where"], "on": row["enabled"], "observed": row["observed"]} for _, row in wanted.values()]
    lit = all(row["enabled"] is want for want, row in wanted.values())
    return {"state": "active" if lit else "inactive", "message": "", "nodes": nodes_now, "switches": switches}


def switch_rows(session, steps, store, known=None):
    """Readbacks for switch steps, read lazily so the first one that fails ends the reading. Steps
    that name the same node are looked up once per session, whichever key or mode they belong to."""
    for position, step in steps:
        if known and position in known:
            yield known[position]
            continue
        if step.get("mode") not in ("on", "off", "toggle"):
            yield {"error": "Choose On, Off or Toggle."}
            continue
        lookup = json.dumps({k: v for k, v in step.items() if k != "mode"}, sort_keys=True, ensure_ascii=False, default=str)
        if lookup not in session.lookups:
            try:
                session.lookups[lookup] = node_state(session, step, store)
            except Exception as error:  # a missing node, a closed timeline or Resolve refusing a call
                session.lookups[lookup] = {"error": str(error) or "Resolve could not read this node."}
        yield session.lookups[lookup]


def set_node(session, target, step, store):
    graph = target.graph
    index = find_node(graph, step)
    mode = step["mode"]
    need(mode in ("on", "off", "toggle"), "Choose On, Off or Toggle.")
    observed = reads_node_state(session)
    token = None if observed else switch_token(session, graph, step, index)
    # Node Switch's original first press switches off. Older Resolve cannot observe hand edits.
    previous = read_enabled(graph, index) if observed else store.remembered(target.identity, token)
    enabled = not previous if mode == "toggle" else mode == "on"
    if not observed or previous is not enabled:
        need(graph.SetNodeEnabled(index, enabled), f"Resolve rejected the node switch on {target.title}.")
    if observed:
        need(graph.GetNodeEnabled(index) is enabled, "The node switch did not match Resolve readback.")
    else:
        store.remember(target.identity, token, enabled)
    # The run's own readback, so a key shows the new state without reading Resolve again.
    session.switched = switch_readback(target, step, index, enabled, observed)
    return f"{target.title} · {step['node']} {'On' if enabled else 'Off'}"


def set_lut(project, target, index, path):
    path = text(path, "Resolve LUT path", 2048)
    graph = target.graph
    if not graph.SetLUT(index, path):
        # Refresh only a failed LUT lookup. Both calls set the same LUT and are idempotent.
        need(project.RefreshLUTList() and graph.SetLUT(index, path), f"Resolve could not apply “{path}”. Install it in a Resolve LUT folder.")
    actual = graph.GetLUT(index)
    need(isinstance(actual, str) and actual, "Resolve accepted the LUT but returned no LUT on the node.")
    a, b = Path(actual).as_posix(), Path(path).as_posix()
    need(a == b or (os.path.isabs(b) and b.endswith("/" + a.lstrip("/"))) or
         (os.path.isabs(a) and a.endswith("/" + b.lstrip("/"))),
         f"Resolve returned a different LUT: {actual}.")
    return f"{target.title} · node {index} · {actual}"


def clear_lut(target, index):
    """Takes the LUT off a node. Resolve 21.1 accepts an empty path for this (tested on real Resolve)."""
    if target.graph.GetLUT(index):
        need(target.graph.SetLUT(index, ""), f"Resolve would not remove the LUT from node {index} on {target.title}.")
    need(target.graph.GetLUT(index) == "", f"Resolve still shows a LUT on node {index} on {target.title}.")
    return f"{target.title} · node {index} · No LUT"


def switch_on(session, target, step, index, store):
    graph = target.graph
    need(graph.SetNodeEnabled(index, True), f"Resolve would not switch node {index} on in {target.title}.")
    if reads_node_state(session):
        need(graph.GetNodeEnabled(index) is True, "The node did not read back as on.")
    else:
        # Older Resolve can't read the node, so a later toggle and its key go by what was set here.
        store.remember(target.identity, switch_token(session, graph, step, index), True)
    return "Node on"


def replace_tree(session, target, step, store):
    family, album_name, label, album, still = session.still(step)
    mode = step.get("keyframes", 0)
    need(type(mode) is int and mode in (0, 1, 2), "Choose a keyframe alignment.")
    with tempfile.TemporaryDirectory(prefix="hubble-resolve-grade-") as directory:
        need(album.ExportStills([still], directory, "grade", "jpg"), "Resolve could not export the gallery still.")
        files = [p for p in Path(directory).rglob("*") if p.is_file() and p.suffix.lower() == ".drx"]
        drx = unique(files, "the exported DRX sidecar")
        need(target.graph.ApplyGradeFromDRX(str(drx), mode), "Resolve rejected the DRX for this graph.")
    store.forget(target.identity)
    # Resolve invalidates the old Graph on successful application.
    refreshed = session.target(step)
    count = refreshed.graph.GetNumNodes()
    need(type(count) is int and count > 0, "The grade was applied but the replacement graph could not be read.")
    return f"{target.title} · {family} / {album_name} / {label} · {count} nodes"


def video_items(timeline, track=None):
    count = timeline.GetTrackCount("video")
    need(type(count) is int and count >= 0, "Resolve did not report video tracks.")
    if track is not None:
        need(1 <= positive(track, "video track") <= count, f"Video track {track} is unavailable.")
    for i in ([track] if track is not None else range(1, count + 1)):
        yield from sequence(timeline.GetItemListInTrack("video", i), f"video track {i}")


def assign_group(session, step):
    need(session.timeline is not None, "Open a timeline before assigning clips.")
    mode = step["clips"]
    if mode == "current":
        clips = [session.current_clip()]
    elif mode == "selected":
        selected = sequence(session.timeline.GetSelectedClips(), "selected timeline clips")
        ids = {uid(c) for c in selected}
        clips = [c for c in video_items(session.timeline) if uid(c) in ids]
    elif mode == "name":
        label = text(step.get("clipName"), "clip name")
        clips = [c for c in video_items(session.timeline) if c.GetName() == label]
    else:
        need(mode == "track", "Choose a clip selection.")
        clips = list(video_items(session.timeline, step["track"]))
    clips = list({uid(c): c for c in clips}.values())
    need(clips, "No video clips match this selection.")
    name = text(step["group"], "group name")
    matches = [g for g in session.groups() if g.GetName() == name]
    if not matches and step.get("create") is True:
        group = session.project.AddColorGroup(name)
        need(group is not None and group.GetName() == name, f"Could not create group “{name}”.")
    else:
        group = unique(matches, f"group “{name}”")
    changed = 0
    for clip in clips:
        existing = clip.GetColorGroup()
        if existing is not None and existing.GetName() == name:
            continue
        if not clip.AssignToColorGroup(group):
            raise Problem(f"Group assignment stopped at “{clip.GetName()}”. {changed} of {len(clips)} clips were reassigned.")
        changed += 1
        now = clip.GetColorGroup()
        need(now is not None and now.GetName() == name,
             f"Resolve did not verify group membership for “{clip.GetName()}” after {changed} writes.")
    return f"{len(clips)} video clips in “{name}” · {changed} reassigned"


def custom_lut_roots(config=None):
    """The extra LUT folders set in Resolve's Preferences (General > LUT locations)."""
    try:
        lines = Path(config or RESOLVE_CONFIG).read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return []
    roots = []
    for line in lines:
        key, sep, value = line.partition("=")
        key = key.strip()
        if sep and key.startswith("Custom.LUT.Path.") and key.rsplit(".", 1)[1].isdigit() and value.strip():
            roots.append(Path(value.strip()).expanduser())
    return roots


def lut_roots(config=None):
    """(folder, label prefix) for every folder Resolve lists LUTs from: its own two, then the user's."""
    seen, roots = set(), []
    for root, prefix in [(r, "") for r in LUT_ROOTS] + [(r, r.name + "/") for r in custom_lut_roots(config)]:
        key = os.path.realpath(root)
        if key not in seen:
            seen.add(key)
            roots.append((root, prefix))
    return roots


def available_luts(search, config=None):
    for root, prefix in lut_roots(config):
        if not root.is_dir():
            continue
        for directory, folders, filenames in os.walk(root):
            folders[:] = sorted(d for d in folders if not d.startswith("."))
            for name in sorted(filenames):
                path = Path(directory) / name
                relative = prefix + path.relative_to(root).as_posix()
                if path.suffix.lower() in LUT_EXTENSIONS and search in relative.casefold():
                    yield {"label": relative, "lut": str(path)}
