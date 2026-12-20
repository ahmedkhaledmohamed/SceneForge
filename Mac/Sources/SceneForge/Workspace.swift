import AVKit
import SwiftUI

struct Workspace: View {
  @Bindable var studio: Studio
  @State private var draft = ""
  @State private var editing = false
  private let accent = Color(red: 0.855, green: 0.98, blue: 0.408)
  private let surface = Color(white: 0.115)

  var body: some View {
    VStack(spacing: 0) {
      HStack(spacing: 14) {
        HStack(spacing: 8) {
          if let mark = NSImage(named: "Mark") {
            Image(nsImage: mark).resizable().frame(width: 24, height: 24).accessibilityHidden(true)
          }
          Text("Amesroom Studio").font(.title3.bold()).tracking(-0.5)
        }
        Text("/").foregroundStyle(.tertiary)
        Text(studio.project?.name ?? "Projects").font(.headline)
        Spacer()
        if studio.busy { ProgressView().controlSize(.small) }
        if let engine = studio.connection {
          Button {
            studio.run {
              try await studio.refresh(engine)
              try await studio.updateCatalog(engine)
            }
          } label: {
            Image(systemName: "arrow.clockwise")
          }.keyboardShortcut("r").help("Refresh project")
        }
        Button("Open folder…", systemImage: "folder") { studio.choose() }
      }.padding(.horizontal, 22).frame(height: 56)
      Divider()
      if let project = studio.project {
        HStack(spacing: 0) {
          sidebar(project).frame(width: 208)
          Divider()
          canvas.frame(maxWidth: .infinity, maxHeight: .infinity).background(Color(white: 0.066))
          Divider()
          ScrollView { inspector(project) }.frame(width: 302)
        }
      } else {
        ContentUnavailableView(
          "Open an Amesroom Studio project", systemImage: "film.stack",
          description: Text("Choose a folder containing project.json.")
        )
        .frame(maxWidth: .infinity, maxHeight: .infinity)
      }
    }.frame(minWidth: 1000, minHeight: 620).disabled(studio.busy)
      .sheet(item: $studio.review) { review in confirmation(review) }
      .task(id: studio.connection?.folder) {
        guard let engine = studio.connection else { return }
        var tick = 0
        while !Task.isCancelled {
          do { try await Task.sleep(for: .seconds(2)) } catch { return }
          tick += 1
          guard !studio.busy, studio.review == nil else { continue }
          if studio.project?.job?.status == "running" || studio.needsCheck {
            if studio.pollingError == nil {
              studio.run {
                do { try await studio.refresh(engine) } catch {
                  studio.pollingError = "Connection lost. Refresh to check job status."
                }
              }
            }
          } else if tick >= 30 {
            tick = 0
            do { try await studio.updateCatalog(engine) } catch {
              if !Task.isCancelled { studio.models = [:] }
            }
          }
        }
      }
      .background(surface).preferredColorScheme(.dark).tint(accent)
  }

  func label(_ text: String) -> some View {
    Text(text.uppercased()).font(.caption.bold()).tracking(1.4).foregroundStyle(.secondary)
  }

  func sidebar(_ project: Project) -> some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 18) {
        label("Shots   \(project.scenes.count)")
        ForEach(Array(project.scenes.enumerated()), id: \.element.id) { i, item in
          Button {
            studio.navigate(i, shot: item.activeShot)
          } label: {
            VStack(alignment: .leading, spacing: 9) {
              let n = item.selectedImage ?? 0
              thumbnail(
                item.images.indices.contains(n) ? item.images[n] : item.images.first, width: 168,
                selected: i == studio.index)
              Text(String(format: "Shot %02d", i + 1)).bold()
              Text(item.description).foregroundStyle(.secondary).lineLimit(2)
                .multilineTextAlignment(.leading)
            }
          }.buttonStyle(.plain)
          if i == studio.index, let shots = item.shots, !shots.isEmpty {
            Picker(
              "Angle",
              selection: Binding(get: { studio.shot }, set: { studio.navigate(i, shot: $0) })
            ) {
              Text("Original angle").tag(String?.none)
              ForEach(shots) { Text($0.name).tag(Optional($0.id)) }
            }
          }
        }
      }.frame(width: 168, alignment: .leading).padding(20)
    }
  }

  func thumbnail(_ item: Take?, width: CGFloat, selected: Bool) -> some View {
    ZStack {
      Color.black
      if let item, !item.video, let file = studio.media(item.file),
        let image = NSImage(contentsOf: file)
      {
        Image(nsImage: image).resizable().scaledToFill()
      } else {
        Image(systemName: item == nil ? "photo" : "play.fill")
      }
    }.frame(width: width, height: width * 0.5625).clipShape(.rect(cornerRadius: 7))
      .overlay(
        RoundedRectangle(cornerRadius: 7).stroke(
          selected ? accent : .white.opacity(0.1), lineWidth: 1.5))
  }

  var canvas: some View {
    VStack(alignment: .leading, spacing: 16) {
      HStack {
        Text(String(format: "Shot %02d", studio.index + 1)).font(.title2.bold())
        Spacer()
        if let file = studio.source {
          Button("Show in Finder", systemImage: "folder") {
            NSWorkspace.shared.activateFileViewerSelecting([file])
          }
        }
      }
      ZStack {
        Color.black
        if let player = studio.player {
          VideoPlayer(player: player)
        } else if let file = studio.source, let image = NSImage(contentsOf: file) {
          Image(nsImage: image).resizable().scaledToFit()
        } else {
          ContentUnavailableView("No preview available", systemImage: "photo")
        }
      }.clipShape(.rect(cornerRadius: 10))
      HStack {
        label("Takes   \(studio.takes.count)")
        Spacer()
        Text(studio.current?.model ?? "").foregroundStyle(.secondary)
      }
      ScrollView(.horizontal) {
        HStack(spacing: 12) {
          ForEach(Array(studio.takes.enumerated()), id: \.offset) { i, item in
            Button {
              studio.select(i)
            } label: {
              thumbnail(item, width: 108, selected: i == studio.take)
            }.buttonStyle(.plain).help(item.prompt ?? item.file).accessibilityLabel("Take \(i+1)")
          }
        }.padding(2)
      }.frame(height: 72)
    }.padding(22)
  }

  func inspector(_ project: Project) -> some View {
    VStack(alignment: .leading, spacing: 16) {
      HStack {
        label("Direction")
        Spacer()
        if let scene = studio.scene, let engine = studio.connection {
          Button("Edit") {
            draft = scene.description
            editing = true
          }
          .disabled(project.job?.status == "running")
          .sheet(isPresented: $editing) {
            VStack(alignment: .leading, spacing: 18) {
              Text("Shot direction").font(.title2.bold())
              Text("This updates the shared description for all angles of this shot.")
              TextEditor(text: $draft).frame(width: 440, height: 130).font(.body)
              HStack {
                Spacer()
                Button("Cancel") { editing = false }.keyboardShortcut(.cancelAction)
                Button("Save to project") {
                  editing = false
                  let value = draft
                  studio.run { try await studio.saveDirection(value, scene: scene, engine: engine) }
                }.disabled(
                  draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                    || draft == scene.description
                ).keyboardShortcut(.defaultAction)
              }
            }.padding(24)
          }
        }
      }
      Group {
        VStack(alignment: .leading, spacing: 16) {
          Text(studio.scene?.description ?? "").font(.body).lineSpacing(4).textSelection(.enabled)
          if let concept = project.concept, !concept.isEmpty, concept != studio.scene?.description {
            Divider()
            label("Project context")
            Text(concept).foregroundStyle(.secondary).lineSpacing(3)
          }
          if let prompt = studio.current?.prompt, !prompt.isEmpty {
            DisclosureGroup("Take prompt") {
              Text(prompt).textSelection(.enabled).foregroundStyle(.secondary)
            }
          }
        }.frame(maxWidth: .infinity, alignment: .leading)
      }
      Divider()
      if studio.connection != nil {
        label("Generate")
        Picker("Media", selection: $studio.video) {
          Text("Image").tag(false)
          Text("Video").tag(true)
        }.pickerStyle(.segmented).labelsHidden()
        if studio.video {
          TextField("Motion direction", text: $studio.motion, axis: .vertical).lineLimit(2...4)
        }
        Picker(
          "Model",
          selection: Binding(
            get: { studio.modelKey },
            set: { key in
              if studio.video {
                studio.videoModel = key
                studio.length = nil
              } else {
                studio.imageModel = key
              }
            })
        ) {
          if !studio.choices.contains(studio.modelKey) { Text("Unavailable").tag(studio.modelKey) }
          ForEach(studio.choices, id: \.self) { key in
            Text(key + (studio.models[key]?.priceUnavailable == true ? " · unavailable" : "")).tag(
              key)
          }
        }
        if studio.video, let durations = studio.model?.durations, !durations.isEmpty {
          Picker(
            "Duration", selection: Binding(get: { studio.seconds }, set: { studio.length = $0 })
          ) {
            ForEach(durations, id: \.self) { Text("\($0) seconds").tag($0) }
          }
          Text("Review saves a clip draft.").font(.caption)
        }
        if studio.model?.backend == "fake" {
          Text("Free test pattern. No AI provider is called.").foregroundStyle(.secondary)
        } else if let model = studio.model {
          if let date = model.pricedAt {
            Text(
              "\(model.backend) • priced \(Date(timeIntervalSince1970:date),style:.relative) ago"
            ).foregroundStyle(.secondary)
          }
          if !studio.connected { Text("Connect \(model.backend) in Studio settings to generate.") }
          if model.variable == true { Text("The provider’s final charge may vary.") }
          if !studio.video && project.settings?.autoEnhance == true {
            Text("Review includes prompt enhancement costs.")
          }
        }
        if let problem = studio.pollingError ?? studio.blocker {
          Text(problem).foregroundStyle(.secondary)
        }
        if let status = project.job?.status, ["failed", "interrupted", "stopped"].contains(status) {
          Text("Last job \(status). Check Studio history before retrying.").foregroundStyle(accent)
        }
        if let reserved = project.unresolvedUsd, reserved > 0 {
          Text("\(usd(reserved)) reserved for unconfirmed charges.")
        }
        Button {
          studio.run { try await studio.prepare() }
        } label: {
          Text("Review estimate" + (studio.price.map { "   ·   " + usd($0) } ?? ""))
            .bold().foregroundStyle(.black).frame(maxWidth: .infinity).padding(.vertical, 11)
            .background(accent, in: .rect(cornerRadius: 9))
        }.buttonStyle(.plain).disabled(studio.blocker != nil).opacity(
          studio.blocker == nil ? 1 : 0.45)
        if let spent = project.spentUsd {
          budget("Project", spent, project.budgetUsd)
        }
        if let spent = project.profileSpentUsd {
          budget("Profile", spent, project.profileBudgetUsd)
        }
      } else {
        Label("Offline preview", systemImage: "folder")
      }
    }.padding(20)
  }

  func usd(_ value: Double) -> String {
    value.formatted(.currency(code: "USD").precision(.fractionLength(2...8)))
  }

  func confirmation(_ review: Review) -> some View {
    let quote = review.quote
    let row = quote.rows[0]
    return VStack(alignment: .leading, spacing: 16) {
      Text("Review generation").font(.title2.bold())
      Text((row.models ?? quote.models ?? [review.model]).joined(separator: " → "))
      ScrollView {
        VStack(alignment: .leading, spacing: 10) {
          Text(row.prompt).textSelection(.enabled)
          if let source = row.source { Text("Starting image • " + source) }
          if let refs = row.references, !refs.isEmpty {
            Text("Included • " + refs.joined(separator: ", "))
          }
          if let omitted = row.omittedReferences, !omitted.isEmpty {
            Text("Omitted • " + omitted.joined(separator: ", ")).foregroundStyle(accent)
          }
        }.frame(maxWidth: .infinity, alignment: .leading)
      }.frame(maxHeight: 220)
      Divider()
      if let text = quote.textUsd, text > 0 {
        Text("Includes " + usd(text) + " for prompt enhancement")
      }
      Text("Estimated total • " + usd(quote.costUsd)).font(.headline)
      if quote.budgetUsd > 0 {
        Text(
          "Project after generation • " + usd(quote.budgetUsd - quote.spentUsd - quote.costUsd)
            + " remaining")
      }
      if let p = studio.project, let limit = p.profileBudgetUsd, limit > 0,
        let spent = p.profileSpentUsd
      {
        Text("Profile after generation • " + usd(limit - spent - quote.costUsd) + " remaining")
      }
      if !studio.connected { Text("Connect the provider in Studio before generating.") }
      HStack {
        Spacer()
        Button("Cancel") { studio.review = nil }.keyboardShortcut(.cancelAction)
        Button("Generate • " + usd(quote.costUsd)) {
          studio.run { try await studio.submit(review) }
        }.buttonStyle(.borderedProminent).disabled(
          !studio.connected || studio.busy || studio.blocker != nil
            || (studio.model?.backend == "fake" && quote.costUsd != 0))
      }
    }.padding(24).frame(width: 500)
  }

  func budget(_ title: String, _ spent: Double, _ limit: Double?) -> some View {
    VStack(alignment: .leading) {
      Text(title + " • " + usd(spent) + " spent").monospacedDigit()
      if let limit, limit > 0 {
        ProgressView(value: min(1, max(0, spent / limit)))
        Text(usd(max(0, limit - spent)) + " remaining")
      } else {
        Text("No limit set")
      }
    }.foregroundStyle(.secondary)
  }
}
