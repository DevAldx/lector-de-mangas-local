import SwiftUI

@main
struct MangaReaderApp: App {
    @StateObject private var library = LibraryStore()

    init() {
        URLCache.shared = URLCache(
            memoryCapacity: 64 * 1024 * 1024,
            diskCapacity: 256 * 1024 * 1024,
            diskPath: "manga-reader-images"
        )
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(library)
                .preferredColorScheme(.dark)
        }
    }
}

struct RootView: View {
    @EnvironmentObject private var library: LibraryStore
    @Environment(\.scenePhase) private var scenePhase
    @State private var showSettings = false

    private var accent: Color {
        Color(hex: library.settings.accent) ?? .red
    }

    var body: some View {
        NavigationStack {
            LibraryView(showSettings: $showSettings)
        }
        .tint(accent)
        .sheet(isPresented: $showSettings) {
            NavigationStack {
                SettingsView()
            }
            .environmentObject(library)
        }
        .task {
            await library.bootstrap()
        }
        .onChange(of: scenePhase) { phase in
            if phase == .active {
                library.reconnectIfNeeded()
            }
        }
        .alert(
            "Error de conexión",
            isPresented: Binding(
                get: { library.errorMessage != nil },
                set: { if !$0 { library.errorMessage = nil } }
            )
        ) {
            Button("Aceptar", role: .cancel) {
                library.errorMessage = nil
            }
        } message: {
            Text(library.errorMessage ?? "")
        }
    }
}
