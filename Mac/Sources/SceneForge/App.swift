import SwiftUI

@main
struct AmesroomStudio: App {
  @State private var studio = Studio()
  var body: some Scene {
    Window("Amesroom Studio", id: "studio") {
      Workspace(studio: studio)
        .task { if studio.project == nil { studio.launch() } }
        .alert(
          "Amesroom Studio",
          isPresented: Binding(get: { studio.error != nil }, set: { if !$0 { studio.error = nil } })
        ) {
          Button("OK") { studio.error = nil }
        } message: {
          Text(studio.error ?? "")
        }
    }
    .defaultSize(width: 1320, height: 820)
    .commands {
      CommandGroup(replacing: .newItem) {
        Button("Open Project Folder…") { studio.choose() }.keyboardShortcut("o").disabled(
          studio.busy)
      }
      CommandMenu("Playback") {
        Button("Play or Pause") { studio.play() }.keyboardShortcut(.space, modifiers: []).disabled(
          studio.player == nil)
        Button("Previous Take") { studio.select(studio.take - 1) }.keyboardShortcut(
          .leftArrow, modifiers: .command
        ).disabled(studio.busy || studio.take == 0)
        Button("Next Take") { studio.select(studio.take + 1) }.keyboardShortcut(
          .rightArrow, modifiers: .command
        ).disabled(studio.busy || studio.take + 1 >= studio.takes.count)
      }
    }
  }
}
