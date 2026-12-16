// App Financeiro: uma janela com a tela.html e um arquivo de dados em ~/Financeiro. Sem internet.
import Cocoa
import WebKit

let gerente = FileManager.default
let pasta: URL = {
    #if TESTE
    if let p = ProcessInfo.processInfo.environment["FINANCEIRO_DIR"] { return URL(fileURLWithPath: p) }
    #endif
    return gerente.homeDirectoryForCurrentUser.appendingPathComponent("Financeiro")
}()
// Pasta dos Atalhos no iCloud Drive: é por ela que o iPhone conversa com o app.
let celular: URL = {
    #if TESTE
    if let p = ProcessInfo.processInfo.environment["FINANCEIRO_CEL"] { return URL(fileURLWithPath: p) }
    #endif
    return gerente.homeDirectoryForCurrentUser.appendingPathComponent("Library/Mobile Documents/iCloud~is~workflow~my~workflows/Documents/Financeiro")
}()
let arquivo = pasta.appendingPathComponent("dados.json")

final class App: NSObject, NSApplicationDelegate, WKScriptMessageHandlerWithReply, WKNavigationDelegate {
    var janela: NSWindow!, web: WKWebView!, conhecido = "", recebendo = false, acordado: NSObjectProtocol?
    let fila = DispatchQueue(label: "celular", qos: .utility)

    func applicationDidFinishLaunching(_ n: Notification) {
        menu()
        let c = WKWebViewConfiguration()
        c.websiteDataStore = .nonPersistent()
        c.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "app")
        web = WKWebView(frame: NSRect(x: 0, y: 0, width: 1120, height: 800), configuration: c)
        web.navigationDelegate = self
        web.underPageBackgroundColor = .clear
        janela = NSWindow(contentRect: web.frame, styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        janela.title = "Financeiro"
        janela.titleVisibility = .hidden
        janela.titlebarAppearsTransparent = true
        janela.minSize = NSSize(width: 920, height: 600)
        janela.contentView = web
        janela.isReleasedWhenClosed = false
        janela.center()
        janela.setFrameAutosaveName("Financeiro")
        let tela = Bundle.main.url(forResource: "tela", withExtension: "html")!
        web.loadFileURL(tela, allowingReadAccessTo: tela.deletingLastPathComponent())
        #if TESTE
        testar()
        #else
        janela.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        #endif
        Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in self?.vigiar(); self?.receber() }
        acordado = ProcessInfo.processInfo.beginActivity(options: .background, reason: "Receber lançamentos do celular")
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ a: NSApplication) -> Bool { true }

    // Só abre a própria tela; qualquer outro endereço é recusado.
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler d: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
        d(a.request.url?.isFileURL == true && a.request.url?.lastPathComponent == "tela.html" ? .allow : .cancel)
    }

    // O assessor também escreve no arquivo: quando ele muda por fora, a tela se atualiza.
    func vigiar() {
        guard !conhecido.isEmpty, let t = try? String(contentsOf: arquivo, encoding: .utf8), t != conhecido else { return }
        conhecido = t
        web.callAsyncJavaScript("window.arquivoMudou(t)", arguments: ["t": t], in: nil, in: .page)
    }

    // Lê os lançamentos do iPhone fora da tela (o iCloud pode demorar), entrega à página e só então os tira de lá.
    func receber() {
        guard !recebendo, !conhecido.isEmpty else { return }
        recebendo = true
        fila.async {
            let entrada = celular.appendingPathComponent("entrada")
            var itens: [[String: String]] = [], urls: [URL] = []
            let nomes = (try? gerente.contentsOfDirectory(at: entrada, includingPropertiesForKeys: [.fileSizeKey])) ?? []
            for u in nomes.sorted(by: { $0.lastPathComponent < $1.lastPathComponent }).prefix(50) {
                if u.pathExtension == "icloud" { try? gerente.startDownloadingUbiquitousItem(at: u); continue }
                guard u.pathExtension == "txt", ((try? u.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0) < 4096, let t = try? String(contentsOf: u, encoding: .utf8) else { continue }
                itens.append(["nome": u.lastPathComponent, "texto": t]); urls.append(u)
            }
            DispatchQueue.main.async {
                if itens.isEmpty { self.recebendo = false; return }
                self.web.callAsyncJavaScript("return await window.doCelular(itens)", arguments: ["itens": itens], in: nil, in: .page) { r in
                    guard case .success(let v) = r, v as? Bool == true else { self.recebendo = false; return }
                    self.fila.async {
                        let feitos = pasta.appendingPathComponent("copias/celular")
                        try? gerente.createDirectory(at: feitos, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
                        for u in urls {
                            let destino = feitos.appendingPathComponent(u.lastPathComponent)
                            try? gerente.removeItem(at: destino)
                            try? gerente.moveItem(at: u, to: destino)
                        }
                        DispatchQueue.main.async { self.recebendo = false }
                    }
                }
            }
        }
    }
    func publicar(_ texto: String) {
        fila.async {
            guard gerente.fileExists(atPath: celular.deletingLastPathComponent().path) else { return }
            try? gerente.createDirectory(at: celular.appendingPathComponent("entrada"), withIntermediateDirectories: true)
            let f = DateFormatter(); f.locale = Locale(identifier: "pt_BR"); f.dateFormat = "d/MM 'às' HH:mm"
            try? (texto + "\n\nAtualizado em " + f.string(from: Date()) + ".").write(to: celular.appendingPathComponent("resumo.txt"), atomically: true, encoding: .utf8)
        }
    }

    func userContentController(_ u: WKUserContentController, didReceive m: WKScriptMessage, replyHandler r: @escaping @MainActor @Sendable (Any?, String?) -> Void) {
        guard let b = m.body as? [String: Any], let tipo = b["tipo"] as? String else { return r(nil, "pedido inválido") }
        do {
            switch tipo {
            case "criar":
                // Primeiro uso: cria a pasta e os dados vazios. Nunca escreve por cima de um arquivo que já existe.
                guard let texto = b["texto"] as? String else { return r(nil, "pedido inválido") }
                if gerente.fileExists(atPath: arquivo.path) { return r(nil, "já existe um arquivo de dados") }
                try gerente.createDirectory(at: pasta, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
                try Data(texto.utf8).write(to: arquivo, options: .withoutOverwriting)
                try gerente.setAttributes([.posixPermissions: 0o600], ofItemAtPath: arquivo.path)
                conhecido = texto
                r(["texto": texto], nil)
            case "ler":
                if !gerente.fileExists(atPath: arquivo.path) { return r(["novo": true], nil) }
                conhecido = try String(contentsOf: arquivo, encoding: .utf8)
                r(["texto": conhecido], nil)
            case "gravar":
                guard let texto = b["texto"] as? String, let anterior = b["anterior"] as? String else { return r(nil, "pedido inválido") }
                let atual = try String(contentsOf: arquivo, encoding: .utf8)
                if atual != anterior { conhecido = atual; return r(["conflito": true, "texto": atual], nil) }
                try copiar(atual)
                try texto.write(to: arquivo, atomically: true, encoding: .utf8)
                try gerente.setAttributes([.posixPermissions: 0o600], ofItemAtPath: arquivo.path)
                conhecido = texto
                r(["ok": true], nil)
            case "resumo":
                guard let texto = b["texto"] as? String else { return r(nil, "pedido inválido") }
                publicar(texto); r(["ok": true], nil)
            case "pasta": NSWorkspace.shared.open(pasta); r(["ok": true], nil)
            default: r(nil, "pedido inválido")
            }
        } catch { r(["erro": error.localizedDescription], nil) }
    }

    // Guarda como os dados estavam antes da primeira mudança de cada dia (últimos 90 dias de uso).
    func copiar(_ texto: String) throws {
        let copias = pasta.appendingPathComponent("copias")
        try gerente.createDirectory(at: copias, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "yyyy-MM-dd"
        let destino = copias.appendingPathComponent("dados-\(f.string(from: Date())).json")
        if gerente.fileExists(atPath: destino.path) { return }
        try texto.write(to: destino, atomically: true, encoding: .utf8)
        try gerente.setAttributes([.posixPermissions: 0o600], ofItemAtPath: destino.path)
        let velhas = try gerente.contentsOfDirectory(atPath: copias.path).filter { $0.hasPrefix("dados-") && $0.hasSuffix(".json") }.sorted().dropLast(90)
        for v in velhas { try? gerente.removeItem(at: copias.appendingPathComponent(v)) }
    }

    @objc func abrirPasta() { NSWorkspace.shared.open(pasta) }
    @objc func exportar() {
        web.evaluateJavaScript("window.planilha()") { [weak self] v, _ in
            guard let self, let csv = v as? String else { return }
            let p = NSSavePanel(); p.nameFieldStringValue = "Financeiro.csv"
            p.beginSheetModal(for: self.janela) { if $0 == .OK, let u = p.url { do { try csv.write(to: u, atomically: true, encoding: .utf8) } catch { NSAlert(error: error).runModal() } } }
        }
    }
    func menu() {
        let barra = NSMenu()
        func grupo(_ t: String, _ itens: [(String, Selector, String)]) {
            let m = NSMenu(title: t), i = NSMenuItem(); i.submenu = m
            for (n, s, k) in itens { m.addItem(withTitle: n, action: s, keyEquivalent: k) }
            barra.addItem(i)
        }
        grupo("Financeiro", [("Ocultar", #selector(NSApplication.hide(_:)), "h"), ("Encerrar Financeiro", #selector(NSApplication.terminate(_:)), "q")])
        grupo("Arquivo", [("Exportar planilha…", #selector(exportar), "e"), ("Abrir a pasta dos dados", #selector(abrirPasta), "o"), ("Fechar", #selector(NSWindow.performClose(_:)), "w")])
        grupo("Editar", [("Desfazer digitação", Selector(("undo:")), "z"), ("Cortar", #selector(NSText.cut(_:)), "x"), ("Copiar", #selector(NSText.copy(_:)), "c"), ("Colar", #selector(NSText.paste(_:)), "v"), ("Selecionar tudo", #selector(NSText.selectAll(_:)), "a")])
        grupo("Janela", [("Minimizar", #selector(NSWindow.performMiniaturize(_:)), "m")])
        NSApp.mainMenu = barra
    }

    #if TESTE
    // Roda um roteiro: cada linha de ROTEIRO é "js" ou "foto:/caminho.png". Só na versão de teste.
    func testar() {
        let e = ProcessInfo.processInfo.environment
        if e["CLARO"] != nil { NSApp.appearance = NSAppearance(named: .aqua) }
        janela.setFrameOrigin(NSPoint(x: -4000, y: -4000)); janela.orderBack(nil)
        if let a = e["ALTURA"], let h = Double(a) { janela.setContentSize(NSSize(width: Double(e["LARGURA"] ?? "1120")!, height: h)) }
        let passos = (try! String(contentsOfFile: e["ROTEIRO"]!, encoding: .utf8)).split(separator: "\n").map(String.init)
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 1_500_000_000)
            for p in passos {
                if p.hasPrefix("foto:") {
                    if let img = try? await web.takeSnapshot(configuration: nil), let t = img.tiffRepresentation, let b = NSBitmapImageRep(data: t) {
                        try? b.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: String(p.dropFirst(5))))
                    } else { print("FOTO FALHOU") }
                } else {
                    do { let v = try await web.callAsyncJavaScript(p, arguments: [:], in: nil, contentWorld: .page); if let v, !(v is NSNull) { print(v) } } catch { print("ERRO em \(p): \(error)") }
                }
                try? await Task.sleep(nanoseconds: 350_000_000)
            }
            exit(0)
        }
    }
    #endif
}

let nsapp = NSApplication.shared
let delegado = App()
nsapp.delegate = delegado
nsapp.setActivationPolicy(.regular)
#if TESTE
nsapp.setActivationPolicy(.accessory)
#endif
nsapp.run()
