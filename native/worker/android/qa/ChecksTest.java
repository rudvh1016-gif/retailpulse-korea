package com.koretaildata.worker;

import java.time.Instant;

public final class ChecksTest {
    public static void main(String[] args) {
        Instant midnight = Instant.parse("2026-12-17T15:00:00Z");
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
        checks.toggle(0);
        checks.toggle(2);
        checks.toggle(3);
        assert checks.handover("T2 close",items,"Remaining","Ready","Notes","  ")
                .equals("[KORETAIL] 2026/12/18 KST\nT2 close\n\nReady");
        System.out.println("Area, shift, restart, reset, handover and midnight passed");
    }
}
