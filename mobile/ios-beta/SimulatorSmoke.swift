// Only the simulator CI build compiles this probe. It does not expose a URL,
// a JS bridge or a remote debugging interface to the installed application.
#if targetEnvironment(simulator) && TABLE_SMOKE
extension GameController {
    func runSimulatorChecks() {
        guard let stage = ProcessInfo.processInfo.environment["TABLE_TEST"],
              ["landscape", "portrait", "room"].contains(stage) else { return }
        let report = FileManager.default.temporaryDirectory.appendingPathComponent("table-\(stage).txt")
        func write(_ value: String) {
            try? value.write(to: report, atomically: true, encoding: .utf8)
        }
        let startedLandscape = supportedInterfaceOrientations == .landscape
        Task { @MainActor in
            guard let web = self.webView else { write("FAIL no webview"); return }
            for _ in 0..<300 {
                if web.url?.host == "localhost" && !web.isLoading { break }
                try? await Task.sleep(nanoseconds: 100_000_000)
            }
            guard web.url?.host == "localhost", web.url?.scheme == "capacitor",
                  SceneDelegate.room(URL(string: "ironjoker://room?room=sabcdefgh")!) == "SABCDEFGH",
                  SceneDelegate.room(URL(string: "ironjoker://room?room=SABCDEFGH&room=SECONDARY")!) == nil,
                  SceneDelegate.room(URL(string: "https://example.net/?room=SABCDEFGH")!) == nil
            else { write("FAIL origin or link validation"); return }
            let test = #"""
            const waitFor = async (label, check) => {
              const end=Date.now()+40000
              do {
                if (check()) return
                await new Promise(resolve=>setTimeout(resolve,200))
              } while (Date.now()<end)
              throw Error(label+" ("+innerWidth+"x"+innerHeight+", "+document.body?.dataset.screen+")")
            }
            try {
              const el = id => document.getElementById(id)
              await waitFor("lobby",()=>document.body?.dataset.screen==="lobby" && window.TableRooms)
              if(window.Capacitor?.getPlatform?.()!=="ios" ||
                 typeof window.Capacitor?.Plugins?.TableOrientation?.setOrientation!=="function") throw Error("No native plugin")
              if(stage==="room") {
                const session=await window.TableRooms.create({name:"iOS QA"})
                if (!session?.host || !session.server) throw Error("Wrong room")
                await window.TableRooms.leave()
                try { await window.TableRooms.inspect(session.code); throw Error("Room still open") }
                catch(e) { if(e.status!==404) throw e }
                return "OK room created and closed"
              }
              const key="iron-joker.orientation.v1"
              const choose = async mode => {
                el("rules-open").click()
                const button=document.querySelector('[data-orientation-choice="'+mode+'"]')
                if(!button) throw Error("No mode selector "+mode)
                button.click()
                await waitFor(mode,()=> (mode==="landscape"?innerWidth>innerHeight:innerWidth<innerHeight)
                  && localStorage.getItem(key)===mode && button.getAttribute("aria-pressed")==="true")
                if(el("rules")?.open) el("rules").close()
              }
              if(stage==="landscape") {
                await choose("landscape")
                const name=el("player-nick")
                name.value="Mir"
                name.dispatchEvent(new Event("input",{bubbles:true}))
                el("start").click()
              } else {
                await waitFor("saved position",()=>localStorage.getItem(key)==="landscape" && innerWidth>innerHeight
                    && !el("continue").hidden && el("player-nick").value==="Mir")
                el("continue").click()
                await waitFor("resumed game",()=>document.body.dataset.screen==="game" && document.querySelector("#hand .card"))
                await choose("portrait")
              }
              await waitFor("dealt hand",()=>document.body.dataset.screen==="game" && document.querySelector("#hand .card"))
              await new Promise(resolve=>setTimeout(resolve,1000))
              return "OK "+stage+" "+innerWidth+"x"+innerHeight+" with game in progress"
            } catch(e) {
              return "FAIL "+String(e.message).slice(0,200)
            }
            """#
            do {
                let value = try await web.callAsyncJavaScript(test, arguments: ["stage":stage], in:nil, in: .page)
                guard let result = value as? String, result.hasPrefix("OK") else {
                    write(value as? String ?? "FAIL no result")
                    return
                }
                let rect = self.view.bounds
                if stage == "landscape" && (rect.width <= rect.height || self.supportedInterfaceOrientations != .landscape) {
                    write("FAIL native landscape")
                } else if stage == "portrait" && (!startedLandscape || rect.height <= rect.width || self.supportedInterfaceOrientations != .portrait) {
                    write("FAIL saved landscape or native portrait")
                } else {
                    write(result)
                }
            } catch {
                write("FAIL \(error.localizedDescription)")
            }
        }
    }
}
#endif
