// Only the simulator CI build compiles this probe. It does not expose a URL,
// a JS bridge or a remote debugging interface to the installed application.
#if targetEnvironment(simulator) && TABLE_SMOKE
extension GameController {
    func runSimulatorChecks() {
        guard let stage = ProcessInfo.processInfo.environment["TABLE_TEST"],
              ["lobby", "profile", "landscape", "portrait", "room"].contains(stage) else { return }
        let report = FileManager.default.temporaryDirectory.appendingPathComponent("table-\(stage).txt")
        func write(_ value: String) {
            try? value.write(to: report, atomically: true, encoding: .utf8)
        }
        let startedLandscape = supportedInterfaceOrientations == .landscape
        Task { @MainActor in
            guard let web = self.webView else { write("FAIL no webview"); return }
            for _ in 0..<550 {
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
              const end=Date.now()+110000
              do {
                if (check()) return
                await new Promise(resolve=>setTimeout(resolve,200))
              } while (Date.now()<end)
              if (!check()) throw Error(label+" ("+innerWidth+"x"+innerHeight+", "+document.body?.dataset.screen+", "+document.getElementById("decision")?.dataset.panel+")")
            }
            try {
              const el = id => document.getElementById(id)
              await waitFor("lobby",()=>document.body?.dataset.screen==="lobby" && window.TableRooms)
              if(window.Capacitor?.getPlatform?.()!=="ios" ||
                 typeof window.Capacitor?.Plugins?.TableOrientation?.setOrientation!=="function") throw Error("No native plugin")
              if(stage==="lobby") {
                await waitFor("lobby profile",()=>el("profile-open")?.getBoundingClientRect().width>0)
                await document.fonts.ready
                await new Promise(resolve=>setTimeout(resolve,2400))
                return "OK lobby "+innerWidth+"x"+innerHeight
              }
              if(stage==="room") {
                const session=await window.TableRooms.create({name:"iOS QA"})
                if (!session?.host || !session.server) throw Error("Wrong room")
                await window.TableRooms.leave()
                try { await window.TableRooms.inspect(session.code); throw Error("Room still open") }
                catch(e) { if(e.status!==404) throw e }
                return "OK room created and closed"
              }
              const key="iron-joker.orientation.v1"
              const mix = (id, value) => {
                const slider=el(id)
                if(!slider || slider.type!=="range" || slider.disabled) throw Error("Missing volume control")
                slider.value=String(value)
                slider.dispatchEvent(new Event("input",{bubbles:true}))
              }
              const choose = async mode => {
                const inGame=document.body.dataset.screen==="game"
                if(inGame) {
                  el("rules-open").click()
                  el("display-open").click()
                }
                else el("table-settings").open=true
                const selector=(inGame?"#rules":"#table-settings")+'[open] [data-orientation-choice="'+mode+'"]'
                await waitFor("visible "+mode+" button",()=>document.querySelector(selector)?.getBoundingClientRect().width>0)
                const button=document.querySelector(selector)
                button.click()
                await waitFor(mode,()=> (mode==="landscape"?innerWidth>innerHeight:innerWidth<innerHeight)
                  && localStorage.getItem(key)===mode && button.getAttribute("aria-pressed")==="true")
                if(inGame) el("rules").close()
                else el("table-settings").open=false
              }
              const playable=()=>document.body.dataset.screen==="game" &&
                 document.querySelectorAll("#hand .card").length===9 && document.querySelector("#hand .card.available")
              const hand=()=>JSON.stringify(Array.from(document.querySelectorAll("#hand .card"),card=>card.dataset.cardId).sort())
              const handKey="ios-smoke.deal"
              const openGuestProfile = async () => {
                await waitFor("profile menu",()=>el("profile-open")?.getBoundingClientRect().width>0)
                el("profile-open").click()
                await waitFor("guest profile",()=>el("profile")?.open && el("profile-create") && el("profile-top"))
                await document.fonts.ready
                await new Promise(resolve=>setTimeout(resolve,700))
                const panel=el("profile"), rect=panel.getBoundingClientRect()
                if(rect.width<=0 || rect.left < -1 || rect.right>innerWidth+1 || panel.scrollWidth>panel.clientWidth+2)
                  throw Error("Profile overflow "+innerWidth+"x"+innerHeight)
              }
              if(stage==="profile") {
                await openGuestProfile()
                return "OK guest profile layout "+innerWidth+"x"+innerHeight
              }
              if(stage==="landscape") {
                await choose("landscape")
                await openGuestProfile()
                el("profile-login").click()
                if(el("profile-key")?.type!=="password" || !el("profile-submit")) throw Error("Missing key entry")
                el("profile-close").click()
                if(el("profile").open || window.IronProfile.session()) throw Error("Unexpected profile state")
                const name=el("player-nick")
                name.value="Mir"
                name.dispatchEvent(new Event("input",{bubbles:true}))
                const motion=document.querySelector("[data-motion-choice]")
                if(motion) {motion.value="reduced";motion.dispatchEvent(new Event("change",{bubbles:true}))}
                el("start").click()
                const bid=()=>document.querySelector("#decision[data-panel=bid] .bid-option:enabled")
                await waitFor("bid",bid)
                bid().click()
                await waitFor("playable hand",playable)
                localStorage.setItem(handKey,hand())
                el("rules-open").click()
                el("sound-open").click()
                mix("music-enabled",26)
                mix("effects-level",70)
                el("menu-back").click()
                el("book-open").click()
                if(!document.querySelector("#rules .rule-copy")?.getBoundingClientRect().width) throw Error("Rules missing")
                el("menu-back").click()
                el("resume-game").click()
                el("sheet-open").click()
                if(el("lottery-record")) throw Error("Obsolete score log")
                el("sheet").close()
              } else {
                await waitFor("saved position",()=>localStorage.getItem(key)==="landscape" && innerWidth>innerHeight
                    && !el("continue").hidden && el("player-nick").value==="Mir")
                if(el("music-enabled").value!=="26" || el("effects-level").value!=="70")throw Error("Lost mixer settings")
                el("continue").click()
                await waitFor("resumed game",playable)
                if(localStorage.getItem(handKey)!==hand())throw Error("Hand changed on resume")
                await choose("portrait")
              }
              await waitFor("dealt hand",playable)
              if(localStorage.getItem(handKey)!==hand())throw Error("Hand changed on rotation")
              // WKWebView reports intermediate square dimensions during an
              // animated iOS rotation. Require stable, full-height geometry.
              let stable=0, previous=""
              await waitFor("stable viewport "+stage,()=>{
                const size=innerWidth+"x"+innerHeight
                const fits=stage==="landscape"?innerWidth>innerHeight*1.45:innerHeight>innerWidth*1.45
                stable=fits && previous===size ? stable+1 : 0
                previous=size
                return stable>=10
              })
              if(!playable() || localStorage.getItem(handKey)!==hand())throw Error("Unstable table")
              if(el("rules-open").getBoundingClientRect().left<innerWidth/2 || el("trump").getBoundingClientRect().right>innerWidth/2)throw Error("Reversed HUD")
              return "OK "+(stage==="landscape"?"guest profile, ":"")+"menu, mixer, score, HUD and "+stage+" "+innerWidth+"x"+innerHeight+" with game in progress"
            } catch(e) {
              return "FAIL "+String(e.message).slice(0,200)
            }
            """#
            web.callAsyncJavaScript(test, arguments: ["stage":stage], in:nil, in: .page) { outcome in
                guard case .success(let value) = outcome else {
                    if case .failure(let error) = outcome { write("FAIL \(error.localizedDescription)") }
                    return
                }
                guard let result = value as? String, result.hasPrefix("OK") else {
                    write(value as? String ?? "FAIL no result")
                    return
                }
                let rect = self.view.bounds
                if stage == "landscape" && (rect.width <= rect.height || self.supportedInterfaceOrientations != .landscape) {
                    write("FAIL native landscape")
                } else if stage == "portrait" && (!startedLandscape || rect.height <= rect.width || self.supportedInterfaceOrientations != .portrait) {
                    write("FAIL saved landscape or native portrait")
                } else if stage != "room" {
                    // Capture the rendered page in interface coordinates. The
                    // simulator's framebuffer stays portrait after app rotation.
                    web.takeSnapshot(with: nil) { image, error in
                        guard let image, let bytes = image.pngData(), error == nil else {
                            write("FAIL WebKit capture")
                            return
                        }
                        do {
                            let output = report.deletingPathExtension().appendingPathExtension("png")
                            try bytes.write(to: output, options: .atomic)
                            write(result + " PNG " + String(image.cgImage?.width ?? 0) + "x" + String(image.cgImage?.height ?? 0))
                        } catch { write("FAIL save capture") }
                    }
                } else {
                    write(result)
                }
            }
        }
    }
}
#endif
