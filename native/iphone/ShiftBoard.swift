import SwiftUI
import UIKit
import Combine

private struct ShiftCopy {
    let language: String
    let values: [String: Any]
    let tasks: [[String]]
    init() {
        let json = BridgePolicy.localResource("labels.json") ?? "{}"
        let labels = (try? JSONSerialization.jsonObject(with: Data(json.utf8))) as? [String:[String:Any]] ?? [:]
        let lang = Locale.preferredLanguages.first?.prefix(2).lowercased() ?? "ko"
        language = labels[lang] == nil ? "ko" : lang
        values = labels[language] ?? [:]
        tasks = values["tasks"] as? [[String]] ?? []
    }
    subscript(key: String) -> String { values[key] as? String ?? key }
}

struct ShiftBoard: View {
    let clearAppData: () -> Void
    @State private var confirmingErase = false
    @State private var requestedErase = false
    @State private var notes: [String:String] = [:]
    @AppStorage("shift.area") private var area = 0
    @AppStorage("shift.period") private var period = 0
    @AppStorage("shift.checks") private var record = ""
    @Environment(\.scenePhase) private var phase
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var day = ShiftChecks.today()
    @State private var opened = false
    @State private var confirming = false
    private let copy = ShiftCopy()
    private var places: [String] { ["T1",copy["pier"],"T2"] }
    private var shifts: [String] { [copy["open"],copy["mid"],copy["close"]] }
    private var checks: ShiftChecks { ShiftChecks(day, area, period, record) }
    private var tasks: [String] { copy.tasks.indices.contains(checks.period) ? copy.tasks[checks.period] : [] }
    private var scope: String { places[checks.area]+" · "+shifts[checks.period] }
    private var count: String { "\(checks.count)/4" }
    private var noteKey: String { "\(day)/\(checks.area)/\(checks.period)" }
    private var note: Binding<String> {
        let key = noteKey
        return Binding(get:{ notes[key] ?? "" },set:{ notes[key] = String($0.prefix(300)) })
    }
    private var handover: String {
        let remaining = tasks.indices.filter { !checks.done($0) }.map { "• "+tasks[$0] }
        let next = remaining.isEmpty ? copy["all"] : ([copy["pending"]]+remaining).joined(separator:"\n")
        let brief = note.wrappedValue.trimmingCharacters(in:.whitespacesAndNewlines)
        return "[KORETAIL] \(day) KST\n\(scope) · \(copy["done"]) \(count)\n\n\(next)" + (brief.isEmpty ? "" : "\n\n"+AppText.memoTitle+"\n"+brief)
    }
    private func refresh() {
        let now = ShiftChecks.today()
        if day != now { confirming = false; notes.removeAll(); day = now }
        if !record.isEmpty && !record.hasPrefix(now+"|") { record = "" }
    }
    var body: some View {
        Button {
            refresh()
            opened = true
        } label: {
            ViewThatFits(in:.horizontal) {
                HStack {
                    Image(systemName: "checklist")
                    Text(copy["title"]).fontWeight(.semibold)
                    Spacer()
                    Text(scope).foregroundStyle(.primary)
                    Text(count).bold().monospacedDigit()
                    Image(systemName: "chevron.right").font(.caption.bold())
                }
                VStack(alignment:.leading,spacing:3) {
                    HStack {
                        Text(copy["title"]).fontWeight(.semibold)
                        Spacer()
                        Text(count).bold().monospacedDigit()
                    }
                    Text(scope)
                }.multilineTextAlignment(.leading).padding(.vertical,6)
            }
            .font(.subheadline).padding(.horizontal,16)
            .frame(maxWidth: .infinity, minHeight: 44)
            .background(Color.blue.opacity(0.065))
        }
        .accessibilityIdentifier("openShift")
        .accessibilityLabel(copy["title"])
        .accessibilityValue(scope+" · "+copy["done"]+" "+count)
        .onAppear {
            refresh()
            #if targetEnvironment(simulator) && DEBUG
            if ProcessInfo.processInfo.arguments.contains("-CheckShiftBoard") { opened = true }
            #endif
        }
        .task(id:day) {
            while !Task.isCancelled {
                let delay = max(0.1,ShiftChecks.untilMidnight())
                do { try await Task.sleep(nanoseconds:UInt64(delay * 1_000_000_000)) }
                catch { return }
                refresh()
            }
        }
        .onReceive(NotificationCenter.default.publisher(for:UIApplication.significantTimeChangeNotification)) { _ in refresh() }
        .onChange(of: phase) { value in if value == .active { refresh() } }
        .sheet(isPresented:$opened,onDismiss:{
            notes.removeAll()
            if requestedErase { requestedErase = false; clearAppData() }
        }) {
            NavigationStack {
                Form {
                    Section(day+" KST") {
                        picker(copy["place"],places,$area)
                        picker(copy["shift"],shifts,$period)
                    }
                    Section {
                        ProgressView(value:Double(checks.count),total:4)
                            .accessibilityLabel(copy["done"]).accessibilityValue(count)
                        ForEach(tasks.indices,id:\.self) { i in
                            Button {
                                let today = ShiftChecks.today()
                                guard today == day else { refresh(); return }
                                record = ShiftChecks(today,area,period,record).toggling(i)
                            } label: {
                                HStack(spacing:12) {
                                    Image(systemName:checks.done(i) ? "checkmark.circle.fill":"circle")
                                        .font(.title2)
                                    Text(tasks[i]).foregroundColor(.primary).multilineTextAlignment(.leading)
                                }.frame(maxWidth:.infinity,minHeight:44,alignment:.leading).contentShape(Rectangle())
                            }
                            .accessibilityLabel(tasks[i])
                            .accessibilityAddTraits(checks.done(i) ? .isSelected : [])
                        }
                    } header: {
                        Text(copy["done"]+"  "+count)
                    } footer: {
                        Text(copy["note"])
                    }
                    Section {
                        TextField(AppText.note,text:note,axis:.vertical)
                            .lineLimit(2...6).id(noteKey)
                        Text(AppText.noteHint).font(.footnote).foregroundStyle(.secondary)
                        DisclosureGroup(AppText.preview) {
                            Text(verbatim:handover)
                                .font(.subheadline)
                                .lineSpacing(4)
                                .frame(maxWidth:.infinity,alignment:.leading)
                        }
                        ShareLink(item:handover) {
                            Label(copy["share"],systemImage:"square.and.arrow.up")
                                .frame(maxWidth:.infinity,minHeight:44)
                        }.buttonStyle(.borderedProminent)
                        Button(copy["reset"],role:.destructive) { confirming = true }
                            .disabled(checks.count == 0)
                            .confirmationDialog(copy["confirm"],isPresented:$confirming,titleVisibility:.visible) {
                                Button(copy["clear"],role:.destructive) {
                                    record = ShiftChecks(ShiftChecks.today(),area,period,record).resetting()
                                }
                                Button(copy["cancel"],role:.cancel) {}
                            }
                    }
                    Section {
                        Link(copy["help"],destination:URL(string:"https://koretaildata.com/support")!)
                        Link(copy["privacy"],destination:URL(string:"https://koretaildata.com/privacy")!)
                        Button(AppText.erase,role:.destructive) { confirmingErase = true }
                            .confirmationDialog(AppText.erase,isPresented:$confirmingErase,titleVisibility:.visible) {
                                Button(copy["clear"],role:.destructive) {
                                    requestedErase = true
                                    opened = false
                                }
                                Button(copy["cancel"],role:.cancel) {}
                            } message: { Text(AppText.scope) }
                    }
                }
                .scrollDismissesKeyboard(.interactively)
                .navigationTitle(copy["title"]).navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement:.confirmationAction) {
                        Button(copy["back"]) { opened = false }
                    }
                }
            }
        }
    }
    @ViewBuilder private func picker(_ label:String, _ values:[String], _ selection:Binding<Int>) -> some View {
        let options = Picker(label,selection:selection) {
            ForEach(values.indices,id:\.self) { Text(values[$0]).tag($0) }
        }
        if typeSize.isAccessibilitySize { options.pickerStyle(.menu) }
        else { options.pickerStyle(.segmented) }
    }
}
