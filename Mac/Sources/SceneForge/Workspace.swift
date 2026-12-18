import AVKit
import SwiftUI

struct Workspace: View {
  @Bindable var studio: Studio
  @State private var draft = ""
  @State private var editing = false
  private let accent = Color(red: 1, green: 0.52, blue: 0.33)
  private let surface = Color(white: 0.115)

  var body: some View {
    VStack(spacing: 0) {
      HStack(spacing: 14) {
        Image(systemName: "line.3.horizontal.decrease").rotationEffect(.degrees(-55))
          .foregroundStyle(accent)
        Text("SceneForge").font(.title3.bold())
        Text("/").foregroundStyle(.tertiary)
        Text(studio.project?.name ?? "Projects").font(.headline)
        Spacer()
        if studio.busy { ProgressView().controlSize(.small) }
        if let engine = studio.connection {
          Button {
            studio.run { try await studio.refresh(engine) }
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
          inspector(project).frame(width: 268)
        }
      } else {
        ContentUnavailableView(
          "Open a Studio project", systemImage: "film.stack",
          description: Text("Choose a folder containing project.json."))
      }
    }.frame(minWidth: 1000, minHeight: 620).disabled(studio.busy)
      .background(surface).preferredColorScheme(.dark).tint(accent)
  }

  func label(_ text: String) -> some View {
    Text(text.uppercased()).font(.caption.bold()).tracking(1.4).foregroundStyle(.secondary)
  }

  func sidebar(_ project: Project) -> some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 18) {
        label("Scenes   \(project.scenes.count)")
        ForEach(Array(project.scenes.enumerated()), id: \.element.id) { i, item in
          Button {
            studio.navigate(i, shot: item.activeShot)
          } label: {
            VStack(alignment: .leading, spacing: 9) {
              let n = item.selectedImage ?? 0
              thumbnail(
                item.images.indices.contains(n) ? item.images[n] : item.images.first, width: 168,
                selected: i == studio.index)
              Text(String(format: "Scene %02d", i + 1)).bold()
              Text(item.description).foregroundStyle(.secondary).lineLimit(2)
                .multilineTextAlignment(.leading)
            }
          }.buttonStyle(.plain)
          if i == studio.index, let shots = item.shots, !shots.isEmpty {
            Picker(
              "Shot",
              selection: Binding(get: { studio.shot }, set: { studio.navigate(i, shot: $0) })
            ) {
              Text("Base scene").tag(String?.none)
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
        Text(String(format: "Scene %02d", studio.index + 1)).font(.title2.bold())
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
              Text("Scene direction").font(.title2.bold())
              Text("This changes the shared description for all shots in this scene.")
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
      ScrollView {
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
        label("Local test generator")
        Picker("Media", selection: $studio.video) {
          Text("Image").tag(false)
          Text("Video").tag(true)
        }.pickerStyle(.segmented).labelsHidden()
        if studio.video {
          TextField("Motion direction", text: $studio.motion, axis: .vertical).lineLimit(2...4)
        }
        Text(
          studio.video
            ? "Creates a 5-second test pattern from an image selection. Motion is saved as metadata."
            : "Adds a solid color frame using the saved scene direction. No AI provider is called."
        ).foregroundStyle(.secondary)
        Button {
          studio.run { try await studio.demo() }
        } label: {
          Text(
            studio.busy
              ? "Working…" : "Generate test \(studio.video ? "video" : "image")   ·   $0.00"
          ).bold().foregroundStyle(.black).frame(maxWidth: .infinity).padding(.vertical, 11)
            .background(accent, in: .rect(cornerRadius: 9))
        }.buttonStyle(.plain).disabled(
          studio.scene == nil || studio.scene?.activeShot != studio.shot
            || project.job?.status == "running" || (studio.video && studio.current?.video != false))
        if studio.scene?.activeShot != studio.shot {
          Text("Activate this shot in Studio to generate.")
        }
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

  func budget(_ title: String, _ spent: Double, _ limit: Double?) -> some View {
    VStack(alignment: .leading) {
      Text(title + String(format: " • $%.2f spent", spent)).monospacedDigit()
      if let limit, limit > 0 {
        ProgressView(value: min(1, max(0, spent / limit)))
        Text(String(format: "$%.2f remaining", max(0, limit - spent)))
      } else {
        Text("No limit set")
      }
    }.foregroundStyle(.secondary)
  }
}
