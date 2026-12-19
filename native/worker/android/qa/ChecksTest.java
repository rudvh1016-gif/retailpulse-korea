package com.koretaildata.worker;

import java.time.Instant;

public final class ChecksTest {
    public static void main(String[] args) {
        Instant midnight = Instant.parse("2026-12-17T15:00:00Z");
        ShiftChecks lateTap = new ShiftChecks("2026/12/17",1L);
        assert !lateTap.toggleToday(0,midnight);
        assert lateTap.checks() == 0 && lateTap.day().equals("2026/12/18");
        assert lateTap.toggleToday(0,midnight.plusSeconds(1)) && lateTap.done(0);
        String[] areas = {"T1","pier","T2"};
        String[] periods = {"open","mid","close"};
        for (int i = 0; i < 9; i++) {
            lateTap.select(i/3,i%3);
            assert lateTap.staffFragment().equals("staff="+areas[i/3]+"."+periods[i%3]);
        }
        lateTap.select(0,0);
        assert lateTap.previousPending() == 0;
        lateTap.select(0,1);
        assert lateTap.previousPending() == 14; // opening checked only its first task
        lateTap.select(1,1);
        assert lateTap.previousPending() == 0; // a different area has no earlier record
        lateTap.select(0,2);
        assert lateTap.previousPending() == 0; // do not infer missing work from an untouched shift
        lateTap.select(0,0);
        for (int task = 1; task < 4; task++) lateTap.toggle(task);
        lateTap.select(0,1);
        assert lateTap.previousPending() == 0;
        assert lateTap.refresh(midnight.plusSeconds(86400)) && lateTap.previousPending() == 0;
        ShiftChecks checks = new ShiftChecks("",0);
        assert checks.refresh(midnight.minusSeconds(1));
        assert checks.day().equals("2026/12/17");
        for (int i = 0; i < 9; i++) {
            checks.select(i/3,i%3);
            for (int j = 0; j < 4; j++) {
                assert !checks.done(j) && checks.count() == j;
                checks.toggle(j);
            }
        }
        checks = new ShiftChecks(checks.day(),checks.checks());
        checks.select(1,2);
        checks.clear();
        for (int i = 0; i < 9; i++) {
            checks.select(i/3,i%3);
            assert checks.count() == (i == 5 ? 0 : 4);
        }
        assert checks.refresh(midnight) && checks.day().equals("2026/12/18");
        assert checks.checks() == 0 && !checks.refresh(midnight.plusSeconds(1));
        String[] items = {"A","B","C","D"};
        checks.select(2,2);
        checks.toggle(1);
        long before = checks.checks();
        String preview = checks.handover("T2 close",items,"Remaining","Ready","Notes","");
        assert preview.equals("[KORETAIL] 2026/12/18 KST\nT2 close\n\nRemaining\n• A\n• C\n• D");
        String text = checks.handover("T2 close",items,"Remaining","Ready","Notes"," Shelf check \n");
        assert text.equals(preview+"\n\nNotes\nShelf check");
        assert checks.checks() == before;
        String emoji = "🛬";
        assert ShiftChecks.noteLength(emoji) == 1;
        assert ShiftChecks.noteLength("인계"+emoji+"!") == 4;
        assert ShiftChecks.noteLength(new String(new char[300])) == ShiftChecks.NOTE_LIMIT;
        assert ShiftChecks.noteLength(new String(new char[301])) > ShiftChecks.NOTE_LIMIT;
        checks.toggle(0);
        checks.toggle(2);
        checks.toggle(3);
        assert checks.handover("T2 close",items,"Remaining","Ready","Notes","  ")
                .equals("[KORETAIL] 2026/12/18 KST\nT2 close\n\nReady");
        System.out.println("Area, shift, restart, reset, handover and midnight passed");
    }
}
