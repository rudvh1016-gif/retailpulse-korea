package com.koretaildata.worker;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputFilter;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.browser.customtabs.CustomTabsClient;
import androidx.browser.customtabs.CustomTabsIntent;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.IOException;
import java.io.InputStream;
import java.time.Instant;
import java.util.Scanner;
import java.nio.charset.StandardCharsets;

public final class BriefingActivity extends Activity {
    private static final int BLUE = 0xff075ac9, INK = 0xff14243a, MUTED = 0xff4c6079;
    private static final int PAPER = 0xffffffff, TINT = 0xffedf4ff, PANEL = 0xfff2f5fa;
    private final Handler timer = new Handler(Looper.getMainLooper());
    private final Runnable tick = new Runnable() {
        @Override public void run() {
            if (checks.refresh(Instant.now())) render();
            timer.postDelayed(this, 10000);
        }
    };
    private final CheckBox[] rows = new CheckBox[4];
    private final Button[][] options = new Button[2][3];
    private SharedPreferences prefs;
    private ShiftChecks checks;
    private String language;
    private JSONObject strings;
    private String[] places, shifts;
    private int area, period;
    private TextView status, date;
    private ProgressBar progress;
    private Button reset;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        try (InputStream input = getAssets().open("labels.json");
             Scanner scanner = new Scanner(input, StandardCharsets.UTF_8.name())) {
            JSONObject all = new JSONObject(scanner.useDelimiter("\\A").next());
            language = getResources().getConfiguration().getLocales().get(0).getLanguage();
            if (!all.has(language)) language = "ko";
            strings = all.getJSONObject(language);
        } catch (IOException | JSONException error) {
            throw new IllegalStateException("Missing packaged shift labels", error);
        }
        prefs = getSharedPreferences("shift", MODE_PRIVATE);
        checks = new ShiftChecks(prefs.getString("day",""),prefs.getLong("checks",0));
        checks.refresh(Instant.now());
        area = selection("area");
        period = selection("period");
        places = new String[]{"T1", t("pier"), "T2"};
        shifts = new String[]{t("open"), t("mid"), t("close")};
        buildScreen();
        render();
    }

    private int selection(String key) {
        int value = prefs.getInt(key,0);
        return value >= 0 && value < 3 ? value : 0;
    }

    @Override protected void onResume() { super.onResume(); tick.run(); }
    @Override protected void onPause() { timer.removeCallbacks(tick); super.onPause(); }

    private String t(String key) { return strings.optString(key); }
    private int dp(int n) { return Math.round(n * getResources().getDisplayMetrics().density); }

    private void style(View view, int color, int radius) {
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(radius));
        bg.setColor(color);
        if (view instanceof Button) {
            ColorStateList ripple = ColorStateList.valueOf(color == BLUE ? 0x55ffffff : 0x33075ac9);
            view.setBackground(new RippleDrawable(ripple,bg,null));
        } else {
            view.setBackground(bg);
        }
    }

    private LinearLayout box(LinearLayout parent, boolean horizontal, int top) {
        LinearLayout group = new LinearLayout(this);
        group.setOrientation(horizontal ? LinearLayout.HORIZONTAL : LinearLayout.VERTICAL);
        group.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams layout = new LinearLayout.LayoutParams(-1,-2);
        layout.topMargin = dp(top);
        parent.addView(group, layout);
        return group;
    }

    private LinearLayout buttonGroup(LinearLayout parent, int top) {
        android.content.res.Configuration config = getResources().getConfiguration();
        return box(parent,config.fontScale <= 1.25f && config.screenWidthDp >= 340,top);
    }

    private TextView label(LinearLayout parent, String text, int size, boolean bold) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextSize(size);
        view.setTextColor(bold ? INK : MUTED);
        if (bold) view.setTypeface(Typeface.DEFAULT_BOLD);
        if (Build.VERSION.SDK_INT >= 28 && bold && size >= 17) view.setAccessibilityHeading(true);
        parent.addView(view);
        return view;
    }

    private Button button(LinearLayout parent, String text, boolean primary, View.OnClickListener action) {
        Button view = new Button(this);
        view.setAllCaps(false);
        view.setText(text);
        view.setTextColor(primary ? PAPER : BLUE);
        view.setTextSize(15);
        view.setTypeface(Typeface.DEFAULT_BOLD);
        view.setMinHeight(dp(48));
        view.setMinimumWidth(0);
        view.setPadding(dp(4),dp(8),dp(4),dp(8));
        view.setElevation(0);
        view.setStateListAnimator(null);
        style(view, primary ? BLUE : TINT, 12);
        view.setOnClickListener(action);
        LinearLayout.LayoutParams layout = parent.getOrientation() == LinearLayout.HORIZONTAL
                ? new LinearLayout.LayoutParams(0,-2,1) : new LinearLayout.LayoutParams(-1,-2);
        layout.setMargins(dp(2),dp(2),dp(2),dp(2));
        parent.addView(view,layout);
        return view;
    }

    private void selector(LinearLayout root, int group, String name, String[] items) {
        label(box(root,false,14),name,14,true);
        LinearLayout row = buttonGroup(root,6);
        style(row,PANEL,14);
        for (int i = 0; i < items.length; i++) {
            final int index = i;
            Button option = button(row,items[i],false,v -> {
                if (group == 0) area = index; else period = index;
                render();
            });
            option.setContentDescription(name+" · "+items[i]);
            options[group][i] = option;
        }
    }

    private void buildScreen() {
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(PAPER);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            scroll.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets safe = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                v.setPadding(safe.left,safe.top,safe.right,safe.bottom);
                return insets;
            });
        }
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(18),dp(12),dp(18),dp(24));
        scroll.addView(root);
        LinearLayout head = box(root,true,0);
        ImageView icon = new ImageView(this);
        icon.setImageResource(R.drawable.koretail);
        head.addView(icon,dp(38),dp(38));
        label(head," KORETAIL",19,true);
        date = label(box(root,false,12),"",13,false);
        LinearLayout quick = buttonGroup(root,8);
        button(quick,t("brief"),true,v -> open("/"+language+"?insight=briefing"));
        button(quick,t("airport"),false,v -> open("/"+language+"/airport"));
        label(box(root,false,8),getString(R.string.independent),13,false);
        label(box(root,false,16),t("title"),23,true);
        selector(root,0,t("place"),places);
        selector(root,1,t("shift"),shifts);
        LinearLayout card = box(root,false,16);
        style(card,PANEL,16);
        card.setPadding(dp(14),dp(14),dp(14),dp(6));
        status = label(card,"",15,true);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        progress = new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);
        progress.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        progress.setMax(4);
        progress.setProgressTintList(ColorStateList.valueOf(BLUE));
        card.addView(progress,-1,dp(20));
        for (int i = 0; i < rows.length; i++) {
            final int task = i;
            CheckBox check = new CheckBox(this);
            check.setTextSize(15);
            check.setTextColor(INK);
            check.setMinHeight(dp(48));
            check.setPadding(dp(6),dp(6),0,dp(6));
            check.setButtonTintList(ColorStateList.valueOf(BLUE));
            check.setOnClickListener(v -> {
                checks.refresh(Instant.now());
                checks.toggle(task);
                render();
            });
            card.addView(check,-1,-2);
            rows[i] = check;
        }
        LinearLayout actions = buttonGroup(root,10);
        button(actions,t("share"),true,v -> share());
        reset = button(actions,t("reset"),false,v -> confirmClear());
        label(box(root,false,8),t("note"),13,false);
        label(box(root,false,18),t("live"),17,true);
        LinearLayout links = buttonGroup(root,8);
        button(links,t("home"),false,v -> open("/"+language));
        button(links,t("countries"),false,v -> open("/"+language+"/airport-countries"));
        button(links,t("prep"),false,v -> open("/"+language+"/airport-prepare"));
        LinearLayout footer = buttonGroup(root,6);
        button(footer,t("more"),false,v -> open("/"+language+"/more"));
        button(footer,t("help"),false,v -> open("/support"));
        button(footer,t("privacy"),false,v -> open("/privacy"));
        button(box(root,false,6),getString(R.string.source_title),false,v -> sources());
        setContentView(scroll);
        if (Build.VERSION.SDK_INT >= 30) {
            scroll.post(() -> {
                android.view.WindowInsetsController controller = scroll.getWindowInsetsController();
                if (controller != null) {
                    int light = android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS;
                    controller.setSystemBarsAppearance(light, light);
                }
            });
        }
    }

    private String summary() { return places[area]+" · "+shifts[period]+" · "+t("done")+" "+checks.count()+"/4"; }

    private void render() {
        checks.refresh(Instant.now());
        checks.select(area,period);
        prefs.edit().putInt("area",area).putInt("period",period)
                .putString("day",checks.day()).putLong("checks",checks.checks()).apply();
        for (int group = 0; group < 2; group++) {
            for (int i = 0; i < 3; i++) {
                boolean active = i == (group == 0 ? area : period);
                Button option = options[group][i];
                option.setSelected(active);
                option.setTextColor(active ? BLUE : MUTED);
                style(option,active ? PAPER : PANEL,12);
            }
        }
        date.setText(getString(R.string.shift_date,checks.day()));
        JSONArray tasks = strings.optJSONArray("tasks").optJSONArray(period);
        for (int i = 0; i < rows.length; i++) {
            rows[i].setText(tasks.optString(i));
            rows[i].setChecked(checks.done(i));
        }
        status.setText(summary());
        progress.setProgress(checks.count(),true);
        reset.setEnabled(checks.count() > 0);
        reset.setAlpha(reset.isEnabled() ? 1f : 0.55f);
    }

    private void confirmClear() {
        String day = checks.day();
        new AlertDialog.Builder(this).setMessage(t("confirm")).setNegativeButton(t("cancel"),null)
                .setPositiveButton(t("clear"),(dialog,id) -> {
                    checks.refresh(Instant.now());
                    if (day.equals(checks.day())) checks.clear();
                    render();
                }).show();
    }

    private LinearLayout dialogBody(ScrollView scroll) {
        LinearLayout body = new LinearLayout(this);
        body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(dp(20),dp(10),dp(20),dp(8));
        scroll.addView(body);
        return body;
    }

    private void share() {
        if (checks.refresh(Instant.now())) render();
        String day = checks.day();
        String[] tasks = new String[rows.length];
        for (int i = 0; i < rows.length; i++) tasks[i] = rows[i].getText().toString();
        String scope = summary();
        String notes = getString(R.string.notes);
        ScrollView scroll = new ScrollView(this);
        LinearLayout body = dialogBody(scroll);
        TextView preview = label(body,checks.handover(scope,tasks,t("pending"),t("all"),notes,""),15,true);
        preview.setLineSpacing(dp(3),1);
        preview.setPadding(dp(12),dp(12),dp(12),dp(12));
        style(preview,PANEL,12);
        TextView heading = label(box(body,false,12),notes,15,true);
        EditText memo = new EditText(this);
        memo.setId(View.generateViewId());
        heading.setLabelFor(memo.getId());
        memo.setHint(R.string.memo_hint);
        memo.setTextSize(16);
        memo.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE
                | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        memo.setMinLines(2);
        memo.setMaxLines(5);
        memo.setGravity(Gravity.TOP | Gravity.START);
        memo.setFilters(new InputFilter[]{new InputFilter.LengthFilter(300)});
        memo.setSaveEnabled(false);
        memo.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            memo.setImportantForContentCapture(View.IMPORTANT_FOR_CONTENT_CAPTURE_NO_EXCLUDE_DESCENDANTS);
        }
        memo.setImeOptions(EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
        body.addView(memo,-1,-2);
        label(body,getString(R.string.memo_privacy),13,false);
        AlertDialog dialog = new AlertDialog.Builder(this).setTitle(R.string.preview).setView(scroll)
                .setNegativeButton(t("cancel"),null)
                .setPositiveButton(R.string.send,(d,id) -> {
                    checks.refresh(Instant.now());
                    if (!day.equals(checks.day())) {
                        render();
                        Toast.makeText(this,R.string.new_day,Toast.LENGTH_LONG).show();
                        return;
                    }
                    String text = checks.handover(scope,tasks,t("pending"),t("all"),notes,memo.getText().toString());
                    sendHandover(text);
                }).create();
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        dialog.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN);
        dialog.show();
    }

    private void sendHandover(String text) {
        Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT,text);
        try {
            startActivity(Intent.createChooser(send,t("share")));
        } catch (ActivityNotFoundException | SecurityException error) {
            Toast.makeText(this,t("noShare"),Toast.LENGTH_LONG).show();
        }
    }

    private void sources() {
        ScrollView scroll = new ScrollView(this);
        LinearLayout body = dialogBody(scroll);
        label(body,getString(R.string.source_note),15,false);
        LinearLayout links = box(body,false,12);
        source(links,R.string.source_pax,"15095066");
        source(links,R.string.source_flights,"15140153");
        source(links,R.string.source_t1,"15148225");
        source(links,R.string.source_t2,"15161098");
        new AlertDialog.Builder(this).setTitle(R.string.source_title).setView(scroll)
                .setNegativeButton(t("back"),null).show();
    }

    private void source(LinearLayout links, int name, String id) {
        Uri uri = Uri.parse("https://www.data.go.kr/data/"+id+"/openapi.do");
        button(links,getString(name),false,v -> openLink(uri));
    }

    private void open(String path) {
        Uri location = Uri.parse("https://koretaildata.com"+path);
        if (!path.equals("/support") && !path.equals("/privacy")) {
            location = location.buildUpon().appendQueryParameter("source","staff-app").build();
        }
        openLink(location);
    }

    private void openLink(Uri location) {
        try {
            String provider = CustomTabsClient.getPackageName(this,null);
            if (provider != null) {
                CustomTabsIntent tab = new CustomTabsIntent.Builder().build();
                tab.intent.setPackage(provider);
                tab.launchUrl(this,location);
                return;
            }
        } catch (ActivityNotFoundException | SecurityException error) {
            // The browser may be disabled between lookup and launch. Try another handler.
        }
        try {
            startActivity(new Intent(Intent.ACTION_VIEW,location).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException | SecurityException error) {
            ScrollView scroll = new ScrollView(this);
            TextView url = label(dialogBody(scroll),location.toString(),15,false);
            url.setTextIsSelectable(true);
            new AlertDialog.Builder(this).setTitle(t("browser")).setView(scroll)
                    .setNegativeButton(t("back"),null).show();
        }
    }
}
