package com.koretaildata.worker;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.*;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Collections;

public final class BriefingActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START = "https://" + HOST + "/worker-preview/live.html";
    private static final String GUIDE = "https://" + HOST + "/worker-preview/service-guide.html";
    private WebView web;

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags
                & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        web = new WebView(this);
        setContentView(web);
        web.setOnApplyWindowInsetsListener((v,insets) -> {
            v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String page = uri.toString().split("#",2)[0];
                if (page.equals(START) || page.equals(GUIDE) || page.equals("https://" + HOST + "/worker-preview/privacy.html")) return false;
                if (("https://" + HOST + "/worker-preview/share-intro").equals(uri.toString())
                        && request.isForMainFrame() && request.hasGesture()
                        && START.equals(String.valueOf(view.getUrl()).split("#", 2)[0])) {
                    Intent share = new Intent(Intent.ACTION_SEND).setType("text/plain")
                            .putExtra(Intent.EXTRA_TEXT, "https://koretaildata.com/service-guide.html");
                    try { startActivity(Intent.createChooser(share, "서비스 소개 공유")); }
                    catch (ActivityNotFoundException ignored) {
                        android.widget.Toast.makeText(BriefingActivity.this, "공유할 앱을 찾을 수 없어요",
                                android.widget.Toast.LENGTH_SHORT).show();
                    }
                    return true;
                }
                if ("https".equals(uri.getScheme()) && !HOST.equals(uri.getHost()) && request.isForMainFrame()) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW,uri)); } catch (ActivityNotFoundException ignored) {}
                }
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (!"GET".equals(request.getMethod()) || !"https".equals(uri.getScheme()) || !HOST.equals(uri.getHost())) return unavailable();
                String path = uri.getPath();
                if (path == null || path.contains("..") || path.contains("\\")) return unavailable();
                try {
                    boolean dated = path.equals("/api/live/summary") || path.equals("/api/live/flights");
                    if (dated || path.equals("/api/live/duty-free-exchange") || path.equals("/api/live/airport-passenger-stats")) {
                        String date = uri.getQueryParameter("date");
                        if (dated && (date == null || !date.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}"))) return unavailable();
                        HttpURLConnection api = (HttpURLConnection) new URL("https://koretaildata.com" + path + (dated ? "?date=" + date : "")).openConnection();
                        api.setUseCaches(false);
                        api.setConnectTimeout(10000);
                        api.setReadTimeout(15000);
                        api.setInstanceFollowRedirects(false);
                        api.setRequestProperty("Accept", "application/json");
                        if (api.getResponseCode() != 200) { api.disconnect(); return unavailable(); }
                        return new WebResourceResponse("application/json", "UTF-8", api.getInputStream());
                    }
                    String mime = path.endsWith(".html") ? "text/html" : path.endsWith(".js") ? "text/javascript" :
                            path.endsWith(".css") ? "text/css" : path.endsWith(".woff2") ? "font/woff2" :
                            path.endsWith(".webp") ? "image/webp" : path.endsWith(".svg") ? "image/svg+xml" : "text/plain";
                    InputStream file = getAssets().open(path.substring(1));
                    return new WebResourceResponse(mime, (path.endsWith(".woff2") || path.endsWith(".webp")) ? null : "UTF-8", file);
                } catch (Exception error) { return unavailable(); }
            }
        });
        if (android.os.Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }
        web.loadUrl(START);
    }
    private static WebResourceResponse unavailable() {
        return new WebResourceResponse("text/plain","UTF-8",503,"Unavailable", Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
    }
    @Override public void onBackPressed() {
        handleBack();
    }
    private void handleBack() {
        String back = "(function(){const d=document.querySelector('dialog[open]');"
                + "if(d){d.close();return true;}"
                + "if(location.pathname.endsWith('/live.html') && location.hash && "
                + "location.hash!=='#work' && history.length>1){history.back();return true;}"
                + "return false;})()";
        web.evaluateJavascript(back, closed -> {
            if ("true".equals(closed)) return;
            if (web.canGoBack()) web.goBack(); else finish();
        });
    }
}
