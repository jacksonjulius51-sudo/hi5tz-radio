package com.hi5tz.radio;

import android.Manifest;
import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.content.ActivityNotFoundException;
import android.app.PictureInPictureParams;
import android.content.res.Configuration;
import android.speech.RecognizerIntent;
import android.util.Rational;
import android.graphics.Color;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.media3.common.Player;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionToken;
import com.google.common.util.concurrent.ListenableFuture;

public class MainActivity extends Activity {
    private WebView webView;
    private MediaController mediaController;
    private ListenableFuture<MediaController> controllerFuture;
    private static final int MIC_PERMISSION_REQUEST = 5107;
    private String pendingMicCallback;
    private static final int VOICE_SEARCH_REQUEST = 5108;
    private boolean pipPlaybackActive = false;
    private static final String SITE = "https://hi5tz-radio-website-production.up.railway.app/";

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.rgb(6,26,57));
        getWindow().setNavigationBarColor(Color.rgb(6,26,57));
        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(6,26,57));
        webView.getSettings().setJavaScriptEnabled(true);
        webView.getSettings().setDomStorageEnabled(true);
        webView.getSettings().setMediaPlaybackRequiresUserGesture(true);
        webView.addJavascriptInterface(new RadioBridge(), "HI5TZNative");
        webView.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> {
                    boolean trustedOrigin = request.getOrigin() != null
                            && "hi5tz-radio-website-production.up.railway.app".equals(request.getOrigin().getHost());
                    boolean hasMicPermission = checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                            == PackageManager.PERMISSION_GRANTED;
                    if (trustedOrigin && hasMicPermission) {
                        request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                    } else {
                        request.deny();
                    }
                });
            }
        });
        webView.setWebViewClient(new WebViewClient());
        setContentView(webView);
        webView.loadUrl(SITE);
        connectToPlaybackSession();
    }

    private final class RadioBridge {
        @JavascriptInterface public void play(String url) {
            if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) return;
            Intent intent = new Intent(MainActivity.this, PlaybackService.class)
                    .setAction(PlaybackService.ACTION_PLAY_URL)
                    .putExtra(PlaybackService.EXTRA_URL, url);
            if (android.os.Build.VERSION.SDK_INT >= 26) startForegroundService(intent);
            else startService(intent);
        }
        @JavascriptInterface public void requestMicrophonePermission(String callbackName) {
            if (callbackName == null || !callbackName.matches("[A-Za-z0-9_$]{1,100}")) return;
            runOnUiThread(() -> {
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    notifyMicPermission(callbackName, true);
                } else {
                    pendingMicCallback = callbackName;
                    requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, MIC_PERMISSION_REQUEST);
                }
            });
        }
        @JavascriptInterface public void pause() {
            Intent intent = new Intent(MainActivity.this, PlaybackService.class).setAction(PlaybackService.ACTION_PAUSE);
            startService(intent);
        }
        @JavascriptInterface public void setPipPlaybackActive(boolean active) { pipPlaybackActive = active; }
        @JavascriptInterface public void requestPictureInPicture() { runOnUiThread(() -> enterPlaybackPip()); }
        @JavascriptInterface public void openCastSettings() {
            runOnUiThread(() -> {
                try { startActivity(new Intent("android.settings.CAST_SETTINGS")); }
                catch (ActivityNotFoundException ex) {
                    if (webView != null) webView.evaluateJavascript("window.hi5tzNativeCastError && window.hi5tzNativeCastError()", null);
                }
            });
        }
        @JavascriptInterface public void startVoiceSearch(String languageTag) {
            runOnUiThread(() -> {
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                    pendingMicCallback = null;
                    requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, MIC_PERMISSION_REQUEST);
                    if (webView != null) webView.evaluateJavascript("window.hi5tzNativeVoiceError && window.hi5tzNativeVoiceError()", null);
                    return;
                }
                try {
                    Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                    intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                    intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, languageTag == null ? "en-US" : languageTag);
                    intent.putExtra(RecognizerIntent.EXTRA_PROMPT, "Search HI5TZ TV channels");
                    startActivityForResult(intent, VOICE_SEARCH_REQUEST);
                } catch (ActivityNotFoundException ex) {
                    if (webView != null) webView.evaluateJavascript("window.hi5tzNativeVoiceError && window.hi5tzNativeVoiceError()", null);
                }
            });
        }
    }

    private void notifyMicPermission(String callbackName, boolean granted) {
        if (webView == null) return;
        webView.evaluateJavascript("window['" + callbackName + "'] && window['" + callbackName + "'](" + granted + ")", null);
    }

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == MIC_PERMISSION_REQUEST && pendingMicCallback != null) {
            boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            String callback = pendingMicCallback;
            pendingMicCallback = null;
            notifyMicPermission(callback, granted);
        }
    }

    private void enterPlaybackPip() {
        if (android.os.Build.VERSION.SDK_INT >= 26 && pipPlaybackActive && !isInPictureInPictureMode()) {
            try {
                PictureInPictureParams params = new PictureInPictureParams.Builder().setAspectRatio(new Rational(16, 9)).build();
                enterPictureInPictureMode(params);
            } catch (IllegalStateException ignored) { }
        }
    }

    @Override public void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (pipPlaybackActive) enterPlaybackPip();
    }

    @Override public void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == VOICE_SEARCH_REQUEST && webView != null) {
            if (resultCode == RESULT_OK && data != null) {
                java.util.ArrayList<String> results = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
                if (results != null && !results.isEmpty()) {
                    String quoted = org.json.JSONObject.quote(results.get(0));
                    webView.evaluateJavascript("window.hi5tzNativeVoiceResult && window.hi5tzNativeVoiceResult(" + quoted + ")", null);
                    return;
                }
            }
            webView.evaluateJavascript("window.hi5tzNativeVoiceError && window.hi5tzNativeVoiceError()", null);
        }
    }

    @Override public void onPictureInPictureModeChanged(boolean isInPictureInPictureMode, Configuration newConfig) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig);
        if (webView != null) webView.evaluateJavascript("document.body.classList.toggle('hi5tz-native-pip', " + isInPictureInPictureMode + ")", null);
    }

    private void connectToPlaybackSession() {
        if (controllerFuture != null || mediaController != null) return;
        SessionToken token = new SessionToken(this, new ComponentName(this, PlaybackService.class));
        controllerFuture = new MediaController.Builder(this, token).buildAsync();
        controllerFuture.addListener(() -> {
            try {
                mediaController = controllerFuture.get();
                mediaController.addListener(new Player.Listener() {
                    @Override public void onIsPlayingChanged(boolean playing) {
                        if (webView != null) webView.evaluateJavascript(
                            "window.HI5TZNativePlaybackChanged && window.HI5TZNativePlaybackChanged(" + playing + ")", null);
                    }
                    @Override public void onPlaybackStateChanged(int state) {
                        if (state == Player.STATE_READY && mediaController != null && mediaController.isPlaying() && webView != null)
                            webView.evaluateJavascript("window.HI5TZNativePlaybackChanged && window.HI5TZNativePlaybackChanged(true)", null);
                    }
                });
            } catch (Exception ignored) { controllerFuture = null; }
        }, getMainExecutor());
    }

    @Override public void onBackPressed() {
        if (webView != null && webView.canGoBack()) webView.goBack(); else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        if (webView != null) { webView.removeJavascriptInterface("HI5TZNative"); webView.destroy(); }
        if (controllerFuture != null) MediaController.releaseFuture(controllerFuture);
        mediaController = null;
        super.onDestroy();
    }
}
