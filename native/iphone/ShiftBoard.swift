import SwiftUI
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
    @AppStorage("shift.area") private var area = 0
    @AppStorage("shift.period") private var period = 0
    @AppStorage("shift.checks") private var record = ""
    @Environment(\.scenePhase) private var phase
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var day = ShiftChecks.today()
    @State private var opened = false
    @State private var confirming = false
    private let copy = ShiftCopy()
    private let clock = Timer.publish(every: 10, on: .main, in: .common).autoconnect()
    private var places: [String] { ["T1",copy["pier"],"T2"] }
    private var shifts: [String] { [copy["open"],copy["mid"],copy["close"]] }
    private var checks: ShiftChecks { ShiftChecks(day, area, period, record) }
    private var tasks: [String] { copy.tasks.indices.contains(period) ? copy.tasks[period] : [] }
    private var scope: String { places[checks.area]+" · "+shifts[checks.period] }
    private var count: String { "\(checks.count)/4" }
    private var handover: String {
        let remaining = tasks.indices.filter { !checks.done($0) }.map { "• "+tasks[$0] }
        let next = remaining.isEmpty ? copy["all"] : ([copy["pending"]]+remaining).joined(separator:"\n")
        return "[KORETAIL] \(day) KST\n\(scope) · \(copy["done"]) \(count)\n\n\(next)"
    }
    private func refresh() {
        let now = ShiftChecks.today()
        if day != now { confirming = false; day = now }
        if !record.isEmpty && !record.hasPrefix(now+"|") { record = "" }
    }
    var body: some View {
        Button {
            refresh()
            opened = true
        } label: {
            HStack {
                Image(systemName: "checklist")
                Text(copy["title"]).fontWeight(.semibold)
                Spacer()
                Text(scope).foregroundStyle(.secondary)
                Text(count).bold().monospacedDigit()
                Image(systemName: "chevron.right").font(.caption.bold())
            }
            .font(.subheadline).padding(.horizontal,16)
            .frame(maxWidth: .infinity, minHeight: 44)
            .background(Color.blue.opacity(0.065))
        }
        .accessibilityIdentifier("openShift")
        .onAppear {
            refresh()
            #if targetEnvironment(simulator) && DEBUG
            if ProcessInfo.processInfo.arguments.contains("-CheckShiftBoard") { opened = true }
            #endif
        }
        .onReceive(clock) { _ in refresh() }
        .onChange(of: phase) { value in if value == .active { refresh() } }
        .sheet(isPresented:$opened) {
            NavigationStack {
                Form {
                    Section(day+" KST") {
                        picker(copy["place"],places,$area)
                        picker(copy["shift"],shifts,$period)
                    }
                    Section {
                        ProgressView(value:Double(checks.count),total:4)
                            .accessibilityLabel(copy["done"])
                        ForEach(tasks.indices,id:\.self) { i in
                            Button {
                                refresh()
                                record = ShiftChecks(ShiftChecks.today(),area,period,record).toggling(i)
                            } label: {
                                HStack(spacing:12) {
                                    Image(systemName:checks.done(i) ? "checkmark.circle.fill":"circle")
                                        .font(.title2)
                                    Text(tasks[i]).foregroundColor(.primary).multilineTextAlignment(.leading)
                                }.frame(maxWidth:.infinity,minHeight:44,alignment:.leading).contentShape(Rectangle())
                            }
                            .accessibilityAddTraits(checks.done(i) ? .isSelected : [])
                        }
                    } header: {
                        Text(copy["done"]+"  "+count)
                    } footer: {
                        Text(copy["note"])
                    }
                    Section {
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
                    }
                }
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
