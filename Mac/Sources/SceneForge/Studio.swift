import AVKit
import SwiftUI

@MainActor @Observable
final class Studio {
  var project: Project?
  var root: URL?
  var connection: Connection?
  var index = 0
  var shot: String?
  var take = 0
  var player: AVPlayer?
  var busy = false
  var error: String?
  var motion = "Slow push toward the subject"
  var video = false
  var scene: SceneData? {
    project?.scenes.indices.contains(index) == true ? project?.scenes[index] : nil
  }
  var takes: [Take] {
    guard let project, let scene else { return [] }
    return scene.takes(shot, project: project)
  }
  var current: Take? { takes.indices.contains(take) ? takes[take] : nil }
  var source: URL? { current.flatMap { media($0.file) } }

  func media(_ path: String) -> URL? {
    guard let root, !path.isEmpty else { return nil }
    let url = root.appendingPathComponent(path).standardizedFileURL.resolvingSymlinksInPath()
    guard url.path.hasPrefix(root.path + "/"),
      ["png", "jpg", "jpeg", "webp", "heic", "mp4", "mov", "m4v"].contains(
        url.pathExtension.lowercased()),
      FileManager.default.isReadableFile(atPath: url.path)
    else { return nil }
    return url
  }

  func select(_ i: Int) {
    player?.pause()
    take = i
    player = current?.video == true ? source.map { AVPlayer(url: $0) } : nil
  }

  func navigate(_ i: Int, shot id: String? = nil) {
    guard let project, project.scenes.indices.contains(i) else { return }
    index = i
    let item = project.scenes[i]
    shot = id
    let choice = id.flatMap { item.shotSelections?[$0] } ?? item.selectedImage
    let file = choice.flatMap { item.images.indices.contains($0) ? item.images[$0].file : nil }
    select(takes.firstIndex { $0.file == file } ?? 0)
  }

  func play() {
    guard let player else { return }
    if player.timeControlStatus == .playing {
      player.pause()
    } else {
      if let item = player.currentItem, player.currentTime() >= item.duration {
        player.seek(to: .zero)
      }
      player.play()
    }
  }

  func run(_ action: @escaping @MainActor () async throws -> Void) {
    guard !busy else { return }
    busy = true
    Task {
      defer { busy = false }
      do { try await action() } catch { self.error = error.localizedDescription }
    }
  }

  func launch() {
    let args = ProcessInfo.processInfo.arguments
    let defaults = UserDefaults.standard
    if let i = args.firstIndex(of: "--session"), args.indices.contains(i + 1) {
      defaults.set(args[i + 1], forKey: "sessionPath")
    }
    if let file = defaults.string(forKey: "sessionPath") {
      run {
        let data = try Data(contentsOf: URL(fileURLWithPath: file))
        let engine = try studioDecoder().decode(Connection.self, from: data)
        try self.open(URL(fileURLWithPath: engine.folder))
        try await self.refresh(engine)
        self.connection = engine
        UserDefaults.standard.set(file, forKey: "sessionPath")
      }
    } else if let folder = defaults.url(forKey: "folder") {
      do { try open(folder) } catch { self.error = error.localizedDescription }
    }
  }

  func open(_ folder: URL) throws {
    let data = try Data(contentsOf: folder.appendingPathComponent("project.json"))
    project = try studioDecoder().decode(Project.self, from: data)
    connection = nil
    root = folder.standardizedFileURL.resolvingSymlinksInPath()
    UserDefaults.standard.removeObject(forKey: "sessionPath")
    UserDefaults.standard.set(folder, forKey: "folder")
    select(0)
    navigate(0, shot: project?.scenes.first?.activeShot)
  }

  func choose() {
    let panel = NSOpenPanel()
    panel.canChooseDirectories = true
    panel.canChooseFiles = false
    panel.message = "Choose a project folder containing project.json to browse offline."
    if panel.runModal() == .OK, let folder = panel.url {
      do { try open(folder) } catch { self.error = error.localizedDescription }
    }
  }

  func refresh(_ engine: Connection) async throws {
    let id = scene?.id
    let path = current?.file
    let data = try await engine.request()
    let updated = try studioDecoder().decode(Project.self, from: data)
    project = updated
    let i = updated.scenes.firstIndex { $0.id == id } ?? 0
    guard updated.scenes.indices.contains(i) else {
      select(0)
      return
    }
    let item = updated.scenes[i]
    navigate(
      i,
      shot: item.id == id && (shot == nil || item.shots?.contains { $0.id == shot } == true)
        ? shot : item.activeShot)
    if let n = takes.firstIndex(where: { $0.file == path }) { select(n) }
  }

  func saveDirection(_ value: String, scene: SceneData, engine: Connection) async throws {
    let data = try await engine.request()
    let raw = try JSONSerialization.jsonObject(with: data) as? [String: Any]
    guard let scenes = raw?["scenes"] as? [[String: Any]],
      let saved = scenes.first(where: { $0["id"] as? String == scene.id }),
      saved["description"] as? String == scene.description,
      scene.id.wholeMatch(of: /[A-Za-z0-9_-]+/) != nil
    else {
      throw StudioError("Scene changed. Refresh the project before editing.")
    }
    let previous = saved.filter {
      ["description", "pose", "style_override", "direction", "active_shot"].contains($0.key)
    }
    _ = try await engine.request(
      "/scenes/\(scene.id)",
      ["description": value, "previous_scene": previous, "previous_shots": saved["shots"] ?? []],
      method: "PATCH")
    try await refresh(engine)
  }

  func demo() async throws {
    guard let connection, let scene else { return }
    let route: String
    var body: [String: Any]
    let previous = Set(takes.map(\.file))
    if video {
      guard let current, !current.video else { return }
      let draft = try await connection.request(
        "/clips",
        ["model": "fake-video", "source_images": [current.file], "prompt": motion, "seconds": 5])
      let clip = try studioDecoder().decode(Clip.self, from: draft)
      route = "/clips/\(clip.id)/generate"
      body = ["cid": clip.id, "action": "generate"]
    } else {
      route = "/generate-all-scenes"
      body = [
        "model": "fake-image", "scene_id": scene.id, "active_shot": shot as Any, "additional": true,
      ]
    }
    let data = try await connection.request(route + "/estimate", body)
    let quote = try studioDecoder().decode(Quote.self, from: data)
    guard quote.costUsd == 0 else { throw StudioError("This preview only runs free jobs.") }
    body["confirmation"] = quote.confirmation
    _ = try await connection.request(route, body)
    repeat {
      try await Task.sleep(for: .seconds(1))
      try await refresh(connection)
    } while project?.job?.status == "running"
    guard let n = takes.lastIndex(where: { !previous.contains($0.file) }) else {
      throw StudioError("No new take was saved. Check job history in Studio.")
    }
    select(n)
  }
  private struct Clip: Decodable { let id: String }
  private struct Quote: Decodable {
    let confirmation: String
    let costUsd: Double
  }
}
