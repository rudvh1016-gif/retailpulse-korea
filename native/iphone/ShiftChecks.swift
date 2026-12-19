import Foundation

// One dated mask, four checks for each of nine area/shift pairs.
struct ShiftChecks {
    let day: String
    let area, period: Int
    private let mask: Int
    private var offset: Int { (area * 3 + period) * 4 }

    init(_ date: String, _ area: Int, _ period: Int, _ record: String) {
        self.day = date
        self.area = (0..<3).contains(area) ? area : 0
        self.period = (0..<3).contains(period) ? period : 0
        let parts = record.split(separator:"|",omittingEmptySubsequences:false)
        // Never present a malformed or out-of-range persisted mask as completed work.
        if parts.count == 2, parts[0] == date, let raw = Int(parts[1]), raw >= 0, raw < (1 << 36) {
            mask = raw
        } else { mask = 0 }
    }
    static let memoLimit = 300
    static func memoRemaining(_ text: String) -> Int { memoLimit - text.count }

    static func clearSettings(in defaults: UserDefaults) {
        for key in ["shift.area","shift.period","shift.checks"] { defaults.removeObject(forKey:key) }
    }

    static func untilMidnight(_ date: Date = Date()) -> TimeInterval {
        var calendar = Calendar(identifier:.gregorian)
        calendar.timeZone = TimeZone(identifier:"Asia/Seoul")!
        return calendar.dateInterval(of:.day,for:date)?.end.timeIntervalSince(date) ?? 10
    }
    static func today(_ date: Date = Date()) -> String {
        var calendar = Calendar(identifier:.gregorian)
        calendar.timeZone = TimeZone(identifier:"Asia/Seoul")!
        let parts = calendar.dateComponents([.year,.month,.day], from:date)
        return String(format:"%04d/%02d/%02d",parts.year!,parts.month!,parts.day!)
    }
    var count: Int { ((mask >> offset) & 15).nonzeroBitCount }
    func done(_ index:Int) -> Bool { mask & (1 << (offset+index)) != 0 }
    func toggling(_ index:Int) -> String { day+"|"+String(mask ^ (1 << (offset+index))) }
    func resetting() -> String { day+"|"+String(mask & ~(15 << offset)) }
}
