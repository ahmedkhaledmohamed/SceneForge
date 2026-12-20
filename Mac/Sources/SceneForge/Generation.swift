import Foundation

struct MediaModel: Decodable {
  let kind, backend: String
  let defaultSeconds: Int?
  let estimates: [String: Double]
  let pricedAt: Double?
  let supportsI2v, priceUnavailable, variable: Bool?

  var durations: [Int] { estimates.keys.compactMap(Int.init).sorted() }
  func price(_ seconds: Int) -> Double? {
    guard priceUnavailable != true, let value = estimates[String(seconds)], value >= 0 else {
      return nil
    }
    if backend == "fake" { return value == 0 ? 0 : nil }
    guard let pricedAt, value > 0 else { return nil }
    let age = Date().timeIntervalSince1970 - pricedAt
    return age >= 0 && age < (backend == "runpod" ? 86400 : 900) ? value : nil
  }
}

struct Providers: Decodable {
  let hasOpenrouter, hasTogether, hasRunpod: Bool
  func connected(_ backend: String) -> Bool {
    switch backend {
    case "openrouter": hasOpenrouter
    case "together": hasTogether
    case "runpod": hasRunpod
    default: false
    }
  }
}

struct Review: Identifiable {
  struct Quote: Decodable {
    let confirmation: String
    let costUsd, spentUsd, budgetUsd: Double
    let textUsd: Double?
    let models: [String]?
    let rows: [Row]
    struct Row: Decodable {
      let prompt: String
      let references, omittedReferences, models: [String]?
      let source: String?
    }
  }
  let route: String
  let body: [String: Any]
  let quote: Quote
  let model: String
  var id: String { quote.confirmation }
}

extension Studio {
  var choices: [String] {
    models.filter { _, m in
      video
        ? m.kind == "video" && (m.supportsI2v != false || m.backend == "fake") : m.kind == "image"
    }.keys.sorted()
  }
  var modelKey: String { video ? videoModel : imageModel }
  var model: MediaModel? { models[modelKey] }
  var seconds: Int { video ? length ?? model?.defaultSeconds ?? model?.durations.first ?? 5 : 5 }
  var price: Double? { model?.price(seconds) }
  var connected: Bool {
    model?.backend == "fake" || providers?.connected(model?.backend ?? "") == true
  }

  var blocker: String? {
    if needsCheck { return "Refresh job status before continuing." }
    if project?.job?.status == "running" { return project?.job?.current ?? "Generating…" }
    if scene == nil || scene?.activeShot != shot {
      return "Choose this angle in the web studio first."
    }
    if video && (current?.video != false || source == nil) { return "Select a starting image." }
    guard choices.contains(modelKey), let price else {
      return "No current price. Refresh or choose another model."
    }
    if project?.covers(price) != true { return "Exceeds the remaining budget." }
    return nil
  }

  func updateCatalog(_ engine: Connection) async throws {
    let data = try await engine.request(resource: .models)
    let result = try studioDecoder().decode([String: MediaModel].self, from: data)
    let settings = try? await engine.request(resource: .settings)
    guard !Task.isCancelled, connection?.folder == engine.folder, review == nil else { return }
    models = result
    providers = settings.flatMap { try? studioDecoder().decode(Providers.self, from: $0) }
    if models[imageModel]?.kind != "image" { imageModel = "fake-image" }
    if models[videoModel]?.kind != "video"
      || (models[videoModel]?.supportsI2v == false && videoModel != "fake-video")
    {
      videoModel = "fake-video"
    }
  }

  func prepare() async throws {
    guard let connection, let scene, blocker == nil else { return }
    let latest = try studioDecoder().decode(Project.self, from: await connection.request())
    guard latest.job?.status != "running", latest.scenes.map(\.id) == project?.scenes.map(\.id),
      latest.scenes[index].activeShot == shot,
      latest.scenes[index].takes(shot, project: latest).map(\.file) == takes.map(\.file)
    else {
      throw StudioError("Studio changed. Refresh before reviewing this shot.")
    }
    project = latest
    guard let price, latest.covers(price) else {
      throw StudioError("Refresh pricing and check the remaining budget.")
    }
    let route: String
    let body: [String: Any]
    if video {
      guard let current, !current.video else { throw StudioError("Select a starting image.") }
      let matching = project?.clips?.first {
        $0.status == "pending" && $0.meta?.attempt == nil && $0.meta?.previousAttempt == nil
          && $0.model == modelKey && $0.seconds == seconds && $0.prompt == motion
          && $0.sourceImages == [current.file]
      }
      let cid: String
      if let existing = matching?.id {
        cid = existing
      } else {
        let draft = try await connection.request(
          "/clips",
          [
            "model": modelKey, "source_images": [current.file], "prompt": motion,
            "seconds": seconds,
          ])
        struct Clip: Decodable { let id: String }
        cid = try studioDecoder().decode(Clip.self, from: draft).id
        try await refresh(connection)
      }
      route = "/clips/\(cid)/generate"
      body = ["cid": cid, "action": "generate"]
    } else {
      route = "/generate-all-scenes"
      body = [
        "model": modelKey, "scene_id": scene.id, "active_shot": shot as Any, "additional": true,
      ]
    }
    let data = try await connection.request(route + "/estimate", body)
    let quote = try studioDecoder().decode(Review.Quote.self, from: data)
    guard quote.rows.count == 1, !quote.confirmation.isEmpty,
      project?.covers(quote.costUsd) == true,
      quote.budgetUsd == 0 || quote.spentUsd + quote.costUsd <= quote.budgetUsd + 1e-9
    else {
      throw StudioError("Review the project and remaining budget before generating.")
    }
    review = Review(route: route, body: body, quote: quote, model: modelKey)
  }

  func submit(_ approved: Review) async throws {
    guard let connection, review?.id == approved.id, approved.model == modelKey, connected,
      blocker == nil,
      model?.backend != "fake" || approved.quote.costUsd == 0
    else {
      review = nil
      throw StudioError("Refresh pricing and review the estimate again.")
    }
    review = nil
    var body = approved.body
    body["confirmation"] = approved.id
    lastFiles = Set(takes.map(\.file))
    needsCheck = true
    do {
      _ = try await connection.request(approved.route, body)
      try await refresh(connection)
    } catch {
      throw StudioError(error.localizedDescription + " Check job status before submitting again.")
    }
  }
}
