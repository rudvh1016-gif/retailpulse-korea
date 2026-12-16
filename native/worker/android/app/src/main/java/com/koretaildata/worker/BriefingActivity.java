package com.koretaildata.worker;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.widget.Button;

import androidx.browser.customtabs.CustomTabsClient;
import androidx.browser.customtabs.CustomTabsIntent;
import androidx.browser.customtabs.CustomTabsServiceConnection;
import androidx.browser.customtabs.CustomTabsSession;
import androidx.browser.trusted.TrustedWebActivityIntentBuilder;

/** The browser renders the production mobile site, including its navigation and browser APIs. */
public final class BriefingActivity extends Activity {
    private static final Uri HOME = Uri.parse("https://koretaildata.com/ko");
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable fallback = () -> open(null);
    private boolean launched;
    private boolean bound;
    private final CustomTabsServiceConnection connection = new CustomTabsServiceConnection() {
        @Override public void onCustomTabsServiceConnected(ComponentName name, CustomTabsClient client) {
            if (!isFinishing() && !isDestroyed()) open(client.newSession(null));
        }
        @Override public void onServiceDisconnected(ComponentName name) {
            if (!launched && !isFinishing() && !isDestroyed()) open(null);
        }
    };

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        String browser = CustomTabsClient.getPackageName(this, null);
        if (browser != null) bound = CustomTabsClient.bindCustomTabsService(this, browser, connection);
        if (bound) handler.postDelayed(fallback, 2000);
        else open(null);
    }

    private void open(CustomTabsSession session) {
        if (launched) return;
        launched = true;
        handler.removeCallbacks(fallback);
        try {
            if (session != null) {
                new TrustedWebActivityIntentBuilder(HOME).build(session).launchTrustedWebActivity(this);
            } else {
                new CustomTabsIntent.Builder().build().launchUrl(this, HOME);
            }
            finish();
        } catch (ActivityNotFoundException error) {
            Button retry = new Button(this);
            retry.setText("브라우저를 설치하거나 사용 설정한 뒤 다시 열기");
            retry.setOnClickListener(v -> { launched = false; open(null); });
            setContentView(retry);
        }
    }

    @Override protected void onDestroy() {
        handler.removeCallbacks(fallback);
        if (bound) unbindService(connection);
        super.onDestroy();
    }
}
