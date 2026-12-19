package com.koretaildata.worker;

import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

final class ShiftChecks {
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("uuuu/MM/dd", Locale.ROOT)
            .withZone(ZoneId.of("Asia/Seoul"));
    private long mask;
    private String date;
    private int offset;

    ShiftChecks(String date, long mask) {
        this.date = date;
        this.mask = mask;
    }

    boolean refresh(Instant time) {
        String today = DAY.format(time);
        if (today.equals(date)) return false;
        date = today;
        mask = 0;
        return true;
    }

    void select(int area, int period) { offset = (area * 3 + period) * 4; }
    String day() { return date; }
    long checks() { return mask; }
    int count() { return Long.bitCount((mask >>> offset) & 15L); }
    boolean done(int i) { return (mask & (1L << (offset + i))) != 0; }
    void toggle(int i) { mask ^= 1L << (offset + i); }
    void clear() { mask &= ~(15L << offset); }

    String handover(String scope, String[] tasks, String pending, String complete, String notes, String input) {
        StringBuilder out = new StringBuilder("[KORETAIL] ").append(date).append(" KST\n")
                .append(scope).append("\n\n").append(count() == tasks.length ? complete : pending);
        for (int i = 0; i < tasks.length; i++) {
            if (!done(i)) out.append("\n• ").append(tasks[i]);
        }
        String memo = input.trim();
        if (!memo.isEmpty()) out.append("\n\n").append(notes).append('\n').append(memo);
        return out.toString();
    }
}
