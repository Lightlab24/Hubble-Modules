"""Local stdio entry for the Hubble helper and Blackmagic's bundled Python."""
import itertools
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from grade import LEVELS, Session, available_luts, nodes, sequence, uid
from run import Store, node_states, public, run_macro
from settings import CATALOG, Problem, capture_profile, custom_flag, need, properties


def connect():
    modules = "/Library/Application Support/Blackmagic Design/DaVinci Resolve/Developer/Scripting/Modules"
    sys.path.append(modules)
    import DaVinciResolveScript as bmd
    resolve = bmd.scriptapp("Resolve")
    need(resolve is not None, "Open Resolve and set Preferences › System › General › External scripting using to Local.")
    return resolve


def matches_node(search, label, group):
    label = label.casefold()
    if search in label or search in group:
        return True
    if group and search.startswith(group + " "):
        return search[len(group) + 1:] in label
    if group and search.endswith(" " + group):
        return search[:-len(group) - 1] in label
    return False


def node_choices(session, step, all_groups, inline, search):
    need(session.timeline is not None, "Open a timeline to browse its nodes.")
    level = step.get("level")
    group_name = step.get("group", "")
    active_group = session.clip.GetColorGroup() if inline and session.clip is not None else None
    active_name = active_group.GetName() if active_group is not None else None

    def targets():
        if not all_groups:
            for lv in ([level] if level in LEVELS else LEVELS):
                yield lv, group_name, None
            return
        if inline and level in LEVELS:
            yield level, group_name, None
        if session.clip is not None:
            # Every layer of the clip's node stack, so a node is found whichever layer holds it.
            for layer in range(1, session.clip_layer_count() + 1):
                yield "clip", "", layer
        yield "timeline", "", None
        for group in session.groups():
            name = group.GetName()
            for lv in ("pre", "post"):
                yield lv, "" if inline and not group_name and name == active_name else name, group

    seen = set()
    for lv, name, group in targets():
        layer = group if lv == "clip" and isinstance(group, int) else step.get("layer", 1)
        if lv == "clip":
            group = None
        try:
            target = session.target({**step, "level": lv, "group": name, "layer": layer}, group)
        except Problem:
            if not all_groups and level in LEVELS:
                raise
            continue
        if target.identity in seen:
            continue
        seen.add(target.identity)
        owner = target.owner_name.casefold() if lv in ("pre", "post") else ""
        for row in nodes(target.graph):
            if row["label"] and (not inline or matches_node(search, row["label"], owner)):
                yield {"label": f"{target.title} · {row['index']:02} · {row['label']}",
                       "level": lv, "index": row["index"], "node": row["label"],
                       **({"layer": layer} if lv == "clip" else {}),
                       **({"group": name} if lv in ("pre", "post") else {})}


def group_choices(session, step, inline):
    current = session.clip.GetColorGroup() if inline and session.clip is not None else None
    current_name = current.GetName() if current is not None else None
    if current_name and step.get("level") in ("pre", "post"):
        yield {"label": f"Current clip’s group · {current_name}", "group": "", "detail": current_name}
    for group in session.groups():
        name = group.GetName()
        yield {"label": name, "group": name, **({"detail": "Current clip’s group"} if name == current_name else {})}


def gallery_discovery(session, data, search):
    project_id = uid(session.project)
    need(not data.get("projectId") or data["projectId"] == project_id,
         "The active Resolve project changed. Refresh the album list.")
    start = data.get("offset", 0)
    need(type(start) is int and start >= 0, "Invalid gallery page. Refresh the album list.")
    result = {"projectId": project_id, "rows": [], "nextOffset": None}
    family, album_name = data.get("family", ""), data.get("album", "")
    if data["what"] == "stillTarget":
        need(family in ("Gallery", "PowerGrade") and album_name, "Choose a named album.")
        _, _, label, _, _ = session.still({"family": family, "album": album_name, "still": data.get("still")})
        result["rows"].append({"family": family, "album": album_name, "still": label})
        return result

    def albums():
        indices = {"Gallery": 0, "PowerGrade": 0}
        for i, (kind, name, _) in enumerate(session.albums()):
            indices[kind] += 1
            if i >= start:
                yield i, {"family": kind, "album": name, "albumIndex": indices[kind], "label": f"{kind} / {name}"}

    def stills():
        index = data.get("albumIndex")
        need(family in ("Gallery", "PowerGrade") and type(index) is int and index >= 1, "Choose an album.")
        selected = next(itertools.islice(session.albums(family), index - 1, index), None)
        need(selected and selected[1] == album_name, "This album moved or was renamed. Refresh the album list.")
        album = selected[2]
        handles = sequence(album.GetStills(), "stills in this album")
        result["total"] = len(handles)
        for i in range(start, len(handles)):
            label = album.GetLabel(handles[i]) or ""
            yield i, {"position": i + 1, "still": label, "label": label or "Unlabelled still"}

    entries = albums() if data["what"] == "albums" else stills()
    for i, row in entries:
        if search not in row["label"].casefold():
            continue
        if len(result["rows"]) == 50:
            result["nextOffset"] = i
            break
        result["rows"].append(row)
    return result


def current_settings(session, step):
    """What Resolve has now for every setting a Change settings step can hold."""
    scope = step.get("scope")
    need(scope in ("project", "timeline"), "Choose a project or timeline.")
    target = session.project if scope == "project" else session.settings_timeline(step)
    need(target is not None, "Open a timeline to read its settings.")
    values = properties(target)
    if scope == "timeline" and custom_flag(target, values) == "0":
        values = {**properties(session.project), **{k: v for k, v in values.items() if k.startswith("timelineResolution")}}
    result = {"extras": {}}
    try:
        result["width"], result["height"] = int(values["timelineResolutionWidth"]), int(values["timelineResolutionHeight"])
    except (KeyError, TypeError, ValueError):
        pass
    for slot in ("timeline", "output"):
        try:
            result[slot] = capture_profile(values, slot)
        except Problem:
            pass
    for key, spec in CATALOG["settings"].items():
        value = values.get(key)
        if scope in spec["scopes"] and value is not None and str(value):
            result["extras"][key] = str(value)
    return result


def discover(data, connector=connect):
    what = data.get("what")
    search = str(data.get("search", "")).strip().casefold()
    step = data.get("step", {})
    inline = what == "nodes" and data.get("inline") is True
    if what == "luts":
        found = list(itertools.islice(available_luts(search), 61))
        return {"rows": found[:60], "more": len(found) > 60}
    s = Session(connector())
    if what in ("albums", "albumStills", "stillTarget"):
        return gallery_discovery(s, data, search)
    if what == "context":
        group = s.clip.GetColorGroup() if s.clip is not None else None
        return {"version": s.version, "project": s.project.GetName(),
                "timeline": s.timeline.GetName() if s.timeline is not None else "", "clip": s.clip.GetName() if s.clip is not None else "",
                "clipLayers": s.clip_layer_count() if s.clip is not None else 0,
                "group": group.GetName() if group is not None else ""}
    if what == "settingsNow":
        return current_settings(s, step)
    def choices():
        if what == "timelines":
            for timeline in s.timelines():
                yield {"label": timeline.GetName(), "timelineName": timeline.GetName()}
        elif what == "groups":
            yield from group_choices(s, step, data.get("inline") is True)
        elif what == "stills":
            for family, album, label, _, _ in s.stills(step):
                yield {"label": f"{family} / {album} / {label}", "family": family, "album": album, "still": label}
        elif what == "nodes":
            yield from node_choices(s, step, data.get("allGroups") is True, inline, search)
        elif what == "profile":
            scope = step.get("scope")
            need(scope in ("project", "timeline"), "Choose a project or timeline.")
            target = s.project if scope == "project" else s.settings_timeline(step)
            need(target is not None, "Open a timeline to read its settings.")
            values = properties(target)
            if scope == "timeline" and custom_flag(target, values) == "0":
                values = properties(s.project)
            row = capture_profile(values, data.get("slot"))
            yield {**row, "label": " / ".join([row["gamut"], row["gamma"]]) if row["value"] == "custom" else row["value"]}
        elif what == "setting":
            scope, name = step["scope"], step["key"]
            need(name in CATALOG["settings"] and scope in CATALOG["settings"][name]["scopes"], "Unsupported color setting.")
            target = s.project if scope == "project" else s.settings_timeline(step)
            need(target is not None, "Open a timeline to read its settings.")
            value = properties(target).get(name)
            need(value is not None and str(value), "This setting is unavailable in the active color mode.")
            yield {"label": str(value), "value": str(value)}
        else:
            raise Problem("Unknown discovery request.")
    matches = choices() if inline else (row for row in choices() if search in row["label"].casefold())
    found = list(itertools.islice(matches, 61))
    return {"rows": found[:60], "more": len(found) > 60}


def main():
    command = sys.argv[1]
    data = json.load(sys.stdin) or {}
    if command == "discover":
        return discover(data)
    if command == "clipLayers":
        from visual import clip_layers
        session = Session(connect())
        need(session.resolve.GetCurrentPage() == "color", "Open Resolve’s Color page to see the active clip layer.")
        session.current_clip()
        return clip_layers()
    store = Store(Path.home() / "Library/Application Support/Hubble Resolve", os.environ.get("HUBBLE_HELPER_SCOPE", "local"))
    if command == "nodeStates":
        return node_states(store, connect, data)
    if command == "selectClipLayer":
        from visual import clip_layers
        layer = data.get("layer")
        need(layer in ("IDT", "ADJ"), "Choose IDT or ADJ.")
        with store.lock():
            need(store.journal()["status"] not in ("waiting", "running"),
                 "Finish or cancel the current Resolve macro before switching layers.")
            session = Session(connect())
            session.current_clip()
            if session.resolve.GetCurrentPage() != "color":
                need(session.resolve.OpenPage("color"), "Open Resolve’s Color page to switch clip layers.")
            return clip_layers(layer)
    if command == "status":
        return public(store.journal())
    return run_macro(store, connect, command, data)


if __name__ == "__main__":
    try:
        answer = {"value": main()}
    except Exception as error:
        answer = {"error": str(error)}
    print("RESOLVE_REPLY " + json.dumps(answer, ensure_ascii=False))
