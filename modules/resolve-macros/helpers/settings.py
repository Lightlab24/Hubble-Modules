"""Scoped settings writes with readback and restoration of partially applied values."""
import json
from pathlib import Path

CATALOG = json.loads(Path(__file__).with_name("catalog.json").read_text(encoding="utf-8"))


class Problem(ValueError):
    pass


def need(condition, message):
    if not condition:
        raise Problem(message)


def text(value, name, maximum=512):
    need(isinstance(value, str) and value.strip() and len(value) <= maximum and not any(ord(c) < 32 for c in value),
         f"Enter a valid {name}.")
    return value.strip()


def positive(value, name):
    need(type(value) is int and value > 0, f"Enter a positive whole number for {name}.")
    return value


def properties(target):
    values = target.GetSettings()
    need(isinstance(values, dict), "Resolve did not return settings for this scope.")
    return values


def custom_flag(timeline, values):
    # When inheriting, the plural getter can return only the project fields.
    flag = values.get("useCustomSettings")
    if flag is None and callable(getattr(timeline, "GetSetting", None)):
        flag = timeline.GetSetting("useCustomSettings")
    need(str(flag) in ("0", "1"), "Resolve did not report whether this timeline inherits project settings.")
    return str(flag)


PROFILE_KEYS = {"timeline": "colorSpaceTimeline", "output": "colorSpaceOutput"}


def split_profile(values, key):
    flag = values.get("separateColorSpaceAndGamma")
    if str(flag) in ("0", "1"):
        return str(flag) == "1"
    need(flag in (None, "") and values.get(key) and key + "Gamma" in values,
         "Resolve did not report the color space and gamma mode for this scope.")
    return bool(values[key + "Gamma"])


def capture_profile(values, slot):
    need(slot in PROFILE_KEYS, "Choose timeline or output color space and gamma.")
    key = PROFILE_KEYS[slot]
    space = values.get(key)
    need(isinstance(space, str) and space, f"Resolve did not report a {slot} color space.")
    if not split_profile(values, key):
        return {"value": space}
    gamma = values.get(key + "Gamma")
    need(isinstance(gamma, str) and gamma, f"Resolve did not report a {slot} gamma.")
    for name, components in CATALOG["colorProfiles"].items():
        if components == [space, gamma]:
            return {"value": name}
    return {"value": "custom", "gamut": space, "gamma": gamma}


def profile_changes(values, step):
    changes = {}
    profiles = CATALOG["colorProfiles"]
    for slot, key in PROFILE_KEYS.items():
        value = step.get(slot + "Profile", "")
        if value == "":
            continue
        value = text(value, f"{slot} color space and gamma")
        parts = profiles.get(value)
        if value == "custom":
            parts = [text(step.get(slot + "Gamut"), f"{slot} gamut"), text(step.get(slot + "Gamma"), f"{slot} gamma")]
        if split_profile(values, key):
            need(parts, f"Resolve uses separate color space and gamma. Enter the {slot} gamut and gamma under Custom.")
            changes.update({key: parts[0], key + "Gamma": parts[1]})
        else:
            if value == "custom":
                value = next((name for name, pair in profiles.items() if pair == parts), None)
                need(value, f"Resolve uses combined profiles. Choose a listed {slot} profile or read its value from Resolve.")
            changes[key] = value
    need(changes, "Choose a timeline or output color space and gamma.")
    return changes


def write_settings(project, timeline, step):
    scope = step["scope"]
    need(scope in ("project", "timeline"), "Choose project or timeline scope.")
    target = project if scope == "project" else timeline
    need(target is not None, "Open the timeline to change its settings.")
    kind = step["kind"]
    if kind == "resolution":
        changes = {"timelineResolutionWidth": str(positive(step["width"], "width")),
                   "timelineResolutionHeight": str(positive(step["height"], "height"))}
    elif kind == "inherit":
        need(scope == "timeline", "Inheritance applies to the active timeline.")
        changes = {"useCustomSettings": "0"}
    elif kind != "colorSpaces":
        key = step["key"]
        spec = CATALOG["settings"].get(key)
        need(spec and scope in spec["scopes"], "This color setting is unavailable at the chosen scope.")
        changes = {key: text(step["value"], "setting value")}
    before = properties(target)
    original_custom = custom_flag(target, before) if scope == "timeline" else None
    if kind == "inherit":
        before = {"useCustomSettings": original_custom}
    overrides = scope == "timeline" and kind != "inherit" and original_custom == "0"
    attempted = False
    originals = {}
    try:
        if overrides:
            need(target.SetSettings({"useCustomSettings": "1"}) and custom_flag(target, properties(target)) == "1",
                 "Resolve could not enable custom timeline settings.")
            before = properties(target)
        if kind == "colorSpaces":
            changes = profile_changes(before, step)
        originals = {key: before.get(key) for key in changes}
        for key, old in originals.items():
            need(old is not None, f"Resolve does not expose {key} in the current color mode.")
        attempted = True
        if not all(str(originals[key]) == value for key, value in changes.items()):
            need(target.SetSettings(changes), "Resolve rejected the requested settings. Check the active color mode and value.")
        after = properties(target)
        if kind == "inherit":
            after = {"useCustomSettings": custom_flag(target, after)}
        for key, value in changes.items():
            need(str(after.get(key)) == value, f"Readback for {key} was {after.get(key)!r}. Expected {value!r}.")
    except Exception as error:
        problems = []
        if attempted:
            try:
                current = properties(target)
                restore = {key: str(old) for key, old in originals.items()}
                if any(str(current.get(k)) != val for k, val in restore.items()):
                    target.SetSettings(restore)
                    observed = properties(target)
                    if any(str(observed.get(k)) != val for k, val in restore.items()):
                        problems.append(", ".join(restore))
            except Exception:
                problems.append("changed settings")
        if overrides:
            try:
                target.SetSettings({"useCustomSettings": "0"})
                need(custom_flag(target, properties(target)) == "0", "inheritance")
            except Exception:
                problems.append("timeline inheritance")
        if problems:
            raise Problem(f"{error} Inspect Resolve. Restoration could not be verified for {', '.join(problems)}.") from error
        raise
    result = ", ".join(f"{k} = {v}" for k, v in changes.items())
    subject = f"Timeline {target.GetName()}" if scope == "timeline" else "Project"
    return f"{subject} · {result}" + (" (custom timeline settings enabled)" if overrides else "")


def settings_parts(step):
    """The single-purpose writes a Change settings step stands for, in the order Resolve needs them."""
    scope = step.get("scope")
    base = {"scope": scope, "timelineName": step.get("timelineName", "")}
    if step.get("inherit") is True:
        need(scope == "timeline", "Only a timeline can go back to project settings.")
        return [{**base, "kind": "inherit"}]
    parts = []
    width, height = step.get("width", 0), step.get("height", 0)
    if width or height:
        parts.append({**base, "kind": "resolution", "width": width, "height": height})
    extras = step.get("extras", [])
    need(isinstance(extras, list), "Invalid settings list.")
    science = step.get("science", "")
    for key, value in ([("colorScienceMode", science)] if science else []) + [(e.get("key"), e.get("value")) for e in extras]:
        parts.append({**base, "kind": "color", "key": key, "value": value})
    if step.get("timelineProfile") or step.get("outputProfile"):
        parts.append({**base, "kind": "colorSpaces", **{k: v for k, v in step.items() if k.startswith(("timeline", "output")) and k != "timelineName"}})
    need(parts, "Choose at least one setting to change.")
    return parts


SCIENCE_NAMES = {"davinciYRGB": "DaVinci YRGB", "davinciYRGBColorManagedv2": "DaVinci YRGB Color Managed",
                 "davinciYRGBColorManaged": "DaVinci YRGB Color Managed (legacy)", "acescct": "ACEScct", "acescc": "ACEScc"}


def allowed(key, mode):
    """Whether Resolve takes this setting under this color science. Measured on Resolve 21.1.1."""
    modes = CATALOG["settings"].get(key, {}).get("modes")
    return modes is None or mode not in SCIENCE_NAMES or mode in modes


def refuse_unaccepted(project, timeline, step, parts):
    """Stop before anything is written when a setting can't be set under the color science in force."""
    target = project if step.get("scope") == "project" else timeline
    mode = step.get("science", "")
    if not mode and target is not None:
        values = properties(target)
        if target is not project and custom_flag(target, values) == "0":
            values = properties(project)
        mode = str(values.get("colorScienceMode", ""))
    for part in parts:
        keys = [part["key"]] if part["kind"] == "color" else (
            [PROFILE_KEYS[slot] for slot in PROFILE_KEYS if part.get(slot + "Profile")] if part["kind"] == "colorSpaces" else [])
        for key in keys:
            need(allowed(key, mode), f"{CATALOG['settings'][key]['label']} can’t be set while color science is "
                                     f"{SCIENCE_NAMES.get(mode, mode)}. Nothing was changed.")


def write_settings_step(project, timeline, step):
    done = []
    parts = settings_parts(step)
    refuse_unaccepted(project, timeline, step, parts)
    for part in parts:
        try:
            done.append(write_settings(project, timeline, part))
        except Problem as error:
            applied = f" Already changed in this step: {'; '.join(done)}." if done else ""
            raise Problem(f"{error}{applied}") from error
    subject = done[0].split(" · ", 1)[0]
    return subject + " · " + ", ".join(line.split(" · ", 1)[1] for line in done)
