package com.hi5tz.tv;

import android.app.Activity;
import android.app.PictureInPictureParams;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.util.Rational;
import android.view.GestureDetector;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;
import org.videolan.libvlc.LibVLC;
import org.videolan.libvlc.Media;
import org.videolan.libvlc.MediaPlayer;
import org.videolan.libvlc.util.VLCVideoLayout;

import java.util.ArrayList;
import java.util.List;

public class NativeVlcActivity extends Activity {
    public static final String EXTRA_STREAM_URL = "com.hi5tz.tv.STREAM_URL";
    public static final String EXTRA_CHANNEL_TITLE = "com.hi5tz.tv.CHANNEL_TITLE";
    public static final String EXTRA_CHANNEL_LIST_JSON = "com.hi5tz.tv.CHANNEL_LIST_JSON";
    public static final String EXTRA_RESTORE_LAST_CHANNEL = "com.hi5tz.tv.RESTORE_LAST_CHANNEL";
    private static final String TAG = "HI5TZ_VLC";
    private static final long CONTROLS_TIMEOUT_MS = 4000L;
    private static final int MAX_RETRIES = 5;

    private static final class Channel {
        final String name;
        final String url;
        Channel(String name, String url) { this.name = name; this.url = url; }
    }

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final List<Channel> channels = new ArrayList<>();
    private LibVLC libVLC;
    private MediaPlayer mediaPlayer;
    private VLCVideoLayout videoLayout;
    private LinearLayout topBar, controls;
    private TextView titleView, statusView, playPauseButton;
    private int channelIndex;
    private int retries;
    private int lastVolume = 100;
    private boolean controlsVisible = true;
    private final Runnable hideControls = this::hideControls;
    private final Runnable retryPlayback = this::playCurrent;

    @Override protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION |
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_LAYOUT_STABLE |
            View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        );

        String streamUrl = getIntent().getStringExtra(EXTRA_STREAM_URL);
        String channelTitle = getIntent().getStringExtra(EXTRA_CHANNEL_TITLE);
        Uri uri = Uri.parse(streamUrl == null ? "" : streamUrl);
        if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null) {
            finish();
            return;
        }
        loadChannels(getIntent().getStringExtra(EXTRA_CHANNEL_LIST_JSON), channelTitle, uri.toString());
        if (getIntent().getBooleanExtra(EXTRA_RESTORE_LAST_CHANNEL, false)) {
            restoreLastWatchedChannel(uri.toString());
        }

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        videoLayout = new VLCVideoLayout(this);
        videoLayout.setBackgroundColor(Color.BLACK);
        root.addView(videoLayout, new FrameLayout.LayoutParams(-1, -1));

        topBar = new LinearLayout(this);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setPadding(dp(14), dp(8), dp(14), dp(8));
        topBar.setBackgroundColor(0xB807172B);
        titleView = text(channelTitle == null ? "HI5TZ TV" : channelTitle, 15);
        titleView.setTextColor(0xFFE7BD69);
        titleView.setTypeface(android.graphics.Typeface.DEFAULT, android.graphics.Typeface.BOLD);
        topBar.addView(titleView, new LinearLayout.LayoutParams(0, -2, 1f));
        TextView close = icon("×", "Close player");
        close.setOnClickListener(v -> finish());
        topBar.addView(close, iconParams());
        root.addView(topBar, new FrameLayout.LayoutParams(-1, -2, Gravity.TOP));

        controls = new LinearLayout(this);
        controls.setGravity(Gravity.CENTER);
        controls.setOrientation(LinearLayout.HORIZONTAL);
        controls.setPadding(dp(10), dp(5), dp(10), dp(5));
        controls.setBackground(roundPanel());
        playPauseButton = icon("Ⅱ", "Pause or play");
        playPauseButton.setOnClickListener(v -> togglePlayback());
        controls.addView(playPauseButton, iconParams());
        TextView previous = icon("‹", "Previous channel");
        previous.setOnClickListener(v -> switchChannel(-1));
        controls.addView(previous, iconParams());
        TextView next = icon("›", "Next channel");
        next.setOnClickListener(v -> switchChannel(1));
        controls.addView(next, iconParams());
        FrameLayout.LayoutParams controlsParams = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        controlsParams.bottomMargin = dp(28);
        root.addView(controls, controlsParams);

        statusView = text("CONNECTING · NATIVE PLAYER", 11);
        statusView.setTextColor(0xFFE7BD69);
        statusView.setGravity(Gravity.CENTER);
        FrameLayout.LayoutParams statusParams = new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM);
        statusParams.bottomMargin = dp(8);
        root.addView(statusView, statusParams);

        GestureDetector gestures = new GestureDetector(this, new GestureDetector.SimpleOnGestureListener() {
            @Override public boolean onSingleTapConfirmed(MotionEvent e) {
                toggleControls();
                return true;
            }
            @Override public boolean onDoubleTap(MotionEvent e) {
                if (e.getX() < videoLayout.getWidth() / 2f) switchChannel(-1);
                else switchChannel(1);
                return true;
            }
        });
        videoLayout.setOnTouchListener((v, event) -> gestures.onTouchEvent(event));
        root.setFocusableInTouchMode(true);
        setContentView(root);

        try {
            ArrayList<String> options = new ArrayList<>();
            options.add("--network-caching=2500");
            options.add("--live-caching=2500");
            options.add("--file-caching=1500");
            options.add("--avcodec-hw=any");
            options.add("--clock-jitter=0");
            libVLC = new LibVLC(this, options);
            mediaPlayer = new MediaPlayer(libVLC);
            mediaPlayer.setEventListener(event -> runOnUiThread(() -> updatePlayerStatus(event.type)));
            mediaPlayer.attachViews(videoLayout, null, false, false);
            playCurrent();
            showControls();
        } catch (RuntimeException error) {
            Log.e(TAG, "Native player initialization failed", error);
            statusView.setText("NATIVE PLAYER UNAVAILABLE");
        }
    }

    private void loadChannels(String json, String fallbackName, String fallbackUrl) {
        try {
            JSONObject root = new JSONObject(json == null ? "{}" : json);
            JSONArray items = root.optJSONArray("items");
            if (items != null) {
                for (int i = 0; i < items.length(); i++) {
                    JSONObject item = items.optJSONObject(i);
                    if (item == null) continue;
                    String url = item.optString("url", "");
                    Uri uri = Uri.parse(url);
                    if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null) continue;
                    channels.add(new Channel(item.optString("name", "HI5TZ TV"), url));
                }
                channelIndex = Math.max(0, Math.min(root.optInt("index", 0), channels.size() - 1));
            }
        } catch (Exception error) {
            Log.w(TAG, "Channel switching list unavailable", error);
        }
        if (channels.isEmpty()) channels.add(new Channel(
            fallbackName == null ? "HI5TZ TV" : fallbackName, fallbackUrl
        ));
        channelIndex = Math.max(0, Math.min(channelIndex, channels.size() - 1));
    }

    private void restoreLastWatchedChannel(String fallbackUrl) {
        android.content.SharedPreferences prefs = getSharedPreferences("hi5tz_tv_playback", MODE_PRIVATE);
        String savedUrl = prefs.getString("last_channel_url", fallbackUrl);
        for (int i = 0; i < channels.size(); i++) {
            if (channels.get(i).url.equals(savedUrl)) {
                channelIndex = i;
                return;
            }
        }
    }

    private void saveLastWatchedChannel(Channel channel) {
        getSharedPreferences("hi5tz_tv_playback", MODE_PRIVATE).edit()
            .putString("last_channel_url", channel.url)
            .putString("last_channel_name", channel.name)
            .putInt("last_channel_index", channelIndex)
            .apply();
    }

    private void playCurrent() {
        if (mediaPlayer == null || channels.isEmpty()) return;
        handler.removeCallbacks(retryPlayback);
        Channel channel = channels.get(channelIndex);
        saveLastWatchedChannel(channel);
        if (titleView != null) titleView.setText(channel.name);
        if (statusView != null) statusView.setText("CONNECTING · " + channel.name);
        try {
            mediaPlayer.stop();
            Media media = new Media(libVLC, Uri.parse(channel.url));
            media.addOption(":network-caching=2500");
            media.addOption(":live-caching=2500");
            media.addOption(":http-reconnect");
            mediaPlayer.setMedia(media);
            media.release();
            mediaPlayer.play();
        } catch (RuntimeException error) {
            Log.e(TAG, "Could not start channel " + channel.name, error);
            scheduleRetry();
        }
    }

    private void switchChannel(int direction) {
        if (channels.size() < 2) {
            if (statusView != null) statusView.setText("NO OTHER CHANNELS IN THIS PLAYBACK SESSION");
            showControls();
            return;
        }
        channelIndex = (channelIndex + direction + channels.size()) % channels.size();
        retries = 0;
        handler.removeCallbacks(retryPlayback);
        playCurrent();
        showControls();
    }

    private void scheduleRetry() {
        if (retries++ >= MAX_RETRIES) {
            if (statusView != null) statusView.setText("CHANNEL UNAVAILABLE · TRY ANOTHER");
            Log.e(TAG, "Retry limit reached for current channel");
            return;
        }
        if (statusView != null) statusView.setText("RECONNECTING · ATTEMPT " + retries);
        handler.postDelayed(retryPlayback, Math.min(15000L, 2000L * retries));
    }

    private void updatePlayerStatus(int type) {
        if (statusView == null) return;
        switch (type) {
            case MediaPlayer.Event.Opening:
                statusView.setText("OPENING STREAM"); break;
            case MediaPlayer.Event.Buffering:
                statusView.setText("BUFFERING"); break;
            case MediaPlayer.Event.Playing:
                retries = 0;
                statusView.setText("PLAYING · NATIVE DECODER");
                if (playPauseButton != null) playPauseButton.setText("Ⅱ");
                updatePipParams();
                scheduleHide();
                Log.i(TAG, "PLAYING");
                break;
            case MediaPlayer.Event.Paused:
                statusView.setText("PAUSED");
                if (playPauseButton != null) playPauseButton.setText("▶");
                showControls();
                break;
            case MediaPlayer.Event.EndReached:
            case MediaPlayer.Event.EncounteredError:
                statusView.setText("STREAM INTERRUPTED · RECONNECTING");
                Log.w(TAG, "Playback interrupted");
                scheduleRetry();
                break;
            case MediaPlayer.Event.Stopped:
                statusView.setText("STOPPED"); break;
            default: break;
        }
    }

    private void togglePlayback() {
        if (mediaPlayer == null) return;
        if (mediaPlayer.isPlaying()) mediaPlayer.pause();
        else mediaPlayer.play();
        showControls();
    }

    private void toggleControls() {
        if (controlsVisible) hideControls();
        else showControls();
    }

    private void showControls() {
        controlsVisible = true;
        if (topBar != null) topBar.setVisibility(View.VISIBLE);
        if (controls != null) controls.setVisibility(View.VISIBLE);
        if (statusView != null) statusView.setVisibility(View.VISIBLE);
        scheduleHide();
    }

    private void hideControls() {
        controlsVisible = false;
        if (topBar != null) topBar.setVisibility(View.GONE);
        if (controls != null) controls.setVisibility(View.GONE);
        if (statusView != null) statusView.setVisibility(View.GONE);
        handler.removeCallbacks(hideControls);
    }

    private void scheduleHide() {
        handler.removeCallbacks(hideControls);
        if (mediaPlayer != null && mediaPlayer.isPlaying()) {
            handler.postDelayed(hideControls, CONTROLS_TIMEOUT_MS);
        }
    }

    private TextView icon(String glyph, String description) {
        TextView view = text(glyph, 25);
        view.setGravity(Gravity.CENTER);
        view.setContentDescription(description);
        view.setFocusable(true);
        view.setClickable(true);
        view.setTextColor(0xFFFFFFFF);
        return view;
    }

    private LinearLayout.LayoutParams iconParams() {
        return new LinearLayout.LayoutParams(dp(52), dp(48));
    }

    private TextView text(String value, int size) {
        TextView view = new TextView(this);
        view.setText(value);
        view.setTextSize(size);
        view.setTextColor(Color.WHITE);
        return view;
    }

    private android.graphics.drawable.GradientDrawable roundPanel() {
        android.graphics.drawable.GradientDrawable drawable = new android.graphics.drawable.GradientDrawable();
        drawable.setColor(0xCC07172B);
        drawable.setCornerRadius(dp(18));
        drawable.setStroke(dp(1), 0x66E7BD69);
        return drawable;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    @Override public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_DPAD_UP || keyCode == KeyEvent.KEYCODE_CHANNEL_UP) {
            switchChannel(1); return true;
        }
        if (keyCode == KeyEvent.KEYCODE_DPAD_DOWN || keyCode == KeyEvent.KEYCODE_CHANNEL_DOWN) {
            switchChannel(-1); return true;
        }
        if (keyCode == KeyEvent.KEYCODE_DPAD_CENTER || keyCode == KeyEvent.KEYCODE_ENTER) {
            toggleControls(); return true;
        }
        if (keyCode == KeyEvent.KEYCODE_BACK) { finish(); return true; }
        if (keyCode == KeyEvent.KEYCODE_DPAD_LEFT || keyCode == KeyEvent.KEYCODE_DPAD_RIGHT) {
            showControls(); return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    private void updatePipParams() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || isFinishing()) return;
        try {
            setPictureInPictureParams(new PictureInPictureParams.Builder()
                .setAspectRatio(new Rational(16, 9)).build());
        } catch (IllegalStateException | IllegalArgumentException error) {
            Log.w(TAG, "PiP parameters unavailable", error);
        }
    }

    @Override public void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || mediaPlayer == null ||
            !mediaPlayer.isPlaying() || isInPictureInPictureMode()) return;
        try {
            enterPictureInPictureMode(new PictureInPictureParams.Builder()
                .setAspectRatio(new Rational(16, 9)).build());
        } catch (IllegalStateException | IllegalArgumentException error) {
            Log.w(TAG, "Could not enter PiP", error);
        }
    }

    @Override public void onPictureInPictureModeChanged(boolean inPip, Configuration config) {
        super.onPictureInPictureModeChanged(inPip, config);
        if (inPip) hideControls();
        else showControls();
        Log.i(TAG, inPip ? "PIP_ENTERED" : "PIP_EXITED");
    }

    @Override public void onBackPressed() { finish(); }

    @Override protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        if (mediaPlayer != null) {
            try { mediaPlayer.stop(); mediaPlayer.detachViews(); mediaPlayer.release(); }
            catch (RuntimeException error) { Log.w(TAG, "Player shutdown warning", error); }
            mediaPlayer = null;
        }
        if (libVLC != null) { libVLC.release(); libVLC = null; }
        super.onDestroy();
    }
}
