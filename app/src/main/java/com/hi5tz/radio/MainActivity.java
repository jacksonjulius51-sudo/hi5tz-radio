package com.hi5tz.radio;

import android.app.Activity;
import android.graphics.Color;
import android.os.Bundle;
import android.view.ViewGroup;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

public class MainActivity extends Activity {
    private static final String SITE = "https://hi5tz-radio-website-production.up.railway.app/";
    private WebView webView;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);

        // Restore HI5TZ's blue app chrome.
        final int hi5tzBlue = Color.rgb(7, 84, 168);
        getWindow().setStatusBarColor(hi5tzBlue);
        getWindow().setNavigationBarColor(hi5tzBlue);

        webView = new WebView(this);
        webView.setBackgroundColor(hi5tzBlue);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient());
        setContentView(webView, new ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        if (state == null) {
            webView.loadUrl(SITE);
        } else {
            webView.restoreState(state);
            if (webView.getUrl() == null) webView.loadUrl(SITE);
        }
    }

    @Override protected void onSaveInstanceState(Bundle outState) {
        if (webView != null) webView.saveState(outState);
        super.onSaveInstanceState(outState);
    }

    @Override public void onBackPressed() {
        if (webView != null && webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        if (webView != null) {
            webView.stopLoading();
            webView.destroy();
        }
        super.onDestroy();
    }
}
