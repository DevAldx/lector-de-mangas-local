import SwiftUI

struct SettingsView: View {
    @EnvironmentObject private var library: LibraryStore
    @Environment(\.dismiss) private var dismiss

    @State private var urlText = ""
    @State private var token = ""
    @State private var deviceId = UUID().uuidString
    @State private var showToken = false
    @State private var isWorking = false
    @State private var errorMessage: String?
    @State private var scanReport: ScanReport?
    @State private var initialized = false

    private let accentPresets = [
        "#8b7cf6", "#5b9dff", "#2dd4bf", "#4ade80",
        "#f5b942", "#fb7185", "#f07178", "#d4d4dc"
    ]

    var body: some View {
        Form {
            Section {
                Picker("Modo de lectura", selection: readingModeBinding) {
                    Text("Vertical").tag(ReadingMode.vertical)
                    Text("Horizontal").tag(ReadingMode.horizontal)
                }
                .pickerStyle(.segmented)
            } header: {
                Text("Lectura")
            } footer: {
                Text("El modo se sincroniza con la app del PC y se aplica al abrir un capítulo.")
            }

            Section {
                HStack(spacing: 10) {
                    ForEach(accentPresets, id: \.self) { preset in
                        Button {
                            applyAccent(preset)
                        } label: {
                            Circle()
                                .fill(Color(hex: preset) ?? .gray)
                                .frame(width: 28, height: 28)
                                .overlay {
                                    if library.settings.accent.lowercased() == preset.lowercased() {
                                        Image(systemName: "checkmark")
                                            .font(.caption.weight(.bold))
                                            .foregroundStyle(.black.opacity(0.7))
                                    }
                                }
                                .overlay {
                                    Circle().stroke(.white.opacity(0.18), lineWidth: 1)
                                }
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.vertical, 4)
            } header: {
                Text("Apariencia")
            } footer: {
                Text("El color de acento se comparte con el PC para la interfaz y el progreso de lectura.")
            }

            Section {
                HStack {
                    Text("Estado")
                    Spacer()
                    ConnectionPill(status: library.status)
                }

                if let details = library.serverDetails {
                    HStack {
                        Text("Servidor")
                        Spacer()
                        Text("\(details.name) \(details.version)")
                            .foregroundStyle(.secondary)
                    }
                }

                // Versión de la app
                HStack {
                    Text("Versión")
                    Spacer()
                    Text("\(Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "—") (\(Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "—"))")
                        .foregroundStyle(.secondary)
                        .font(.caption.monospaced())
                }

                if library.tailscaleActive, let url = library.tailscaleUrl {
                    VStack(alignment: .leading, spacing: 4) {
                        HStack(spacing: 6) {
                            Image(systemName: "shield.checkered")
                                .foregroundStyle(.green)
                            Text("Tailscale activo")
                                .fontWeight(.medium)
                            Spacer()
                        }
                        Text(url)
                            .font(.caption.monospaced())
                            .foregroundStyle(.secondary)
                            .textSelection(.enabled)
                        Text("Funciona en datos móviles y cualquier red")
                            .font(.caption2)
                            .foregroundStyle(.green)
                    }
                    .padding(.vertical, 4)
                }
            } header: {
                Text("Conexión")
            } footer: {
                Text("La dirección y el token aparecen en la app del PC: Ajustes → Servidor local. Si Tailscale está activo, la app lo usa automáticamente.")
            }

            Section("Servidor") {
                // Si hay Tailscale, ofrecer usarlo automáticamente
                if library.tailscaleActive, let tsUrl = library.tailscaleUrl {
                    Button {
                        urlText = tsUrl
                    } label: {
                        HStack {
                            Image(systemName: "shield.checkered")
                                .foregroundStyle(.green)
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Usar Tailscale")
                                    .fontWeight(.medium)
                                Text(tsUrl)
                                    .font(.caption.monospaced())
                                    .foregroundStyle(.secondary)
                            }
                            Spacer()
                            Image(systemName: "arrow.right.circle")
                                .foregroundStyle(.green)
                        }
                    }
                    .padding(.vertical, 4)
                }

                TextField("http://192.168.1.20:47821", text: $urlText)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.URL)

                HStack(spacing: 8) {
                    Group {
                        if showToken {
                            TextField("Token", text: $token)
                        } else {
                            SecureField("Token", text: $token)
                        }
                    }
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()

                    Button {
                        showToken.toggle()
                    } label: {
                        Image(systemName: showToken ? "eye.slash" : "eye")
                            .foregroundStyle(.secondary)
                    }
                    .buttonStyle(.plain)
                }

                Button {
                    Task { await connect() }
                } label: {
                    HStack {
                        if isWorking {
                            ProgressView()
                                .controlSize(.small)
                        }
                        Text(library.status.isConnected ? "Volver a conectar" : "Conectar")
                            .fontWeight(.semibold)
                        Spacer()
                        if library.tailscaleActive {
                            Image(systemName: "shield.checkered")
                                .foregroundStyle(.green)
                        }
                    }
                }
                .disabled(isWorking || token.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)

                if library.configuration != nil {
                    Button("Desconectar", role: .destructive) {
                        library.disconnect()
                    }
                }
            }

            if let errorMessage {
                Section {
                    Text(errorMessage)
                        .font(.footnote)
                        .foregroundStyle(.red)
                }
            }

            if library.status.isConnected {
                Section {
                    Button {
                        Task { await scanLibrary() }
                    } label: {
                        HStack {
                            Label("Escanear biblioteca en el PC", systemImage: "arrow.triangle.2.circlepath")
                            Spacer()
                            if isWorking {
                                ProgressView().controlSize(.small)
                            }
                        }
                    }
                    .disabled(isWorking)

                    if let scanReport {
                        VStack(alignment: .leading, spacing: 6) {
                            Text("\(scanReport.imported) nuevos · \(scanReport.updated) actualizados · \(scanReport.skipped) sin cambios")
                                .font(.footnote)
                            ForEach(scanReport.errors, id: \.self) { error in
                                Text(error)
                                    .font(.caption)
                                    .foregroundStyle(.red)
                            }
                        }
                    }
                } header: {
                    Text("Biblioteca")
                } footer: {
                    Text("El escaneo se ejecuta en el PC y actualiza los capítulos nuevos sin perder el progreso.")
                }
            }

            Section {
                Text(deviceId)
                    .font(.caption.monospaced())
                    .foregroundStyle(.secondary)
                    .textSelection(.enabled)
            } header: {
                Text("Este dispositivo")
            } footer: {
                Text("El identificador se guarda en el iPhone y viaja con el progreso para saber qué dispositivo leyó cada capítulo.")
            }

            Section {
                Button("Olvidar servidor", role: .destructive) {
                    library.disconnect(clearConfiguration: true)
                    urlText = "http://192.168.1.20:47821"
                    token = ""
                    deviceId = UUID().uuidString
                    scanReport = nil
                    errorMessage = nil
                }
            }
        }
        .navigationTitle("Servidor")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button("Cerrar") {
                    dismiss()
                }
            }
        }
        .onAppear {
            guard !initialized else { return }
            initialized = true
            if let configuration = library.configuration {
                urlText = configuration.baseURL
                token = configuration.token
                deviceId = configuration.deviceId
            } else {
                urlText = "http://192.168.1.20:47821"
            }
        }
    }

    private var readingModeBinding: Binding<ReadingMode> {
        Binding(
            get: { library.settings.readingMode },
            set: { mode in
                guard mode != library.settings.readingMode else { return }
                var settings = library.settings
                settings.readingMode = mode
                Task { await library.setSettings(settings) }
            }
        )
    }

    private func applyAccent(_ preset: String) {
        guard preset.lowercased() != library.settings.accent.lowercased() else { return }
        var settings = library.settings
        settings.accent = preset
        Task { await library.setSettings(settings) }
    }

    private func connect() async {
        errorMessage = nil
        scanReport = nil

        guard let normalized = ServerConfiguration.normalize(urlText) else {
            errorMessage = ServerAPIError.invalidConfiguration.localizedDescription
            return
        }
        let cleanToken = token.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanToken.isEmpty else {
            errorMessage = "Escribe el token que aparece en el PC."
            return
        }

        let configuration = ServerConfiguration(
            baseURL: normalized.absoluteString,
            token: cleanToken,
            deviceId: deviceId
        )

        isWorking = true
        await library.connect(to: configuration)
        isWorking = false

        if case let .error(message) = library.status {
            errorMessage = message
        } else if library.status.isConnected {
            urlText = configuration.baseURL
            token = configuration.token
            deviceId = configuration.deviceId
            errorMessage = nil
        }
    }

    private func scanLibrary() async {
        isWorking = true
        errorMessage = nil
        do {
            scanReport = try await library.scan()
        } catch {
            errorMessage = error.localizedDescription
        }
        isWorking = false
    }
}
