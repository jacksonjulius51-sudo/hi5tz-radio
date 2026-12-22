package com.hi5tz.radio;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.view.Gravity;
import android.view.ViewGroup;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

public class MainActivity extends Activity {
    private WebView webView;
    private TextView status;
    private Button playButton;
    private boolean playing = false;
    private static final String SITE = "https://hi5tz-radio-website-production.up.railway.app/";

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.rgb(6,26,57));
        getWindow().setNavigationBarColor(Color.rgb(6,26,57));
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.rgb(6,26,57));

        webView = new WebView(this);
        webView.getSettings().setJavaScriptEnabled(true);
        webView.getSettings().setDomStorageEnabled(true);
        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient());
        root.addView(webView, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));

        LinearLayout controls = new LinearLayout(this);
        controls.setGravity(Gravity.CENTER_VERTICAL);
        controls.setPadding(18, 12, 18, 12);
        controls.setBackgroundColor(Color.rgb(6,26,57));
        status = new TextView(this);
        status.setTextColor(Color.WHITE);
        status.setText("HI5TZ Radio — Ready");
        controls.addView(status, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        playButton = new Button(this);
        playButton.setText("PLAY RADIO");
        controls.addView(playButton);
        root.addView(controls, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        setContentView(root);

        playButton.setOnClickListener(v -> {
            if (playing) {
                Intent pause = new Intent(this, PlaybackService.class).setAction(PlaybackService.ACTION_PAUSE);
                startService(pause);
                playing = false;
                playButton.setText("PLAY RADIO");
                status.setText("Radio paused");
                return;
            }
            status.setText("Connecting to HI5TZ Radio…");
            webView.evaluateJavascript("(function(){var a=document.querySelector('#audio');return a&&a.src?a.src:''})()", value -> {
                String url = value == null ? "" : value.replace("\\\"","").replace("\\\\","\\");
                if (url.startsWith("https://") || url.startsWith("http://")) {
                    Intent play = new Intent(this, PlaybackService.class).setAction(PlaybackService.ACTION_PLAY_URL);
                    play.putExtra(PlaybackService.EXTRA_URL, url);
                    if (android.os.Build.VERSION.SDK_INT >= 26) startForegroundService(play); else startService(play);
                    playing = true;
                    playButton.setText("PAUSE");
                    status.setText("Playing — background audio enabled");
                } else {
                    status.setText("Stream not ready. Refresh the page, then try again.");
                }
            });
        });

        webView.loadUrl(SITE);
    }

    @Override public void onBackPressed() {
        if (webView != null && webView.canGoBack()) webView.goBack(); else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        if (webView != null) webView.destroy();
        super.onDestroy();
    }
}
