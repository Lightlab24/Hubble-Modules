// Narrow UI adapter for the two Color operations absent from Resolve's Graph API.
// Every menu and drop point is resolved afresh in the frontmost Resolve window.
import AppKit
import ApplicationServices
import Vision

struct Issue: Error { let text: String; init(_ s: String) { text = s } }
func need(_ ok: Bool, _ s: String) throws { if !ok { throw Issue(s) } }
func pause(_ t: Double) { Thread.sleep(forTimeInterval: t) }
func attr(_ e: AXUIElement, _ name: String) -> CFTypeRef? {
    var v: CFTypeRef?
    return AXUIElementCopyAttributeValue(e, name as CFString, &v) == .success ? v : nil
}
func element(_ value: CFTypeRef?) -> AXUIElement? {
    guard let value, CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
    return (value as! AXUIElement)
}
func children(_ e: AXUIElement) -> [AXUIElement] { attr(e, "AXChildren") as? [AXUIElement] ?? [] }
func title(_ e: AXUIElement) -> String { attr(e, "AXTitle") as? String ?? "" }
func fold(_ value: String) -> String {
    value.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        .replacingOccurrences(of: "‑", with: "-").replacingOccurrences(of: "–", with: "-")
}
func menus(_ root: AXUIElement, depth: Int, name: String, budget: inout Int) -> [AXUIElement] {
    guard depth >= 0 && budget > 0 else { return [] }
    budget -= 1
    let role = attr(root, "AXRole") as? String
    if role == "AXMenuItem" && fold(title(root)) == fold(name) { return [root] }
    return children(root).flatMap { menus($0, depth: depth - 1, name: name, budget: &budget) }
}
struct ScreenWindow {
    let id: Int, pid: Int, frame: CGRect, name: String, layer: Int
}
func windows() -> [ScreenWindow] {
    let options: CGWindowListOption = [.optionOnScreenOnly, .excludeDesktopElements]
    let raw = CGWindowListCopyWindowInfo(options, kCGNullWindowID) as? [[String: Any]] ?? []
    return raw.compactMap { w in
        guard let bounds = w[kCGWindowBounds as String] as? NSDictionary,
              let rect = CGRect(dictionaryRepresentation: bounds), let id = w[kCGWindowNumber as String] as? Int,
              let pid = w[kCGWindowOwnerPID as String] as? Int, let layer = w[kCGWindowLayer as String] as? Int,
              (w[kCGWindowAlpha as String] as? Double ?? 1) > 0 else { return nil }
        return ScreenWindow(id:id, pid:pid, frame:rect, name:w[kCGWindowName as String] as? String ?? "", layer:layer)
    }
}
struct Word {
    let text: String, box: CGRect
    var center: CGPoint { CGPoint(x:box.midX, y:box.midY) }
}
func readScreen(_ region: CGRect) throws -> [Word] {
    let r = region.integral
    try need(r.width > 20 && r.height > 20, "The requested Color page area is too small.")
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at:dir, withIntermediateDirectories:true, attributes:[.posixPermissions:0o700])
    defer { try? FileManager.default.removeItem(at:dir) }
    let file = dir.appendingPathComponent("panel.png")
    let p = Process()
    p.executableURL = URL(fileURLWithPath:"/usr/sbin/screencapture")
    p.arguments = ["-x", "-R\(Int(r.minX)),\(Int(r.minY)),\(Int(r.width)),\(Int(r.height))", file.path]
    p.standardError = FileHandle.nullDevice
    try p.run(); p.waitUntilExit()
    try need(p.terminationStatus == 0 && FileManager.default.fileExists(atPath:file.path), "macOS could not read the Resolve window.")
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = false
    request.recognitionLanguages = ["en-US"]
    request.minimumTextHeight = 0.004
    try VNImageRequestHandler(url:file).perform([request])
    return (request.results ?? []).compactMap {
        guard let candidate = $0.topCandidates(1).first, candidate.confidence >= 0.70 else { return nil }
        let b = $0.boundingBox
        return Word(text:candidate.string, box:CGRect(x:r.minX+b.minX*r.width, y:r.minY+(1-b.maxY)*r.height,
                                                      width:b.width*r.width, height:b.height*r.height))
    }
}
func only(_ list: [Word], _ what: String) throws -> Word {
    try need(list.count == 1, "Could not identify one visible \(what).")
    return list[0]
}
func named(_ words: [Word], _ name: String) -> [Word] { words.filter { fold($0.text) == fold(name) } }
func indexOf(_ word: Word) -> Int? {
    let s = word.text.trimmingCharacters(in:.whitespaces)
    guard !s.isEmpty, s.count <= 3, s.allSatisfy({$0.isNumber}) else { return nil }
    return Int(s)
}
func nodePoint(_ words: [Word], label: String, expected: Int?, allowNumber: Bool) throws -> CGPoint {
    let number = allowNumber ? Int(label.trimmingCharacters(in:CharacterSet(charactersIn:"# "))) : nil
    if let number {
        let n = try only(words.filter { indexOf($0) == number }, "source node number \(number)")
        return CGPoint(x:n.center.x, y:n.center.y)
    }
    let labels = named(words,label)
    var matches = [CGPoint]()
    for name in labels {
        let numbers = words.filter { word in
            guard let i = indexOf(word), expected == nil || i == expected else { return false }
            return abs(word.box.midX-name.box.midX) < 88 && word.box.midY >= name.box.minY - 5 && word.box.midY-name.box.midY < 95
        }
        if numbers.count == 1 { matches.append(numbers[0].center) }
    }
    try need(matches.count == 1, "Could not verify node “\(label)” against its visible node number.")
    return matches[0]
}
final class ColorPage {
    let app: NSRunningApplication
    let ax: AXUIElement
    let main: ScreenWindow
    let parentPID = getppid()
    var mutationSent = false
    init() throws {
        try need(AXIsProcessTrusted() && CGPreflightScreenCaptureAccess(), "Color page automation needs macOS Accessibility and Screen Recording access.")
        let candidates = NSWorkspace.shared.runningApplications.filter {
            $0.bundleIdentifier == "com.blackmagic-design.DaVinciResolve" || $0.bundleIdentifier == "com.blackmagic-design.DaVinciResolveStudio"
        }
        try need(candidates.count == 1, "Open one copy of DaVinci Resolve.")
        app = candidates[0]
        ax = AXUIElementCreateApplication(app.processIdentifier)
        app.activate(options:[])
        pause(0.25)
        let pid = Int(app.processIdentifier)
        let choices = windows().filter { $0.pid == pid && $0.layer == 0 && $0.frame.width > 700 && $0.frame.height > 480 }
        guard let window = choices.max(by:{ $0.frame.width*$0.frame.height < $1.frame.width*$1.frame.height }) else { throw Issue("The Resolve Color page window is unavailable.") }
        main = window
    }
    func focus() throws {
        try need(parentPID > 1 && getppid() == parentPID, "The macro was interrupted.")
        try need(NSWorkspace.shared.frontmostApplication?.processIdentifier == app.processIdentifier, "Resolve lost focus.") }
    func visible(_ p: CGPoint, window: ScreenWindow) throws {
        try focus()
        let first = windows().first { $0.layer >= 0 && $0.frame.contains(p) && $0.frame.width > 2 && $0.frame.height > 2 }
        try need(first?.id == window.id, "The required control is covered by another window.")
    }
    func post(_ type: CGEventType, _ p: CGPoint, right: Bool = false) throws {
        guard let e = CGEvent(mouseEventSource:nil,mouseType:type,mouseCursorPosition:p,mouseButton:right ? .right : .left) else { throw Issue("macOS could not send the mouse event.") }
        e.post(tap:.cghidEventTap)
    }
    func click(_ p: CGPoint, _ window: ScreenWindow, right: Bool = false) throws {
        try visible(p,window:window)
        try post(right ? .rightMouseDown : .leftMouseDown,p,right:right)
        try post(right ? .rightMouseUp : .leftMouseUp,p,right:right)
        pause(0.25)
    }
    func clickOwned(_ p: CGPoint) throws {
        try focus()
        guard let owner = windows().first(where:{ $0.layer >= 0 && $0.frame.contains(p) && $0.frame.width > 2 && $0.frame.height > 2 }),
              owner.pid == Int(app.processIdentifier) else { throw Issue("The Resolve menu is covered.") }
        try post(.leftMouseDown,p)
        try post(.leftMouseUp,p)
        pause(0.25)
    }
    func popupItem(_ label: String, at origin: CGPoint, graphMenu: Bool) throws {
        // Qt menus are sometimes drawn into the window instead of the macOS menu tree.
        // Scope the lookup to the popup opened by this gesture and verify its siblings.
        let f = main.frame
        let rect = CGRect(x:max(f.minX,origin.x-235),y:max(f.minY,origin.y-310),
                          width:500,height:700).intersection(f)
        let words = try readScreen(rect)
        let siblings = graphMenu ? ["Clip","Timeline"] : label == "Node Label"
            ? ["Node Color","Reset Node Grade","Lock Node","Add Node","Save as Shared Node"]
            : ["Apply Grade","Append Node Graph","Delete Selected","Grab Still","Change Label"]
        let candidates = named(words,label).filter { word in
            let nearby = words.filter { abs($0.box.minX-word.box.minX)<44 && abs($0.center.y-word.center.y)<360 }
            if graphMenu {
                let items = siblings.compactMap { sibling in nearby.first { fold($0.text)==fold(sibling) && abs($0.center.y-origin.y)>8 } }
                return items.count==2 && abs(items[0].center.y-items[1].center.y)<150 && abs(word.center.y-origin.y)>8
            }
            return siblings.contains { !named(nearby,$0).isEmpty }
        }
        let found = try only(candidates,"menu item “" + label + "”")
        try clickOwned(found.center)
    }
    var toolbar: CGRect {
        let f = main.frame
        return CGRect(x:f.minX+f.width*0.47,y:f.minY+8,width:f.width*0.53-5,height:min(175,f.height*0.22))
    }
    func verifyLevel(_ expected: String) throws {
        let terms = ["Group Pre-Clip","Clip","Group Post-Clip","Timeline"]
        let words = try readScreen(toolbar)
        let seen = words.filter { word in terms.contains { fold($0) == fold(word.text) } }
        // Other toolbar titles may also say Timeline. Opening the picker and finding its
        // actual mode item prevents a toolbar title from being treated as an active graph.
        let preferred = named(seen,expected)
        let chip = try only(preferred.isEmpty ? seen : preferred, "node graph mode control")
        try click(chip.center,main)
        try popupItem(expected,at:chip.center,graphMenu:true)
        let confirmed = named(try readScreen(toolbar),expected).filter {
            abs($0.center.y-chip.center.y)<9 && abs($0.box.minX-chip.box.minX)<70
        }
        try need(confirmed.count == 1, "Resolve did not confirm the selected node graph mode at its original control.")
    }
    func append() throws {
        try focus()
        guard let bar = element(attr(ax,"AXMenuBar")), let color = children(bar).first(where:{ title($0) == "Color" }) else { throw Issue("Resolve’s Color menu is unavailable.") }
        var remaining = 1300
        let nodes = menus(color,depth:4,name:"Nodes",budget:&remaining)
        try need(nodes.count == 1,"Resolve’s Color › Nodes menu is unavailable.")
        let append = menus(nodes[0],depth:3,name:"Append Node",budget:&remaining)
        try need(append.count == 1 && (attr(append[0],"AXEnabled") as? Bool ?? false), "Resolve’s Append Node command is unavailable.")
        try focus()
        mutationSent = true
        try need(AXUIElementPerformAction(append[0],kAXPressAction as CFString) == .success,"The Append Node command has an uncertain result.")
    }
    var graphArea: CGRect {
        let f=main.frame
        return CGRect(x:f.minX+f.width*0.46,y:toolbar.maxY-15,width:f.width*0.54-3,height:f.height*0.55)
    }
    func labelNewNode(_ index:String, _ name:String) throws {
        let point = try nodePoint(readScreen(graphArea),label:index,expected:nil,allowNumber:true)
        try click(point,main,right:true)
        try popupItem("Node Label",at:point,graphMenu:false)
        guard let editor = element(attr(ax,"AXFocusedUIElement")), attr(editor,"AXRole") as? String == "AXTextField" else {
            throw Issue("Resolve did not expose the new node’s label editor.")
        }
        try focus()
        mutationSent = true
        try need(AXUIElementSetAttributeValue(editor,kAXValueAttribute as CFString,name as CFString) == .success,
                 "Resolve rejected the new label.")
        for down in [true,false] {
            let event = CGEvent(keyboardEventSource:nil,virtualKey:36,keyDown:down)
            event?.postToPid(app.processIdentifier)
        }
    }
    func copy(still: String, source: String, destination: String, index: Int) throws {
        let f = main.frame
        let gallery = CGRect(x:f.minX+4,y:f.minY+45,width:f.width*0.43-4,height:f.height*0.58)
        let graph = graphArea
        let before = Set(windows().filter{$0.pid == Int(app.processIdentifier)}.map(\.id))
        let galleryWords = try readScreen(gallery)
        let stillLabels = galleryWords.filter { word in
            let plain = word.text.replacingOccurrences(of:"^\\d+(?:\\.\\d+){1,4}\\s+",with:"",options:.regularExpression)
            return fold(word.text) == fold(still) || fold(plain) == fold(still)
        }
        let stillLabel = try only(stillLabels,"gallery still labelled “\(still)”")
        let target = try nodePoint(readScreen(graph),label:destination,expected:index,allowNumber:false)
        try visible(target,window:main)
        try click(stillLabel.center,main,right:true)
        try popupItem("Display Node Graph",at:stillLabel.center,graphMenu:false)
        var floating: ScreenWindow?
        for _ in 0..<12 {
            floating = windows().first { $0.pid == Int(app.processIdentifier) && !before.contains($0.id)
                && $0.frame.width > 180 && $0.frame.height > 100 && fold($0.name).contains("node graph") }
            if floating != nil { break }
            pause(0.1)
        }
        guard let panel = floating else { throw Issue("Could not identify the still’s floating Node Graph window.") }
        defer {
            // Close only the inspector opened by this operation. Scope the close to its unique AX window.
            if let appWindows = attr(ax,"AXWindows") as? [AXUIElement] {
                let matching = appWindows.filter { fold(title($0))==fold(panel.name) }
                if matching.count == 1, let close = element(attr(matching[0],"AXCloseButton")) {
                    _ = AXUIElementPerformAction(close,kAXPressAction as CFString)
                }
            }
        }
        let from = try nodePoint(readScreen(panel.frame),label:source,expected:nil,allowNumber:true)
        try visible(from,window:panel)
        try visible(target,window:main)
        // Recheck the destination after the Gallery graph opens and before the drop.
        let final = try nodePoint(readScreen(graph),label:destination,expected:index,allowNumber:false)
        try need(hypot(final.x-target.x,final.y-target.y) < 4,"The destination moved. Restore the Color page layout.")
        try visible(final,window:main)
        mutationSent = true
        try post(.leftMouseDown,from)
        var lastPoint = from
        defer {
            // Release at the last verified point if focus changes during the gesture.
            if NSWorkspace.shared.frontmostApplication?.processIdentifier == app.processIdentifier {
                try? post(.leftMouseUp,lastPoint)
            } else if let release = CGEvent(mouseEventSource:nil,mouseType:.leftMouseUp,mouseCursorPosition:lastPoint,mouseButton:.left) {
                release.postToPid(app.processIdentifier)
            }
        }
        for n in 1...16 {
            try focus()
            let t = Double(n)/16
            lastPoint = CGPoint(x:from.x+(final.x-from.x)*t,y:from.y+(final.y-from.y)*t)
            try post(.leftMouseDragged,lastPoint)
            pause(0.018)
        }
    }
}
// Layer navigation uses Resolve's named menu commands. The checked navigation dot
// alone can change while a modal window still owns the actual graph.
func graphName(_ value: String) -> String {
    value.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
}
struct ClipLayerView {
    let graph: String
    let available: [String]
    var layers: [String] = []
    var result: [String: Any] {
        ["status": "ok", "graph": graph, "available": available, "layers": layers,
         "active": available.first(where: { graph == "Clip - " + $0 }) as Any? ?? NSNull()]
    }
}
struct ClipLayers {
    let app: NSRunningApplication
    let ax: AXUIElement
    init() throws {
        try need(AXIsProcessTrusted(), "Allow Hubble to control Resolve in macOS Privacy & Security → Accessibility.")
        let apps = NSWorkspace.shared.runningApplications.filter {
            ["com.blackmagic-design.DaVinciResolve", "com.blackmagic-design.DaVinciResolveStudio"].contains($0.bundleIdentifier ?? "")
        }
        try need(apps.count == 1, "Open one copy of DaVinci Resolve on the Hubble Mac.")
        app = apps[0]
        ax = AXUIElementCreateApplication(app.processIdentifier)
        AXUIElementSetMessagingTimeout(ax, 0.7)
    }
    func view() throws -> ClipLayerView {
        guard let window = element(attr(ax, "AXFocusedWindow")) else {
            throw Issue("Open the Resolve Color page and show Nodes.")
        }
        try need(title(window) != "Project Manager" && (attr(window, "AXModal") as? Bool) != true
                 && (attr(window, "AXSheets") as? [AXUIElement] ?? []).isEmpty,
                 "Close the open Resolve dialog to use the clip layer buttons.")
        var radioNames = [String](), checked = [String](), menuTitles = [String](), graphHeaders = [String]()
        var remaining = 1500
        func scan(_ e: AXUIElement, depth: Int) {
            guard remaining > 0 && depth >= 0 else { return }
            var previousMenuTitle = ""
            for child in children(e) {
                guard remaining > 0 else { break }
                remaining -= 1
                let role = attr(child, "AXRole") as? String ?? ""
                switch role {
                case "AXRadioButton":
                    let name = graphName(attr(child, "AXDescription") as? String ?? title(child))
                    if name == "Clip" || name.hasPrefix("Clip - ") || ["Group Pre Clip", "Group Post Clip", "Timeline"].contains(name) {
                        radioNames.append(name)
                        if (attr(child, "AXValue") as? NSNumber)?.boolValue == true { checked.append(name) }
                    }
                case "AXMenuButton", "AXPopUpButton":
                    let name = graphName(title(child))
                    if (attr(child, "AXDescription") as? String) == "Graph View", !previousMenuTitle.isEmpty {
                        graphHeaders.append(previousMenuTitle)
                    }
                    if !name.isEmpty { menuTitles.append(name) }
                    previousMenuTitle = name
                case "AXGroup", "AXToolbar", "AXSplitGroup", "AXScrollArea", "AXTabGroup", "AXUnknown":
                    scan(child, depth: depth - 1)
                default: break
                }
            }
        }
        scan(window, depth: 14)
        try need(remaining > 0 && !radioNames.isEmpty, "Open the Resolve Color page and show the Nodes panel.")
        let candidates = (graphHeaders.isEmpty ? menuTitles : graphHeaders).filter { radioNames.contains($0) }
        try need(candidates.count == 1 && checked == candidates, "Resolve has not confirmed the active node graph.")
        return ClipLayerView(graph: candidates[0], available: ["IDT", "ADJ"].filter { layer in
            radioNames.filter { $0 == "Clip - " + layer }.count == 1
        }, layers: radioNames.filter { $0.hasPrefix("Clip - ") }.map { String($0.dropFirst(7)) })
    }
    func select(_ layer: String) throws -> ClipLayerView {
        try need(["IDT", "ADJ"].contains(layer), "Unknown clip layer.")
        let expected = "Clip - " + layer
        let current = try view()
        try need(current.available.contains(layer), "This project needs one clip layer named \(layer).")
        if current.graph == expected { return current }
        app.activate(options: [])
        guard let bar = element(attr(ax, "AXMenuBar")),
              let color = children(bar).first(where: { title($0) == "Color" }) else {
            throw Issue("Resolve’s Color menu is unavailable.")
        }
        var parent = color
        for name in ["Nodes", "Switch to Node Layer", expected] {
            var budget = 220
            let matches = menus(parent, depth: 2, name: name, budget: &budget)
            guard matches.count == 1 else { throw Issue("Could not identify Resolve’s \(name) command.") }
            parent = matches[0]
        }
        try need((attr(parent, "AXEnabled") as? Bool) == true, "Resolve’s \(expected) command is disabled. Close any open dialog.")
        try need(AXUIElementPerformAction(parent, kAXPressAction as CFString) == .success,
                 "Resolve did not accept the \(expected) command.")
        for _ in 0..<10 {
            if let result = try? view(), result.graph == expected { return result }
            pause(0.1)
        }
        throw Issue("Resolve did not confirm \(expected) in the graph selector.")
    }
}
var ui: ColorPage?
do {
    let args = Array(CommandLine.arguments.dropFirst())
    if args.first == "clip-layers" {
        try need(args.count == 1 || args.count == 2, "Invalid clip layer request.")
        let layers = try ClipLayers()
        let result = try args.count == 1 ? layers.view() : layers.select(args[1])
        print(String(decoding: try JSONSerialization.data(withJSONObject: result.result), as: UTF8.self))
        exit(0)
    }
    try need(args.count >= 2,"Incomplete gesture request.")
    let session = try ColorPage()
    ui = session
    try session.verifyLevel(args[1])
    if args[0] == "append" { try session.append() }
    else if args[0] == "label", args.count==4 { try session.labelNewNode(args[2],args[3]) }
    else {
        try need(args[0] == "copy" && args.count == 6 && Int(args[5]) != nil,"Invalid copy request.")
        try session.copy(still:args[2],source:args[3],destination:args[4],index:Int(args[5])!)
    }
    print("{\"status\":\"sent\"}")
} catch {
    let reply = ["status":ui?.mutationSent == true ? "uncertain" : "unavailable","message":(error as? Issue)?.text ?? error.localizedDescription]
    print(String(data:try! JSONSerialization.data(withJSONObject:reply),encoding:.utf8)!)
}
