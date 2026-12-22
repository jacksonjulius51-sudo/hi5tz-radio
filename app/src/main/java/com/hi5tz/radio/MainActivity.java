package com.hi5tz.radio;

import android.app.Activity;
import android.content.ComponentName;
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
import org.json.JSONTokener;

import androidx.media3.common.Player;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionToken;
import com.google.common.util.concurrent.ListenableFuture;

public class MainActivity extends Activity {
    private WebView webView;
    private TextView status;
    private Button playButton;
    private MediaController mediaController;
    private ListenableFuture<MediaController> controllerFuture;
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
        webView.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView view, String url) {
                view.evaluateJavascript("(function(){var s=document.createElement('style');s.textContent='#play,#audio,.volume-control{display:none!important}';document.head.appendChild(s)})()", null);
            }
        });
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

        playButton.setOnClickListener(v -> togglePlayback());
        webView.loadUrl(SITE);
        connectToPlaybackSession();
    }

    private void connectToPlaybackSession() {
        if (controllerFuture != null || mediaController != null) return;
        SessionToken token = new SessionToken(this, new ComponentName(this, PlaybackService.class));
        controllerFuture = new MediaController.Builder(this, token).buildAsync();
        controllerFuture.addListener(() -> {
            try {
                mediaController = controllerFuture.get();
                mediaController.addListener(new Player.Listener() {
                    @Override public void onIsPlayingChanged(boolean isPlaying) {
                        syncPlaybackUi();
                    }
                    @Override public void onPlaybackStateChanged(int playbackState) {
                        syncPlaybackUi();
                    }
                    @Override public void onPlayWhenReadyChanged(boolean playWhenReady, int reason) {
                        syncPlaybackUi();
                    }
                });
                syncPlaybackUi();
            } catch (Exception e) {
                status.setText("Radio controls are reconnecting. Tap PLAY RADIO to retry.");
                controllerFuture = null;
            }
        }, getMainExecutor());
    }

    private void togglePlayback() {
        if (mediaController != null && mediaController.getCurrentMediaItem() != null) {
            if (mediaController.getPlayWhenReady()) {
                mediaController.pause();
            } else {
                mediaController.play();
            }
            return;
        }

        status.setText("Connecting to HI5TZ Radio…");
        String script = "(async function(){var a=document.querySelector('#audio');if(a&&a.src)return a.src;try{var s=await fetch('/api/status',{cache:'no-store'}).then(r=>r.json());return s.liveStreamUrl||''}catch(e){return ''}})()";
        webView.evaluateJavascript(script, value -> {
            try {
                Object parsed = new JSONTokener(value == null ? "\"\"" : value).nextValue();
                String url = parsed instanceof String ? (String) parsed : "";
                if (url.startsWith("https://") || url.startsWith("http://")) {
                    Intent play = new Intent(this, PlaybackService.class).setAction(PlaybackService.ACTION_PLAY_URL);
                    play.putExtra(PlaybackService.EXTRA_URL, url);
                    if (android.os.Build.VERSION.SDK_INT >= 26) startForegroundService(play); else startService(play);
                    status.setText("Connecting to live broadcast…");
                    connectToPlaybackSession();
                } else {
                    status.setText("Live stream is not available. Try again shortly.");
                }
            } catch (Exception e) {
                status.setText("Could not read the live stream address. Please retry.");
            }
        });
    }

    private void syncPlaybackUi() {
        if (mediaController == null) return;
        boolean playRequested = mediaController.getPlayWhenReady();
        boolean actuallyPlaying = mediaController.isPlaying();
        playButton.setText(playRequested ? "PAUSE" : "PLAY RADIO");
        if (actuallyPlaying) {
            status.setText("HI5TZ Radio — Live Radio");
        } else if (playRequested) {
            status.setText("Connecting to live broadcast…");
        } else if (mediaController.getCurrentMediaItem() != null) {
            status.setText("Radio paused");
        } else {
            status.setText("HI5TZ Radio — Ready");
        }
    }

    @Override public void onBackPressed() {
        if (webView != null && webView.canGoBack()) webView.goBack(); else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        if (webView != null) webView.destroy();
        if (controllerFuture != null) {
            MediaController.releaseFuture(controllerFuture);
            controllerFuture = null;
            mediaController = null;
        }
        super.onDestroy();
    }
}