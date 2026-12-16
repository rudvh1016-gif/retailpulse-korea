package com.koretaildata.worker;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Button;

import androidx.browser.customtabs.CustomTabsClient;
import androidx.browser.customtabs.CustomTabsIntent;

/** Open the live mobile site in a browser tab attached to the app's launch flow. */
public final class BriefingActivity extends Activity {
    private static final Uri HOME = Uri.parse("https://koretaildata.com/ko");

    @Override protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        openSite();
    }

    private void openSite() {
        CustomTabsIntent tab = new CustomTabsIntent.Builder().build();
        String provider = CustomTabsClient.getPackageName(this, null);
        if (provider != null) tab.intent.setPackage(provider);
        try {
            tab.launchUrl(this, HOME);
            finish();
        } catch (ActivityNotFoundException error) {
            Button retry = new Button(this);
            retry.setText("브라우저를 설치하거나 사용 설정한 뒤 다시 열기");
            retry.setOnClickListener(v -> openSite());
            setContentView(retry);
        }
    }
}
