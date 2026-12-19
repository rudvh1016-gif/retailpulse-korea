package com.koretaildata.worker;

import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

final class ShiftChecks {
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("uuuu/MM/dd", Locale.ROOT)
            .withZone(ZoneId.of("Asia/Seoul"));
    static final int NOTE_LIMIT = 300;
    private static final String[] AREAS = {"T1","pier","T2"};
    private static final String[] PERIODS = {"open","mid","close"};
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

    // A tap on yesterday's rendered list must not modify the new day.
    boolean toggleToday(int task, Instant time) {
        if (refresh(time)) return false;
        toggle(task);
        return true;
    }

    String staffFragment() {
        int slot = offset / 4;
        return "staff="+AREAS[slot/3]+"."+PERIODS[slot%3];
    }

    // Only report the previous shift when this device has a same-day mark in that area.
    int previousPending() {
        if (offset % 12 == 0) return 0;
        int earlier = (int)((mask >>> (offset - 4)) & 15L);
        return earlier == 0 ? 0 : earlier ^ 15;
    }

    static int noteLength(String note) {
        return note.codePointCount(0,note.length());
    }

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
