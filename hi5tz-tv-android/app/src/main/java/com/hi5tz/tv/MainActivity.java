package com.hi5tz.tv;

import android.app.Activity;
import android.Manifest;
import android.content.Intent;
import android.content.ActivityNotFoundException;
import android.content.pm.PackageManager;
import android.speech.RecognizerIntent;
import android.app.PictureInPictureParams;
import android.content.pm.ApplicationInfo;
import android.content.res.Configuration;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Build;
import android.util.Rational;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Button;
import org.json.JSONObject;
import java.util.ArrayList;
import android.webkit.CookieManager;
import android.webkit.ConsoleMessage;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.JavascriptInterface;
import android.webkit.WebViewClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceError;

public class MainActivity extends Activity {
    private static final String TV_URL = "https://hi5tz-radio-website-production.up.railway.app/tv-app/";
    private WebView webView;
    private FrameLayout appRoot;
    private View splashView;
    private View loadErrorView;
    private boolean pageLoaded = false;
    private final Handler startupHandler = new Handler(Looper.getMainLooper());
    private static final int VOICE_REQUEST_CODE = 4102;
    private static final int AUDIO_PERMISSION_REQUEST_CODE = 4103;
    private String pendingVoiceLanguage = "en-US";
    private int smokePolls = 0;
    private int smokeChannelAttempts = 0;
    private int smokePlaybackPolls = 0;
    private int smokePlaybackSuccesses = 0;
    private int smokeHdSuccesses = 0;
    private boolean smokePlaybackStarted = false;
    private volatile boolean pipPlaybackActive = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // Keep playback active without hiding Android's status and navigation bars.
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        applyTvFullscreen();

        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(7, 23, 43));
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase();
                boolean appHost = "hi5tz-radio-website-production.up.railway.app".equals(host);
                boolean youtubeHost = host.equals("youtube.com") || host.endsWith(".youtube.com") ||
                    host.equals("youtube-nocookie.com") || host.endsWith(".youtube-nocookie.com");
                if ("https".equalsIgnoreCase(uri.getScheme()) && (appHost || youtubeHost)) {
                    return false;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (ActivityNotFoundException ignored) {
                    Log.w("HI5TZ_TV_NAV", "No browser available for " + uri);
                }
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                super.onPageStarted(view, url, favicon);
                pageLoaded = false;
                clearLoadError();
                Log.i("HI5TZ_TV_WEB", "PAGE_STARTED:" + url);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                pageLoaded = true;
                Log.i("HI5TZ_TV_SMOKE", "PAGE_FINISHED:" + url);
                hideSplashScreen();
                clearLoadError();
                smokePolls = 0;
                pollCatalogue();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                super.onReceivedError(view, request, error);
                if (request != null && request.isForMainFrame()) {
                    String detail = error == null ? "Unable to load the HI5TZ TV website." :
                        error.getDescription().toString();
                    Log.e("HI5TZ_TV_WEB", "MAIN_FRAME_LOAD_ERROR:" + detail);
                    showLoadError("Connection problem", detail);
                }
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request,
                                            android.webkit.WebResourceResponse response) {
                super.onReceivedHttpError(view, request, response);
                if (request != null && request.isForMainFrame() && response != null) {
                    Log.e("HI5TZ_TV_WEB", "MAIN_FRAME_HTTP_ERROR:" + response.getStatusCode());
                    showLoadError("Website unavailable",
                        "HI5TZ TV returned an HTTP " + response.getStatusCode() + " response.");
                }
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage message) {
                Log.i("HI5TZ_TV_WEB", message.message() + " @" + message.sourceId() + ":" + message.lineNumber());
                return true;
            }
        });

        WebSettings settings = webView.getSettings();
        settings.setUserAgentString(settings.getUserAgentString() + " HI5TZTVApp/1.0");
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setBuiltInZoomControls(false);
        settings.setSupportZoom(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        webView.addJavascriptInterface(new NativeBridge(), "HI5TZNative");
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);

        appRoot = new FrameLayout(this);
        appRoot.setBackgroundColor(Color.rgb(7, 23, 43));
        appRoot.addView(webView, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT
        ));
        splashView = createSplashScreen();
        appRoot.addView(splashView, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT
        ));
        setContentView(appRoot);
        startupHandler.postDelayed(() -> {
            if (!pageLoaded && loadErrorView == null) {
                Log.e("HI5TZ_TV_WEB", "STARTUP_TIMEOUT:TV page did not finish loading within 25 seconds");
                showLoadError("HI5TZ TV is taking too long",
                    "Check your internet connection, then tap Retry. The app will keep your place and try again.");
            }
        }, 25000);
        if (savedInstanceState == null) {
            Log.i("HI5TZ_TV_WEB", "LOADING_TV_URL:" + TV_URL);
            webView.loadUrl(TV_URL);
        } else {
            webView.restoreState(savedInstanceState);
        }
        webView.requestFocus(View.FOCUS_DOWN);
    }



    // Android speech recognition makes Voice Search available inside WebView,
    // where the browser SpeechRecognition API is not consistently exposed.
    private final class NativeBridge {
        @JavascriptInterface
        public void startVoiceSearch(String language) {
            runOnUiThread(() -> startNativeVoiceSearch(language));
        }

        @JavascriptInterface
        public void setPipPlaybackActive(boolean active) {
            runOnUiThread(() -> {
                pipPlaybackActive = active;
                updatePictureInPictureParams(active);
            });
        }

        @JavascriptInterface
        public void requestPictureInPicture() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || isFinishing()) {
                    Log.w("HI5TZ_TV_PIP", "Manual PiP is not supported on this Android version");
                    return;
                }
                webView.evaluateJavascript("(function(){var v=document.querySelector('#video')||document.querySelector('video');return window.hi5tzYoutubeState===1||!!(v&&!v.paused&&!v.ended);})()", value -> {
                    if ("true".equals(value)) enterPipNow();
                    else Log.w("HI5TZ_TV_PIP", "Start a live channel before opening the mini player");
                });
            });
        }

        @JavascriptInterface
        public void openCastSettings() {
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent("android.settings.CAST_SETTINGS"));
                } catch (ActivityNotFoundException error) {
                    Log.w("HI5TZ_TV_CAST", "System Cast settings are unavailable", error);
                    if (webView != null) webView.evaluateJavascript(
                        "if(window.hi5tzNativeCastError)window.hi5tzNativeCastError();", null
                    );
                }
            });
        }

        @JavascriptInterface
        public boolean openNativePlayer(String streamUrl, String channelTitle, String channelListJson,
                                        boolean restoreLastChannel) {
            Uri uri = Uri.parse(streamUrl == null ? "" : streamUrl);
            if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null) return false;
            runOnUiThread(() -> {
                Intent intent = new Intent(MainActivity.this, NativeVlcActivity.class);
                intent.putExtra(NativeVlcActivity.EXTRA_STREAM_URL, uri.toString());
                intent.putExtra(NativeVlcActivity.EXTRA_CHANNEL_TITLE,
                    channelTitle == null ? "HI5TZ TV" : channelTitle);
                intent.putExtra(NativeVlcActivity.EXTRA_CHANNEL_LIST_JSON,
                    channelListJson == null ? "{}" : channelListJson);
                intent.putExtra(NativeVlcActivity.EXTRA_RESTORE_LAST_CHANNEL, restoreLastChannel);
                startActivity(intent);
            });
            return true;
        }
    }

    private void startNativeVoiceSearch(String language) {
        pendingVoiceLanguage = (language == null || language.trim().isEmpty()) ? "en-US" : language;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M &&
            checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, AUDIO_PERMISSION_REQUEST_CODE);
            return;
        }
        launchVoiceRecognition();
    }

    private void launchVoiceRecognition() {
        try {
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, pendingVoiceLanguage);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, pendingVoiceLanguage);
            intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
            intent.putExtra(RecognizerIntent.EXTRA_PROMPT, "Speak a channel name");
            startActivityForResult(intent, VOICE_REQUEST_CODE);
        } catch (ActivityNotFoundException error) {
            sendVoiceError();
        }
    }

    private void sendVoiceError() {
        if (webView != null) webView.evaluateJavascript(
            "if(window.hi5tzNativeVoiceError)window.hi5tzNativeVoiceError();", null
        );
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == AUDIO_PERMISSION_REQUEST_CODE) {
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                launchVoiceRecognition();
            } else {
                sendVoiceError();
            }
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != VOICE_REQUEST_CODE) return;
        if (resultCode == RESULT_OK && data != null) {
            ArrayList<String> matches = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            if (matches != null && !matches.isEmpty() && webView != null) {
                webView.evaluateJavascript(
                    "if(window.hi5tzNativeVoiceResult)window.hi5tzNativeVoiceResult(" +
                    JSONObject.quote(matches.get(0)) + ");", null
                );
                return;
            }
        }
        sendVoiceError();
    }

    // Branded native launch screen using the exact official HI5TZ TV launcher artwork.
    private View createSplashScreen() {
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER);
        panel.setBackgroundColor(Color.rgb(7, 23, 43));
        int pad = dp(24);
        panel.setPadding(pad, pad, pad, pad);

        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.hi5tz_launcher);
        logo.setScaleType(ImageView.ScaleType.FIT_CENTER);
        panel.addView(logo, new LinearLayout.LayoutParams(dp(124), dp(124)));

        TextView title = new TextView(this);
        title.setText("HI5TZ TV");
        title.setTextColor(Color.rgb(231, 189, 105));
        title.setTextSize(28);
        title.setGravity(Gravity.CENTER);
        title.setTypeface(android.graphics.Typeface.DEFAULT, android.graphics.Typeface.BOLD);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        titleParams.topMargin = dp(14);
        panel.addView(title, titleParams);

        TextView tagline = new TextView(this);
        tagline.setText("THE WORLD ON ONE SCREEN");
        tagline.setTextColor(Color.rgb(225, 235, 245));
        tagline.setTextSize(11);
        tagline.setLetterSpacing(0.16f);
        tagline.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams taglineParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        taglineParams.topMargin = dp(7);
        panel.addView(tagline, taglineParams);

        ProgressBar progress = new ProgressBar(this);
        progress.setIndeterminateTintList(ColorStateList.valueOf(Color.rgb(231, 189, 105)));
        LinearLayout.LayoutParams progressParams = new LinearLayout.LayoutParams(dp(34), dp(34));
        progressParams.topMargin = dp(28);
        panel.addView(progress, progressParams);
        return panel;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void hideSplashScreen() {
        if (splashView == null || appRoot == null) return;
        View splash = splashView;
        splashView = null;
        splash.animate().alpha(0f).setDuration(220).withEndAction(() -> {
            if (appRoot != null) appRoot.removeView(splash);
        }).start();
    }

    private void clearLoadError() {
        if (loadErrorView == null || appRoot == null) return;
        View error = loadErrorView;
        loadErrorView = null;
        appRoot.removeView(error);
    }

    private void showLoadError(String heading, String detail) {
        if (appRoot == null || isFinishing()) return;
        if (loadErrorView != null) {
            TextView message = loadErrorView.findViewWithTag("hi5tz_error_detail");
            if (message != null) message.setText(detail);
            return;
        }
        hideSplashScreen();
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER);
        panel.setPadding(dp(28), dp(28), dp(28), dp(28));
        panel.setBackgroundColor(Color.rgb(7, 23, 43));

        TextView title = new TextView(this);
        title.setText("HI5TZ TV");
        title.setTextColor(Color.rgb(231, 189, 105));
        title.setTextSize(27);
        title.setTypeface(android.graphics.Typeface.DEFAULT, android.graphics.Typeface.BOLD);
        title.setGravity(Gravity.CENTER);
        panel.addView(title);

        TextView status = new TextView(this);
        status.setText(heading);
        status.setTextColor(Color.WHITE);
        status.setTextSize(19);
        status.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams statusParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        statusParams.topMargin = dp(18);
        panel.addView(status, statusParams);

        TextView explanation = new TextView(this);
        explanation.setTag("hi5tz_error_detail");
        explanation.setText(detail);
        explanation.setTextColor(Color.rgb(205, 218, 232));
        explanation.setTextSize(14);
        explanation.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams detailParams = new LinearLayout.LayoutParams(
            Math.min(getResources().getDisplayMetrics().widthPixels - dp(48), dp(560)),
            ViewGroup.LayoutParams.WRAP_CONTENT);
        detailParams.topMargin = dp(10);
        panel.addView(explanation, detailParams);

        Button retry = new Button(this);
        retry.setText("RETRY");
        retry.setOnClickListener(v -> {
            clearLoadError();
            pageLoaded = false;
            if (webView != null) {
                webView.setVisibility(View.VISIBLE);
                webView.loadUrl(TV_URL);
                startupHandler.postDelayed(() -> {
                    if (!pageLoaded && loadErrorView == null) {
                        showLoadError("Still unable to connect",
                            "The HI5TZ TV service did not respond. Check your connection and try again.");
                    }
                }, 25000);
            }
        });
        LinearLayout.LayoutParams retryParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        retryParams.topMargin = dp(22);
        panel.addView(retry, retryParams);

        loadErrorView = panel;
        appRoot.addView(loadErrorView, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        loadErrorView.bringToFront();
    }

    private void applyTvFullscreen() {
        int uiMode = getResources().getConfiguration().uiMode & Configuration.UI_MODE_TYPE_MASK;
        if (uiMode != Configuration.UI_MODE_TYPE_TELEVISION) return;
        getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_FULLSCREEN |
            View.SYSTEM_UI_FLAG_HIDE_NAVIGATION |
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY |
            View.SYSTEM_UI_FLAG_LAYOUT_STABLE |
            View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN |
            View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        );
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) applyTvFullscreen();
    }

    // Update PiP parameters while playback is active, before the viewer presses Home.
    private void updatePictureInPictureParams(boolean active) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || isFinishing()) return;
        try {
            PictureInPictureParams.Builder params = new PictureInPictureParams.Builder()
                .setAspectRatio(new Rational(16, 9));
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                params.setAutoEnterEnabled(active);
            }
            setPictureInPictureParams(params.build());
        } catch (IllegalStateException | IllegalArgumentException e) {
            Log.w("HI5TZ_TV_PIP", "Could not update picture-in-picture parameters", e);
        }
    }

    private void enterPipNow() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || isFinishing() || isInPictureInPictureMode()) return;
        try {
            PictureInPictureParams.Builder params = new PictureInPictureParams.Builder()
                .setAspectRatio(new Rational(16, 9));
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) params.setAutoEnterEnabled(true);
            enterPictureInPictureMode(params.build());
        } catch (IllegalStateException | IllegalArgumentException e) {
            Log.w("HI5TZ_TV_PIP", "Picture-in-picture unavailable", e);
        }
    }

    // Keep an actively playing channel visible in a floating PiP window when the
    // viewer presses Home or switches to another app.
    @Override
    public void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (webView == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O || isInPictureInPictureMode()) return;
        if (pipPlaybackActive) {
            enterPipNow();
            return;
        }
        // Fallback for browser-driven playback started before the bridge reports state.
        webView.evaluateJavascript(
            "(function(){var v=document.querySelector('#video')||document.querySelector('video');return window.hi5tzYoutubeState===1||!!(v&&!v.paused&&!v.ended);})()",
            value -> {
                if ("true".equals(value) && !isFinishing()) enterPipNow();
            }
        );
    }

    @Override
    public void onPictureInPictureModeChanged(boolean isInPictureInPictureMode, Configuration newConfig) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig);
        Log.i("HI5TZ_TV_PIP", isInPictureInPictureMode ? "ENTERED" : "EXITED");
        if (!isInPictureInPictureMode && webView != null) webView.requestFocus(View.FOCUS_DOWN);
    }

    private void pollCatalogue() {
        if (webView == null || smokePolls >= 45 || smokePlaybackStarted) return;
        smokePolls++;
        webView.evaluateJavascript(
            "document.querySelectorAll('.channel-card').length",
            value -> {
                String count = value == null ? "null" : value;
                Log.i("HI5TZ_TV_SMOKE", "CARDS=" + count);
                if (!"0".equals(count) && !"null".equals(count)) {
                    smokePlaybackStarted = true;
                    if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) startSmokePlaybackAttempt();
                    return;
                }
                new Handler(Looper.getMainLooper()).postDelayed(this::pollCatalogue, 1000);
            }
        );
    }

    // Debug/emulator-only playback test. Release builds never auto-select channels.
    private void startSmokePlaybackAttempt() {
        if (webView == null) return;
        if (smokeChannelAttempts >= 50) {
            Log.i("HI5TZ_TV_SMOKE", "CHANNEL_PLAYBACK_COMPLETE=50");
            Log.i("HI5TZ_TV_SMOKE", "CHANNEL_PLAYBACK_SUCCESSES=" + smokePlaybackSuccesses + "/50");
            Log.i("HI5TZ_TV_SMOKE", "CHANNEL_PLAYBACK_HD_SUCCESSES=" + smokeHdSuccesses + "/50");
            return;
        }
        smokeChannelAttempts++;
        smokePlaybackPolls = 0;
        webView.evaluateJavascript(
            "(function(){var cards=Array.from(document.querySelectorAll('.channel-card'));var priority=cards.find(function(x){return x.dataset.hi5tzSmokeTried!=='1'&&/BBC News Live \\(Official\\)|BBC News Europe|Al Jazeera/i.test(x.innerText||'')});var b=priority||cards.find(function(x){return x.dataset.hi5tzSmokeTried!=='1'});if(!b)return 'NO_UNTRIED_CHANNEL';var id=b.dataset.id;cards.filter(function(x){return x.dataset.id===id}).forEach(function(x){x.dataset.hi5tzSmokeTried='1'});var n=(b.innerText||'').replace(/\\s+/g,' ').slice(0,100);b.click();return (priority?'PRIORITY:':'')+n;})()",
            value -> {
                Log.i("HI5TZ_TV_SMOKE", "CHANNEL_PLAYBACK_TRY_" + smokeChannelAttempts + "=" + value);
                new Handler(Looper.getMainLooper()).postDelayed(this::pollSmokePlayback, 1000);
            }
        );
    }

    private void pollSmokePlayback() {
        if (webView == null) return;
        smokePlaybackPolls++;
        webView.evaluateJavascript(
            "(function(){var v=document.querySelector('#video');var s=document.querySelector('#player-status');if(window.hi5tzYoutubeState===1)return 'YOUTUBE_OK:BBC_NEWS';if(window.hi5tzYoutubeError)return 'YOUTUBE_ERROR:'+window.hi5tzYoutubeError;if(v&&!v.paused&&v.videoWidth>0&&v.videoHeight>0)return (v.videoWidth>=1280&&v.videoHeight>=720?'HD_OK:':'VIDEO_OK:')+v.videoWidth+'x'+v.videoHeight;return 'WAIT:'+(v?v.videoWidth+'x'+v.videoHeight:'NO_VIDEO')+':'+(s?s.textContent:'NO_STATUS');})()",
            value -> {
                if (value != null && (value.contains("VIDEO_OK:") || value.contains("HD_OK:") || value.contains("YOUTUBE_OK:"))) {
                    smokePlaybackSuccesses++;
                    Log.i("HI5TZ_TV_SMOKE", "CHANNEL_PLAYBACK_OK_" + smokeChannelAttempts + "=" + value);
                    if (value.contains("HD_OK:")) {
                        smokeHdSuccesses++;
                        Log.i("HI5TZ_TV_SMOKE", "CHANNEL_PLAYBACK_HD_OK_" + smokeChannelAttempts + "=" + value);
                    }
                    startSmokePlaybackAttempt();
                    return;
                }
                if (smokePlaybackPolls >= 20) {
                    Log.i("HI5TZ_TV_SMOKE", "CHANNEL_PLAYBACK_ATTEMPT_TIMEOUT_" + smokeChannelAttempts + "=" + value);
                    startSmokePlaybackAttempt();
                    return;
                }
                if (smokePlaybackPolls % 5 == 0) Log.i("HI5TZ_TV_SMOKE", "CHANNEL_PLAYBACK_POLL_" + smokeChannelAttempts + "=" + value);
                new Handler(Looper.getMainLooper()).postDelayed(this::pollSmokePlayback, 1000);
            }
        );
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK && webView != null && webView.canGoBack()) {
            webView.goBack();
            return true;
        }
        if (webView != null && isDpadKey(keyCode)) {
            String key = keyCode == KeyEvent.KEYCODE_DPAD_UP ? "ArrowUp" :
                         keyCode == KeyEvent.KEYCODE_DPAD_DOWN ? "ArrowDown" :
                         keyCode == KeyEvent.KEYCODE_DPAD_LEFT ? "ArrowLeft" :
                         keyCode == KeyEvent.KEYCODE_DPAD_RIGHT ? "ArrowRight" : "Enter";
            webView.evaluateJavascript(
                "(function(){var k='" + key + "';if(window.hi5tzHandleRemoteKey&&window.hi5tzHandleRemoteKey(k))return;var q='a,button,input,select,video,[tabindex]:not([tabindex=\\\"-1\\\"])';var els=Array.from(document.querySelectorAll(q)).filter(function(x){var r=x.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(x).visibility!=='hidden';});var cur=document.activeElement;if(k==='Enter'){if(cur&&cur!==document.body){if(cur.tagName==='VIDEO'){if(cur.paused)cur.play();else cur.pause();}else cur.click();}return;}var a=cur&&cur!==document.body?cur:els[0];if(!a){return;}var ar=a.getBoundingClientRect(),ax=ar.left+ar.width/2,ay=ar.top+ar.height/2,best=null,score=Infinity;els.forEach(function(x){if(x===a)return;var r=x.getBoundingClientRect(),dx=r.left+r.width/2-ax,dy=r.top+r.height/2-ay,forward=(k==='ArrowRight'?dx:k==='ArrowLeft'?-dx:k==='ArrowDown'?dy:-dy);if(forward<=0)return;var cross=(k==='ArrowLeft'||k==='ArrowRight'?Math.abs(dy):Math.abs(dx));var s=forward+cross*2;if(s<score){score=s;best=x;}});if(best)best.focus();})();",
                null
            );
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    private boolean isDpadKey(int keyCode) {
        return keyCode == KeyEvent.KEYCODE_DPAD_UP ||
               keyCode == KeyEvent.KEYCODE_DPAD_DOWN ||
               keyCode == KeyEvent.KEYCODE_DPAD_LEFT ||
               keyCode == KeyEvent.KEYCODE_DPAD_RIGHT ||
               keyCode == KeyEvent.KEYCODE_DPAD_CENTER ||
               keyCode == KeyEvent.KEYCODE_ENTER;
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        if (webView != null) webView.saveState(outState);
        super.onSaveInstanceState(outState);
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
