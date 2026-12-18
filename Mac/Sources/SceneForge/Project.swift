import Foundation

struct Project: Decodable {
  let name: String
  let concept: String?
  let scenes: [SceneData]
  let clips: [Take]?
  let spentUsd, budgetUsd, profileSpentUsd, profileBudgetUsd: Double?
  let job: Job?
  let unresolvedUsd: Double?
  let settings: Settings?
  struct Settings: Decodable {
    let imageModel, videoModel: String?
    let autoEnhance: Bool?
  }

  func covers(_ amount: Double) -> Bool {
    guard amount.isFinite, amount >= 0 else { return false }
    if amount == 0 { return true }
    guard let spentUsd, let budgetUsd else { return false }
    if budgetUsd > 0 && spentUsd + amount > budgetUsd + 1e-9 { return false }
    if let limit = profileBudgetUsd, limit > 0 {
      guard let used = profileSpentUsd, used + amount <= limit + 1e-9 else { return false }
    }
    return true
  }
  struct Job: Decodable {
    let status: String
    let current: String?
  }
}

struct SceneData: Decodable, Identifiable {
  let id, description: String
  let shots: [Shot]?
  let activeShot: String?
  let selectedImage: Int?
  let shotSelections: [String: Int]?
  let images, clips: [Take]
  struct Shot: Decodable, Identifiable {
    let id, name: String
  }
  func takes(_ shot: String?, project: Project) -> [Take] {
    let frames = images.filter { $0.meta?.context?.shotId == shot }
    let files = Set(frames.map(\.file))
    let local = clips.filter {
      $0.sourceImage.map(files.contains) ?? ($0.meta?.context?.shotId == shot)
    }
    let linked = (project.clips ?? []).filter {
      $0.sourceImages?.contains(where: files.contains) == true
    }
    return frames + (local + linked).filter { $0.status == "completed" && !$0.file.isEmpty }
  }
}

struct Take: Decodable {
  let file: String
  let prompt, model, status, sourceImage: String?
  let sourceImages: [String]?
  let id: String?
  let seconds: Int?
  let meta: Metadata?
  struct Metadata: Decodable {
    let context: Context?
    let attempt, previousAttempt: Ignored?
    struct Ignored: Decodable { init(from decoder: Decoder) {} }
    struct Context: Decodable { let shotId: String? }
  }
  var video: Bool { status != nil }
}

struct StudioError: LocalizedError {
  let errorDescription: String?
  init(_ message: String) { errorDescription = message }
}

private final class LocalOnly: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
    completionHandler: @escaping @Sendable (URLRequest?) -> Void
  ) {
    completionHandler(nil)
  }
}

// An optional private launch file connects a local Studio project to its running engine.
struct Connection: Decodable {
  let token, folder: String
  let port: UInt16
  static let client = URLSession(
    configuration: .ephemeral, delegate: LocalOnly(), delegateQueue: nil)

  enum Resource { case project, models, settings }

  @MainActor
  func request(
    _ route: String = "", _ body: [String: Any]? = nil, method: String = "POST",
    resource: Resource = .project
  )
    async throws -> Data
  {
    let root = URL(fileURLWithPath: folder)
    let profile = root.deletingLastPathComponent().deletingLastPathComponent().lastPathComponent
    let slug = root.lastPathComponent
    let path =
      switch resource {
      case .models: "models?refresh=true"
      case .settings: "profiles/\(profile)/settings"
      case .project: "profiles/\(profile)/projects/\(slug)\(route)"
      }
    guard [profile, slug].allSatisfy({ $0.wholeMatch(of: /[a-zA-Z0-9_-]+/) != nil }),
      let url = URL(
        string: "http://127.0.0.1:\(port)/api/\(path)")
    else { throw URLError(.badURL) }
    var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30)
    req.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
    if let body {
      req.httpMethod = method
      req.setValue("application/json", forHTTPHeaderField: "Content-Type")
      req.httpBody = try JSONSerialization.data(withJSONObject: body)
    }
    let (data, response) = try await Self.client.data(for: req)
    guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode) else {
      let info = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
      throw StudioError(
        (info?["detail"] as? [String: Any])?["message"] as? String ?? info?["detail"] as? String
          ?? "Studio request failed. Refresh the project before continuing.")
    }
    return data
  }
}

func studioDecoder() -> JSONDecoder {
  let decoder = JSONDecoder()
  decoder.keyDecodingStrategy = .convertFromSnakeCase
  return decoder
}
