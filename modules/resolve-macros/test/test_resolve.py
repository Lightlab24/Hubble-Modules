import copy
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "helpers"))
from bridge import discover
from grade import Session
from run import Store, run_macro
from settings import Problem
from visual import append_node, copy_node


class Graph:
    def __init__(self, names=None):
        self.labels = list(names or ["Balance","Show LUT"])
        self.states = {i:True for i in range(1, len(self.labels)+1)}
        self.luts = {}
        self.applied = []
        self.replacement = None
        self.invalid = False
    def GetNumNodes(self):
        if self.invalid: raise AssertionError("stale graph")
        return len(self.labels)
    def GetNodeLabel(self,i): return self.labels[i-1]
    def SetNodeLabel(self,i,name): self.labels[i-1]=name; return True
    def GetNodeEnabled(self,i): return self.states[i]
    def SetNodeEnabled(self,i,value): self.states[i]=value; return True
    def SetLUT(self,i,path): self.luts[i]=path; return True
    def GetLUT(self,i): return self.luts.get(i,"")
    def ApplyGradeFromDRX(self,path,mode):
        assert Path(path).read_text()=="fixture grade"
        self.applied.append((path,mode))
        self.invalid=True
        self.replacement()
        return True


class Group:
    def __init__(self,n): self.name=n; self.pre=Graph(); self.post=Graph()
    def GetName(self): return self.name
    def GetPreClipNodeGraph(self): return self.pre
    def GetPostClipNodeGraph(self): return self.post


class Clip:
    def __init__(self,ident,name,group): self.ident=ident; self.name=name; self.group=group; self.layers={1:Graph(),2:Graph()}
    def GetName(self): return self.name
    def GetUniqueId(self): return self.ident
    def GetColorGroup(self): return self.group
    def GetNodeGraph(self,layer): return self.layers.get(layer)
    def GetCurrentVersion(self): return {"versionName":"V1","versionType":0}
    def AssignToColorGroup(self,group): self.group=group; return True


class Configurable:
    def __init__(self):
        self.settings={"timelineResolutionWidth":"1920","timelineResolutionHeight":"1080","colorSpaceTimeline":"Rec.709","colorSpaceOutput":"Rec.709","colorSpaceInput":"Rec.709","nodeStackLayers":"2"}
        self.reject=None
    def SetSettings(self,changes):
        for k,v in changes.items():
            if k==self.reject: return False
            self.settings[k]=v
        return True
    def GetSettings(self): return dict(self.settings)
    def GetSetting(self,k): return self.settings.get(k)


def set_color_mode(target, split):
    space, gamma = ("Rec.709", "Gamma 2.4") if split else ("Rec.709 Gamma 2.4", "")
    target.settings.update(separateColorSpaceAndGamma="1" if split else "0",
                           colorSpaceTimeline=space, colorSpaceTimelineGamma=gamma,
                           colorSpaceOutput=space, colorSpaceOutputGamma=gamma)


class Timeline(Configurable):
    def __init__(self,current):
        super().__init__();self.settings["useCustomSettings"]="0";self.current=current;self.items=[current];self.selected=[];self.graph=Graph()
    def GetUniqueId(self): return "tl-id"
    def GetName(self): return "Show"
    def GetCurrentVideoItem(self): return self.current
    def GetNodeGraph(self): return self.graph
    def GetSelectedClips(self): return self.selected
    def GetTrackCount(self,t): return 1
    def GetItemListInTrack(self,t,index): return self.items


class Album:
    def __init__(self,labels): self.labels=labels; self.exports=0
    def GetStills(self): return list(range(len(self.labels)))
    def GetLabel(self,still): return self.labels[still]
    def ExportStills(self,stills,directory,prefix,fmt):
        self.exports+=1
        Path(directory,"grade_1.1.1.drx").write_text("fixture grade")
        return True


class Gallery:
    def __init__(self):
        self.a=Album(["Night"]);self.b=Album(["Hero"])
    def GetGalleryStillAlbums(self): return [self.a]
    def GetGalleryPowerGradeAlbums(self): return [self.b]
    def GetAlbumName(self,a): return "Looks" if a is self.a else "Masters"
    def SetCurrentStillAlbum(self,a): return True


class Project(Configurable):
    def __init__(self):
        super().__init__();self.groups=[Group("A Cam"),Group("B Cam")];self.gallery=Gallery()
        self.clip=Clip("a","Take",self.groups[0]);self.timeline=Timeline(self.clip)
        self.timeline.items.append(Clip("b","Take",None))
    def GetUniqueId(self): return "pj-id"
    def GetName(self): return "Fixture"
    def GetCurrentTimeline(self): return self.timeline
    def GetTimelineCount(self): return len(self.available)
    def GetTimelineByIndex(self,i): return self.available[i-1]
    def GetColorGroupsList(self): return self.groups
    def AddColorGroup(self,name): g=Group(name);self.groups.append(g);return g
    def GetGallery(self): return self.gallery
    def RefreshLUTList(self): return True


class Resolve:
    def __init__(self):
        self.project=Project();self.version=[21,2,0,11,""]
    def GetProjectManager(self): return self
    def GetCurrentProject(self): return self.project
    def GetVersion(self): return self.version
    def GetVersionString(self): return ".".join(map(str,self.version[:3]))


def step(kind,level="post",**extra):
    return dict(kind=kind,level=level,**{"group":"","layer":1,"node":"Show LUT", "index":0,**extra})


class MacroTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory();self.addCleanup(tmp.cleanup)
        self.store=Store(tmp.name,"w1");self.resolve=Resolve();self.p=self.resolve.project;self.t=self.p.timeline
    def macro(self,*steps, ident="m"):
        return run_macro(self.store,lambda:self.resolve,"run",{"id":ident,"name":"Show", "steps":list(steps)})
    def resume(self,id):
        return run_macro(self.store,lambda:self.resolve,"resume",{"runId":id})
    def test_four_scopes_and_real_toggle(self):
        for level,graph in [("pre",self.p.groups[0].pre),("clip",self.p.clip.layers[2]),("post",self.p.groups[1].post),("timeline",self.t.graph)]:
            target=step("switch",level,layer=2,group="B Cam" if level=="post" else "",mode="off")
            self.assertEqual(self.macro(target)["status"],"done");self.assertFalse(graph.states[2])
            target["mode"]="toggle";self.macro(target);self.assertTrue(graph.states[2])
            graph.states[2]=False;self.macro(target);self.assertTrue(graph.states[2])
    def test_old_toggle_is_persistent_and_isolated_by_graph(self):
        self.resolve.version=[21,1,1,1,""]; self.t.graph.GetNodeEnabled=None
        a=step("switch","timeline",mode="toggle"); self.macro(a);self.assertFalse(self.t.graph.states[2])
        self.store=Store(self.store.root,"w1"); self.macro(a);self.assertTrue(self.t.graph.states[2])
        self.macro(step("switch",mode="off"),a)
        self.assertFalse(self.p.groups[0].post.states[2]);self.assertFalse(self.t.graph.states[2])
    def test_ambiguous_nodes_and_reordered_unique_names(self):
        self.t.graph.labels=["Show LUT","Show LUT"]; s=step("switch","timeline",mode="off")
        self.assertEqual(self.macro(s)["status"],"error");self.assertTrue(all(self.t.graph.states.values()))
        self.macro({**s,"index":2});self.assertFalse(self.t.graph.states[2])
        self.t.graph.labels=["Show LUT","Balance"];self.macro({**s,"index":2});self.assertFalse(self.t.graph.states[1])
    def test_scoped_search_partial_and_duplicate_stills(self):
        r=discover({"what":"nodes","search":"show lu","step":{}},lambda:self.resolve)
        self.assertEqual(set(x["level"] for x in r["rows"]),{"pre","clip","post","timeline"})
        self.p.gallery.b.labels=["Night"];s=step("replace",still="Night")
        self.assertIn("Multiple",self.macro(s)["message"]);self.assertEqual(self.p.gallery.a.exports,0)
    def test_global_search_includes_groups_away_from_playhead(self):
        self.t.current=None
        found=discover({"what":"nodes","allGroups":True,"search":"Show LUT","step":{}},lambda:self.resolve)["rows"]
        self.assertEqual({r.get("group") for r in found}, {"A Cam","B Cam",None})
        self.assertEqual(sum(r["level"]=="pre" for r in found),2)
    def test_group_picker_reads_live_groups_and_distinguishes_follow_from_fixed(self):
        def groups(s, search=""):
            return discover({"what":"groups", "inline":True, "search":search, "step":s}, lambda:self.resolve)["rows"]
        rows = groups(step("switch"), "a cAm")
        self.assertEqual([row["group"] for row in rows], ["", "A Cam"])
        self.assertEqual(rows[0]["detail"], "A Cam")
        self.assertEqual(rows[1]["detail"], "Current clip’s group")
        self.assertEqual([r["group"] for r in groups({"kind":"group"})], ["A Cam", "B Cam"])
        self.p.AddColorGroup("C / handheld")
        self.t.current = None
        self.assertEqual(groups(step("switch"), "HAND"), [{"group":"C / handheld", "label":"C / handheld"}])
        self.p.timeline = None
        self.assertEqual(len(groups({"kind":"group"})), 3)
    def test_gallery_directory_and_all_stills_without_an_open_timeline(self):
        self.p.timeline = None
        self.p.gallery.a.labels = ["Night", "", None, "Day"]
        self.p.gallery.b.labels = []
        def read(what, **kw): return discover(dict(what=what, **kw), lambda:self.resolve)
        with patch.object(self.p.gallery, "SetCurrentStillAlbum", side_effect=AssertionError("browsing changed the gallery")):
            directory = read("albums")
            self.assertEqual([(a["family"], a["album"], a["albumIndex"]) for a in directory["rows"]],
                             [("Gallery", "Looks", 1), ("PowerGrade", "Masters", 1)])
            album = dict(projectId=directory["projectId"], family="Gallery", album="Looks", albumIndex=1)
            result = read("albumStills", **album)
            self.assertEqual(result["total"], 4)
            self.assertEqual([r["label"] for r in result["rows"]], ["Night", "Unlabelled still", "Unlabelled still", "Day"])
            self.assertEqual([r["position"] for r in result["rows"]], [1, 2, 3, 4])
            self.assertEqual(read("albumStills", **{**album, "family":"PowerGrade", "album":"Masters"})["total"], 0)
            self.assertEqual(read("albums", search="pOwErGrAdE")["rows"][0]["album"], "Masters")
            self.assertEqual(read("albumStills", **album, search="dAy")["rows"][0]["position"], 4)
        self.assertEqual(self.p.gallery.a.exports, 0)
    def test_gallery_paginates_and_preserves_positions_after_filtering(self):
        gallery = self.p.gallery
        gallery.a.labels = [("Hero" if n % 2 else "Alt") + str(n) for n in range(120)]
        q = {"what":"albumStills", "family":"Gallery", "album":"Looks", "albumIndex":1}
        with patch.object(gallery.a, "GetLabel", wraps=gallery.a.GetLabel) as labels:
            first = discover(q, lambda:self.resolve)
            self.assertLessEqual(labels.call_count, 51)
        second = discover({**q,"offset":first["nextOffset"]}, lambda:self.resolve)
        self.assertEqual(second["rows"][0]["position"], 51)
        last = discover({**q,"offset":second["nextOffset"]}, lambda:self.resolve)
        self.assertIsNone(last["nextOffset"]); self.assertEqual(last["rows"][-1]["position"], 120)
        first = discover({**q, "search":"hERo"}, lambda:self.resolve)
        last = discover({**q, "search":"hERo", "offset":first["nextOffset"]}, lambda:self.resolve)
        self.assertEqual([r["position"] for r in first["rows"] + last["rows"]], list(range(2,121,2)))
        with patch.object(gallery, "GetGalleryStillAlbums", return_value=[gallery.a] * 51):
            first = discover({"what":"albums"}, lambda:self.resolve)
            last = discover({"what":"albums","offset":first["nextOffset"]}, lambda:self.resolve)
            self.assertEqual([(r["family"],r["albumIndex"]) for r in last["rows"]], [("Gallery",51),("PowerGrade",1)])
    def test_gallery_rechecks_project_album_and_same_name_still_before_selection(self):
        def read(**kw): return discover(kw, lambda:self.resolve)
        with self.assertRaisesRegex(Problem, "project changed"):
            read(what="albums", projectId="another project")
        with self.assertRaisesRegex(Problem, "moved or was renamed"):
            read(what="albumStills", family="Gallery", album="old name", albumIndex=1)
        self.p.gallery.b.labels = ["Night"]
        q = {"what":"stillTarget", "projectId":"pj-id", "family":"PowerGrade", "album":"Masters", "still":"Night"}
        self.assertEqual(read(**q)["rows"], [{"family":"PowerGrade","album":"Masters","still":"Night"}])
        self.p.gallery.b.labels.append("Night")
        with self.assertRaisesRegex(Problem, "Multiple"): read(**q)
        self.p.gallery.b.labels = []
        with self.assertRaisesRegex(Problem, "No match"): read(**q)
    def test_inline_nodes_prioritize_context_and_match_node_and_color_group_names(self):
        query = {"what": "nodes", "inline": True, "allGroups": True, "step": step("switch", "post")}
        self.p.groups[0].post.labels = ["Show LUT", "Show LUT"]
        rows = discover({**query, "search": "sHOw"}, lambda: self.resolve)["rows"]
        self.assertEqual([(r["level"], r["group"], r["index"]) for r in rows[:2]], [("post", "", 1), ("post", "", 2)])
        self.assertEqual(sum(r["level"] == "post" and "A Cam" in r["label"] for r in rows), 2)
        self.assertTrue(any(r.get("group") == "B Cam" for r in rows))
        self.assertEqual(discover({**query, "search": "group post"}, lambda: self.resolve)["rows"], [])
        other = discover({**query, "search": "B cam show"}, lambda:self.resolve)["rows"]
        self.assertEqual([(r["group"], r["node"]) for r in other], [("B Cam", "Show LUT"), ("B Cam", "Show LUT")])
        here = discover({**query, "search": "a cam"}, lambda:self.resolve)["rows"]
        self.assertTrue(here and all(r["level"] in ("pre", "post") and r["group"] == "" for r in here))
        self.t.current = None
        self.assertTrue(any(r["level"] == "timeline" for r in discover(query, lambda: self.resolve)["rows"]))
        self.assertEqual(self.macro(step("switch", "post", group="B Cam", index=2, mode="off"))["status"], "done")
        self.assertFalse(self.p.groups[1].post.states[2])
    def test_inline_nodes_list_all_without_typing_and_preserve_clip_layer(self):
        self.p.clip.layers[2].labels = ["Second layer"]
        rows = discover({"what": "nodes", "inline": True, "allGroups": True, "step": step("lut", "clip", layer=2)},
                        lambda: self.resolve)["rows"]
        self.assertEqual((rows[0]["node"], rows[0]["layer"]), ("Second layer", 2))
        # Every layer of the clip's node stack is listed, each node with the layer that holds it.
        self.assertEqual(sorted(r["layer"] for r in rows if r["level"] == "clip" and r["node"] == "Second layer"), [2])
        self.assertTrue(any(r["level"] == "clip" and r["layer"] == 1 for r in rows))
    def test_auto_finds_the_one_node_layer_and_refuses_to_guess(self):
        for graph in (self.p.groups[0].pre, self.p.groups[0].post, self.p.clip.layers[1], self.t.graph):
            graph.labels = ["A", "B"]
        self.p.clip.layers[2].labels = ["A", "Trim"]
        auto = {"kind": "switch", "level": "auto", "group": "", "layer": 1, "node": "Trim", "index": 0, "mode": "off"}
        r = self.macro(auto)
        self.assertEqual(r["status"], "done", r); self.assertFalse(self.p.clip.layers[2].states[2])
        self.assertIn("Clip layer 2", r["results"][0])
        # The same button follows the node when it sits on another layer of the next clip.
        self.p.clip.layers[2].labels = ["A", "B"]; self.t.graph.labels = ["Trim", "B"]
        self.assertEqual(self.macro({**auto, "mode": "off"})["status"], "done"); self.assertFalse(self.t.graph.states[1])
        self.p.groups[0].post.labels = ["A", "Trim"]
        r = self.macro(auto)
        self.assertEqual(r["status"], "error"); self.assertIn("more than one node layer", r["message"]); self.assertTrue(self.p.groups[0].post.states[2])
        self.p.groups[0].post.labels = ["A", "B"]; self.t.graph.labels = ["A", "B"]
        r = self.macro(auto)
        self.assertEqual(r["status"], "error"); self.assertIn("No node named", r["message"])
        # An explicit layer still overrides Auto.
        self.p.clip.layers[1].labels = ["Trim", "B"]; self.p.clip.layers[2].labels = ["Trim", "B"]
        self.assertEqual(self.macro({**auto, "level": "clip", "layer": 1})["status"], "done"); self.assertFalse(self.p.clip.layers[1].states[1]); self.assertTrue(self.p.clip.layers[2].states[1])
    def test_auto_applies_a_lut_and_lists_nodes_without_a_level(self):
        self.p.clip.layers[2].labels = ["A", "Look"]
        for graph in (self.p.groups[0].pre, self.p.groups[0].post, self.p.clip.layers[1], self.t.graph):
            graph.labels = ["A", "B"]
        r = self.macro({"kind": "lut", "level": "auto", "group": "", "layer": 1, "node": "Look", "index": 0, "lut": "X.cube"})
        self.assertEqual(r["status"], "done", r); self.assertEqual(self.p.clip.layers[2].luts[2], "X.cube")
        rows = discover({"what": "nodes", "inline": True, "allGroups": True, "search": "look", "step": {"level": "auto", "node": "Look"}}, lambda: self.resolve)["rows"]
        self.assertEqual([(r["level"], r["layer"]) for r in rows], [("clip", 2)])
    def test_none_removes_the_lut_and_node_on_switches_the_node_on(self):
        graph = self.p.groups[0].post
        graph.luts[2] = "Show.cube"; graph.states[2] = False
        r = self.macro(step("lut", lut="", removeLut=True))
        self.assertEqual(r["status"], "done", r); self.assertEqual(graph.luts[2], ""); self.assertFalse(graph.states[2])
        r = self.macro(step("lut", lut="Show.cube", nodeOn=True))
        self.assertEqual(r["status"], "done", r); self.assertEqual(graph.luts[2], "Show.cube"); self.assertTrue(graph.states[2])
        graph.states[2] = False
        r = self.macro(step("lut", lut="", removeLut=True, nodeOn=True))
        self.assertEqual(r["status"], "done", r); self.assertEqual(graph.luts[2], ""); self.assertTrue(graph.states[2])
    def test_none_stops_when_resolve_keeps_the_lut(self):
        graph = self.p.groups[0].post
        graph.luts[2] = "Show.cube"; graph.SetLUT = lambda i, path: True
        r = self.macro(step("lut", lut="", removeLut=True))
        self.assertEqual(r["status"], "error"); self.assertIn("still shows a LUT", r["message"])
    def test_node_on_works_without_enabled_readback(self):
        self.resolve.version = [21, 1, 1, 1, ""]; graph = self.p.groups[0].post
        graph.states[2] = False; graph.GetNodeEnabled = None
        r = self.macro(step("lut", lut="Show.cube", nodeOn=True))
        self.assertEqual(r["status"], "done", r); self.assertTrue(graph.states[2])
    def test_context_reports_clip_layers_and_group(self):
        r = discover({"what": "context"}, lambda: self.resolve)
        self.assertEqual((r["clipLayers"], r["group"]), (2, self.p.groups[0].name))
        self.t.current = None
        self.assertEqual(discover({"what": "context"}, lambda: self.resolve)["clipLayers"], 0)
    def test_change_settings_step_writes_each_part_in_order(self):
        s = {"kind": "settings", "scope": "timeline", "timelineName": "", "inherit": False, "width": 3840, "height": 2160,
             "science": "", "timelineProfile": "", "outputProfile": "Rec.2100 HLG", "extras": [{"key": "timelineWorkingLuminanceMode", "value": "HDR 1000"}]}
        self.t.settings.update(useCustomSettings="1", timelineWorkingLuminanceMode="SDR 100"); set_color_mode(self.t, False)
        r = self.macro(s)
        self.assertEqual(r["status"], "done", r); self.assertEqual(r["total"], 1)
        self.assertEqual((self.t.settings["timelineResolutionWidth"], self.t.settings["colorSpaceOutput"], self.t.settings["timelineWorkingLuminanceMode"]), ("3840", "Rec.2100 HLG", "HDR 1000"))
        self.assertEqual(self.t.settings["colorSpaceTimeline"], "Rec.709 Gamma 2.4")
        # A refused part stops the step and says what the step had already changed.
        self.t.reject = "colorSpaceOutput"
        r = self.macro({**s, "width": 1920, "height": 1080, "outputProfile": "Rec.709 Gamma 2.4", "extras": []})
        self.assertEqual(r["status"], "error"); self.assertIn("Already changed in this step", r["message"]); self.assertEqual(self.t.settings["timelineResolutionWidth"], "1920")
        self.t.reject = None
        self.assertEqual(self.macro({**s, "inherit": True})["status"], "done"); self.assertEqual(self.t.settings["useCustomSettings"], "0")
        r = self.macro({**s, "width": 0, "height": 0, "outputProfile": "", "extras": []})
        self.assertEqual(r["status"], "error"); self.assertIn("at least one setting", r["message"])
    def test_settings_resolve_would_refuse_are_blocked_before_anything_is_written(self):
        base = {"kind": "settings", "scope": "timeline", "timelineName": "", "inherit": False, "width": 3840, "height": 2160,
                "science": "", "timelineProfile": "", "outputProfile": "", "extras": [{"key": "timelineWorkingLuminanceMode", "value": "HDR 1000"}]}
        self.t.settings.update(useCustomSettings="1", colorScienceMode="davinciYRGB", timelineWorkingLuminanceMode="SDR 100"); set_color_mode(self.t, False)
        r = self.macro(base)
        self.assertEqual(r["status"], "error")
        self.assertIn("Working luminance mode can’t be set while color science is DaVinci YRGB. Nothing was changed.", r["message"])
        self.assertEqual((self.t.settings["timelineResolutionWidth"], self.t.settings["timelineWorkingLuminanceMode"]), ("1920", "SDR 100"))
        # The step's own color science counts, because it is written first.
        r = self.macro({**base, "science": "davinciYRGBColorManagedv2"})
        self.assertEqual(r["status"], "done", r); self.assertEqual(self.t.settings["timelineWorkingLuminanceMode"], "HDR 1000")
        # A timeline that uses the project's settings is judged by the project's color science.
        self.t.settings.update(useCustomSettings="0", colorScienceMode="davinciYRGBColorManagedv2"); self.p.settings["colorScienceMode"] = "acescct"
        r = self.macro({**base, "extras": [], "outputProfile": "Rec.2100 HLG"})
        self.assertEqual(r["status"], "error"); self.assertIn("Output color space can’t be set while color science is ACEScct", r["message"])
        self.assertEqual(self.t.settings["useCustomSettings"], "0")
        r = self.macro({**base, "scope": "project", "extras": [{"key": "colorAcesNodeLUTProcessingSpace", "value": "acesccAp1"}], "width": 0, "height": 0})
        self.assertNotIn("can’t be set", r["message"])
    def test_settings_now_reads_every_row(self):
        self.t.settings.update(useCustomSettings="1", colorScienceMode="davinciYRGB"); set_color_mode(self.t, False)
        r = discover({"what": "settingsNow", "step": {"scope": "timeline", "timelineName": ""}}, lambda: self.resolve)
        self.assertEqual((r["width"], r["height"], r["output"]["value"], r["extras"]["colorScienceMode"]), (1920, 1080, "Rec.709 Gamma 2.4", "davinciYRGB"))
    def test_old_version_labels_appended_node_via_color_page(self):
        self.resolve.version=[21,1,1,10,""]
        g=self.p.groups[0].post
        def press(sess,target,args):
            if args[0]=="append": g.labels.append("")
            if args[0]=="label": g.labels[int(args[1])-1]=args[2]
            return True,""
        with patch("visual.gesture",side_effect=press):
            r=self.macro(step("addLut",node="Print",uiMode="auto",lut="Print.cube"))
        self.assertEqual(r["status"],"done");self.assertEqual(g.luts,{3:"Print.cube"})
    def test_manual_label_checkpoint_reuses_the_new_node(self):
        self.resolve.version=[21,1,1,10,""];g=self.p.groups[0].post
        def press(sess,target,args):
            if args[0]=="append":
                g.labels.append("");return True,""
            return False,"Hidden editor. "
        with patch("visual.gesture",side_effect=press):
            r=self.macro(step("addLut",node="Print",uiMode="auto",lut="Print.cube"))
        self.assertIn("Node 3 was appended",r["message"])
        self.assertEqual(self.resume(r["id"])["message"],r["message"])
        g.labels[2]="Print";self.assertEqual(self.resume(r["id"])["status"],"done")
        self.assertEqual(len(g.labels),3)
    def test_new_graph_after_grade_and_next_lut(self):
        g=self.p.groups[1];original=g.pre
        original.replacement=lambda:setattr(g,"pre",Graph(["Slot"]))
        s=step("replace","pre",group="B Cam",still="Hero",family="PowerGrade",album="Masters",keyframes=2)
        result=self.macro(s,step("lut","pre",group="B Cam",node="Slot",lut="Film/Print.cube"))
        self.assertEqual(result["status"],"done");self.assertEqual(g.pre.luts,{1:"Film/Print.cube"});self.assertEqual(original.applied[0][1],2)
        self.assertFalse(Path(original.applied[0][0]).exists())
    def test_resolution_inheritance_and_color_scope(self):
        result=self.macro({"kind":"resolution","scope":"timeline","width":3840,"height":2160},{"kind":"color","scope":"project","key":"colorSpaceInput","value":"DaVinci Wide Gamut"})
        self.assertEqual(result["status"],"done");self.assertEqual(self.t.settings["useCustomSettings"],"1")
        self.assertEqual(self.t.settings["timelineResolutionWidth"],"3840");self.assertEqual(self.p.settings["timelineResolutionWidth"],"1920")
        self.assertEqual(self.p.settings["colorSpaceInput"],"DaVinci Wide Gamut")
        self.macro({"kind":"inherit","scope":"timeline"});self.assertEqual(self.t.settings["useCustomSettings"],"0")
    def test_both_profiles_in_one_write_for_each_mode_and_scope(self):
        for split in (False, True):
            for scope, target in (("timeline", self.t), ("project", self.p)):
                with self.subTest(scope=scope, split=split):
                    set_color_mode(target, split)
                    if scope == "timeline": target.settings["useCustomSettings"] = "1"
                    s = dict(kind="colorSpaces", scope=scope, timelineProfile="DaVinci WG/Intermediate", outputProfile="Rec.2100 HLG")
                    with patch.object(target, "SetSettings", wraps=target.SetSettings) as setter:
                        self.assertEqual(self.macro(s)["status"], "done")
                        setter.assert_called_once()
                    expected = {"colorSpaceTimeline": "DaVinci WG", "colorSpaceTimelineGamma": "DaVinci Intermediate",
                                "colorSpaceOutput": "Rec.2020", "colorSpaceOutputGamma": "Rec.2100 HLG"} if split else {
                                "colorSpaceTimeline": "DaVinci WG/Intermediate", "colorSpaceOutput": "Rec.2100 HLG"}
                    self.assertEqual(setter.call_args.args, (expected,))
                    for slot in ("timeline", "output"):
                        row = discover({"what": "profile", "slot": slot, "step": s}, lambda: self.resolve)["rows"][0]
                        self.assertEqual(row["value"], s[slot + "Profile"])
    def test_profile_failure_restores_both_profiles_and_inheritance(self):
        set_color_mode(self.t, True)
        original = dict(self.t.settings)
        self.t.reject = "colorSpaceOutputGamma"
        s = dict(kind="colorSpaces", scope="timeline", timelineProfile="DaVinci WG/Intermediate", outputProfile="Rec.2100 HLG")
        result = self.macro(s, step("switch", mode="off"))
        self.assertEqual((result["status"], result["completed"]), ("error", 0))
        self.assertEqual(self.t.settings, original)
        self.assertTrue(self.p.groups[0].post.states[2])
    def test_profile_readback_detects_false_success(self):
        set_color_mode(self.p, True)
        original = dict(self.p.settings)
        setter = self.p.SetSettings
        def ignore_gamma(changes):
            return setter({k: v for k, v in changes.items() if k != "colorSpaceOutputGamma"})
        with patch.object(self.p, "SetSettings", side_effect=ignore_gamma):
            r = self.macro(dict(kind="colorSpaces", scope="project", outputProfile="Rec.2100 HLG"))
        self.assertIn("Readback", r["message"])
        self.assertEqual(self.p.settings, original)
    def test_keep_current_custom_capture_and_named_timeline(self):
        set_color_mode(self.p, False)
        other = Timeline(None)
        other.GetName = lambda: "HDR master"
        set_color_mode(other, True)
        self.p.available = [self.t, other]
        s = dict(kind="colorSpaces", scope="timeline", timelineName="HDR master", timelineProfile="", outputProfile="custom",
                 outputGamut="P3-D65", outputGamma="Gamma 2.2")
        read = lambda: discover({"what": "profile", "slot": "output", "step": s}, lambda: self.resolve)["rows"][0]
        self.assertEqual(read()["value"], "Rec.709 Gamma 2.4")
        with patch.object(other, "SetSettings", wraps=other.SetSettings) as setter:
            self.assertEqual(self.macro(s)["status"], "done")
            self.assertEqual(setter.call_args.args, ({"colorSpaceOutput":"P3-D65", "colorSpaceOutputGamma":"Gamma 2.2"},))
        self.assertEqual(read(), {"label":"P3-D65 / Gamma 2.2", "value":"custom", "gamut":"P3-D65", "gamma":"Gamma 2.2"})
        self.assertEqual(self.t.settings["useCustomSettings"], "0")
        original = dict(self.p.settings)
        self.assertEqual(self.macro({**s, "scope":"project"})["status"], "error")
        self.assertEqual(self.p.settings, original)
        self.assertEqual(self.macro({**s, "scope":"project", "outputGamma":"Gamma 2.6"})["status"], "done")
        self.assertEqual(self.p.settings["colorSpaceOutput"], "P3-D65")
    def test_old_single_gamma_macro_only_writes_one_property(self):
        set_color_mode(self.p, True)
        s = dict(kind="color", scope="project", key="colorSpaceTimelineGamma", value="Gamma 2.2")
        with patch.object(self.p, "SetSettings", wraps=self.p.SetSettings) as setter:
            self.assertEqual(self.macro(s)["status"], "done")
            setter.assert_called_once_with({"colorSpaceTimelineGamma":"Gamma 2.2"})
    def test_rejected_settings_restore_partial_writes_and_no_later_step(self):
        self.t.reject="timelineResolutionHeight"
        result=self.macro({"kind":"resolution","scope":"timeline","width":4096,"height":2160},step("switch",mode="off"))
        self.assertEqual(result["status"],"error");self.assertEqual(result["completed"],0)
        self.assertEqual(self.t.settings["timelineResolutionWidth"],"1920");self.assertEqual(self.t.settings["useCustomSettings"],"0")
        self.assertTrue(self.p.groups[0].post.states[2])
    def test_project_only_setting_without_timeline_and_named_group_off_playhead(self):
        self.t.current=None
        self.assertEqual(self.macro(step("switch","post",group="B Cam",mode="off"))["status"],"done")
        self.p.timeline=None
        self.assertEqual(self.macro({"kind":"color","key":"colorSpaceTimeline","scope":"project","value":"DaVinci Wide Gamut"})["status"],"done")
    def test_named_timeline_does_not_switch_playhead_or_edit_active_timeline(self):
        other=Timeline(None);other.GetName=lambda:"HDR master";self.p.available=[self.t,other]
        choice=discover({"what":"timelines","search":"hdr"},lambda:self.resolve)
        self.assertEqual(choice["rows"],[{"label":"HDR master","timelineName":"HDR master"}])
        result=self.macro({"kind":"resolution","scope":"timeline","timelineName":"HDR master","width":3840,"height":2160})
        self.assertEqual(result["status"],"done");self.assertEqual(other.settings["timelineResolutionWidth"],"3840")
        self.assertIs(self.p.timeline,self.t);self.assertEqual(self.t.settings["timelineResolutionWidth"],"1920")
        other.GetName=lambda:"Show"
        result=self.macro({"kind":"resolution","scope":"timeline","timelineName":"Show","width":4096,"height":2160})
        self.assertEqual(result["status"],"error");self.assertIn("Multiple",result["message"])
    def test_selected_video_only_and_create_group(self):
        video=self.t.items[1]; audio=Clip("audio","Sound",None);self.t.selected=[audio,video,video]
        r=self.macro({"kind":"group","clips":"selected","create":True,"group":"VENICE"})
        self.assertEqual(r["status"],"done");self.assertEqual(video.group.name,"VENICE");self.assertIsNone(audio.group)
        self.assertEqual(self.p.clip.group.name,"A Cam")
    def test_no_selection_does_not_create_group(self):
        r=self.macro({"kind":"group","clips":"selected","create":True,"group":"NEW"})
        self.assertEqual(r["status"],"error");self.assertEqual(len(self.p.groups),2)
    def test_batch_name_and_track(self):
        for mode in ["name","track"]:
            r=self.macro({"kind":"group","clips":mode,"clipName":"Take","track":1,"group":"B Cam"})
            self.assertEqual(r["status"],"done");self.assertTrue(all(c.group.name=="B Cam" for c in self.t.items))
    def test_add_node_guided_repeat_and_resume_do_not_replay(self):
        g=self.p.groups[0].post
        add=step("addLut",node="New slot",lut="Show.cube",uiMode="guided")
        r=self.macro(step("switch",mode="toggle"),add)
        self.assertEqual(r["status"],"waiting");self.assertFalse(g.states[2])
        self.assertEqual(self.macro(step("switch",mode="toggle"))["id"],r["id"])
        self.assertEqual(self.resume(r["id"])["status"],"waiting")
        self.store=Store(self.store.root,"w1");g.labels.append("New slot")
        self.assertEqual(self.resume(r["id"])["status"],"done");self.assertEqual(g.luts,{3:"Show.cube"});self.assertFalse(g.states[2])
        self.assertEqual(self.macro(add)["status"],"done");self.assertEqual(len(g.labels),3)
    def test_single_node_still_never_replaces_graph(self):
        g=self.p.groups[0].post
        s=step("stillNode",still="Hero",sourceNode="Print",family="PowerGrade",album="Masters",uiMode="guided")
        r=self.macro(s);self.assertEqual(r["status"],"waiting");self.assertEqual(self.p.gallery.b.exports,0)
        self.t.current=self.t.items[1]
        with self.assertRaisesRegex(Problem,"Restore"): self.resume(r["id"])
        self.assertEqual(self.store.journal()["status"],"waiting");self.t.current=self.p.clip
        r=self.resume(r["id"]);self.assertEqual(r["status"],"done");self.assertIn("operator confirmed",r["results"][0]);self.assertFalse(g.applied)
    def test_failed_macro_records_completed_steps(self):
        r=self.macro(step("switch",mode="off"),step("lut",node="NO",lut="X.cube"),step("switch",mode="on"))
        self.assertEqual((r["status"],r["completed"],r["index"]),("error",1,2));self.assertFalse(self.p.groups[0].post.states[2])
    def test_native_append_requires_one_verified_new_node(self):
        s=step("addLut",node="New",lut="X.cube",uiMode="auto");g=self.p.groups[0].post
        def inject(*_): g.labels.append("");return True,""
        with patch("visual.gesture",side_effect=inject):r=self.macro(s)
        self.assertEqual(r["status"],"done");self.assertEqual(g.labels[-1],"New");self.assertEqual(g.luts[3],"X.cube")
        with patch("visual.gesture",return_value=(False,"Covered. ")):r=self.macro({**s,"node":"Other"})
        self.assertEqual(r["status"],"waiting");self.assertIn("Covered",r["message"])
    def test_native_copy_response_or_pause(self):
        s=step("stillNode",still="Hero",sourceNode="01",uiMode="auto")
        with patch("visual.gesture",return_value=(True,"")) as gesture:r=self.macro(s)
        self.assertEqual(r["status"],"done");self.assertIn("drag sent",r["results"][0]);self.assertEqual(gesture.call_args.args[2],["copy","Hero","01","Show LUT","2"])
        with patch("visual.gesture",return_value=(False,"Source hidden. ")):r=self.macro(s)
        self.assertEqual(r["status"],"waiting");self.assertFalse(self.p.groups[0].post.applied)
    def test_dismiss_checkpoint_and_exclusive_device_lock(self):
        r=self.macro(step("addLut",node="New",lut="X.cube",uiMode="guided"))
        other=Store(self.store.root,"w2")
        with self.store.lock(), self.assertRaisesRegex(Problem,"Another Resolve"):run_macro(other,lambda:self.resolve,"run",{})
        run_macro(self.store,lambda:self.resolve,"cancel",{"runId":r["id"]})
        self.assertEqual(self.store.journal()["status"],"cancelled")
    def test_new_lut_refuses_different_graph_for_ui_and_settings_readback(self):
        s=step("addLut","pre",group="B Cam",node="New",uiMode="auto",lut="X.cube")
        with patch("visual.gesture",side_effect=AssertionError("wrong group")):self.assertEqual(self.macro(s)["status"],"waiting")
        self.assertNotIn("New",self.p.groups[0].pre.labels)
    def test_name_with_quotes_and_delimiters_passes_as_data(self):
        label='Look: "A/B" & ½';self.p.groups[0].post.labels[1]=label
        r=self.macro(step("lut",node=label,lut='Film/A "1".cube'))
        self.assertEqual(r["status"],"done");self.assertEqual(self.p.groups[0].post.luts[2],'Film/A "1".cube')


class LutFolderTests(unittest.TestCase):
    def test_lists_luts_in_subfolders_of_resolves_custom_lut_folders(self):
        import grade
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            own, custom, other = base / "LUT", base / "Shows", base / "Spare"
            (own / "HDR").mkdir(parents=True); (custom / "NBC" / "Deep").mkdir(parents=True); other.mkdir()
            (own / "HDR" / "nbc own.cube").write_text("x")
            (custom / "NBC" / "Deep" / "NBC HLG.cube").write_text("x")
            (custom / "NBC" / "nbc notes.txt").write_text("x")
            (other / "nbc spare.3dl").write_text("x")
            config = base / "config.dat"
            config.write_text(f"Custom.LUT.Path.Count = 3\nCustom.LUT.Path.1 = {custom}\nCustom.LUT.Path.2 = {other}\n"
                              f"Custom.LUT.Path.3 = {own}\nOther.Setting = 1\n")
            with patch.object(grade, "LUT_ROOTS", (own, base / "missing")):
                rows = list(grade.available_luts("nbc", config))
            self.assertEqual([r["label"] for r in rows], ["HDR/nbc own.cube", "Shows/NBC/Deep/NBC HLG.cube", "Spare/nbc spare.3dl"])
            self.assertEqual(rows[1]["lut"], str(custom / "NBC" / "Deep" / "NBC HLG.cube"))

    def test_missing_resolve_preferences_lists_only_resolves_own_folders(self):
        import grade
        self.assertEqual(grade.custom_lut_roots("/nonexistent/config.dat"), [])


if __name__=="__main__": unittest.main()
