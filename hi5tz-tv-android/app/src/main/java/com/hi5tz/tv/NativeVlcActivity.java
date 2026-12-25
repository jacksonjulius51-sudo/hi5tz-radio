package com.hi5tz.tv;

import android.app.Activity;
import android.app.PictureInPictureParams;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.util.Rational;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.videolan.libvlc.LibVLC;
import org.videolan.libvlc.Media;
import org.videolan.libvlc.MediaPlayer;
import org.videolan.libvlc.util.VLCVideoLayout;

import java.util.ArrayList;

public class NativeVlcActivity extends Activity {
    public static final String EXTRA_STREAM_URL = "com.hi5tz.tv.STREAM_URL";
    public static final String EXTRA_CHANNEL_TITLE = "com.hi5tz.tv.CHANNEL_TITLE";
    private static final String TAG = "HI5TZ_VLC";

    private LibVLC libVLC;
    private MediaPlayer mediaPlayer;
    private VLCVideoLayout videoLayout;
    private LinearLayout topBar;
    private LinearLayout bottomBar;
    private TextView statusView;
    private Button playPauseButton;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        String streamUrl = getIntent().getStringExtra(EXTRA_STREAM_URL);
        String title = getIntent().getStringExtra(EXTRA_CHANNEL_TITLE);
        Uri uri = Uri.parse(streamUrl == null ? "" : streamUrl);
        if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null) {
            finish();
            return;
        }

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        videoLayout = new VLCVideoLayout(this);
        videoLayout.setBackgroundColor(Color.BLACK);
        root.addView(videoLayout, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT
        ));

        topBar = new LinearLayout(this);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setPadding(dp(18), dp(12), dp(18), dp(12));
        topBar.setBackgroundColor(0xDD07172B);
        TextView titleView = new TextView(this);
        titleView.setText(title == null || title.trim().isEmpty() ? "HI5TZ TV" : title);
        titleView.setTextColor(0xFFE7BD69);
        titleView.setTextSize(17);
        titleView.setTypeface(android.graphics.Typeface.DEFAULT, android.graphics.Typeface.BOLD);
        topBar.addView(titleView, new LinearLayout.LayoutParams(0, -2, 1f));
        Button closeButton = makeButton("CLOSE");
        closeButton.setOnClickListener(v -> finish());
        topBar.addView(closeButton);
        FrameLayout.LayoutParams topParams = new FrameLayout.LayoutParams(-1, -2, Gravity.TOP);
        root.addView(topBar, topParams);

        bottomBar = new LinearLayout(this);
        bottomBar.setGravity(Gravity.CENTER_VERTICAL);
        bottomBar.setPadding(dp(18), dp(12), dp(18), dp(12));
        bottomBar.setBackgroundColor(0xDD07172B);
        statusView = new TextView(this);
        statusView.setText("CONNECTING · NATIVE PLAYER");
        statusView.setTextColor(0xFFE7BD69);
        statusView.setTextSize(12);
        bottomBar.addView(statusView, new LinearLayout.LayoutParams(0, -2, 1f));
        playPauseButton = makeButton("PAUSE");
        playPauseButton.setOnClickListener(v -> togglePlayback());
        bottomBar.addView(playPauseButton);
        FrameLayout.LayoutParams bottomParams = new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM);
        root.addView(bottomBar, bottomParams);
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

            Media media = new Media(libVLC, uri);
            media.addOption(":network-caching=2500");
            media.addOption(":live-caching=2500");
            media.addOption(":http-reconnect");
            mediaPlayer.setMedia(media);
            media.release();
            mediaPlayer.play();
            Log.i(TAG, "OPEN " + uri.getHost());
        } catch (RuntimeException error) {
            Log.e(TAG, "Native player initialization failed", error);
            statusView.setText("NATIVE PLAYER UNAVAILABLE");
        }
    }

    private Button makeButton(String label) {
        Button button = new Button(this);
        button.setText(label);
        button.setTextColor(0xFF07172B);
        button.setTextSize(11);
        button.setAllCaps(true);
        button.setBackgroundTintList(android.content.res.ColorStateList.valueOf(0xFFE7BD69));
        button.setFocusable(true);
        return button;
    }

    private void togglePlayback() {
        if (mediaPlayer == null) return;
        if (mediaPlayer.isPlaying()) {
            mediaPlayer.pause();
            playPauseButton.setText("PLAY");
        } else {
            mediaPlayer.play();
            playPauseButton.setText("PAUSE");
        }
    }

    private void updatePlayerStatus(int eventType) {
        if (statusView == null) return;
        switch (eventType) {
            case MediaPlayer.Event.Opening:
                statusView.setText("OPENING STREAM");
                break;
            case MediaPlayer.Event.Buffering:
                statusView.setText("BUFFERING");
                break;
            case MediaPlayer.Event.Playing:
                statusView.setText("PLAYING · NATIVE DECODER");
                if (playPauseButton != null) playPauseButton.setText("PAUSE");
                updatePipParams();
                Log.i(TAG, "PLAYING");
                break;
            case MediaPlayer.Event.Paused:
                statusView.setText("PAUSED");
                if (playPauseButton != null) playPauseButton.setText("PLAY");
                break;
            case MediaPlayer.Event.EndReached:
                statusView.setText("STREAM ENDED");
                Log.i(TAG, "END_REACHED");
                break;
            case MediaPlayer.Event.EncounteredError:
                statusView.setText("STREAM COULD NOT BE DECODED");
                Log.e(TAG, "PLAYBACK_ERROR");
                break;
            case MediaPlayer.Event.Stopped:
                statusView.setText("STOPPED");
                break;
            default:
                break;
        }
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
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

    @Override
    public void onUserLeaveHint() {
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

    @Override
    public void onPictureInPictureModeChanged(boolean inPip, Configuration configuration) {
        super.onPictureInPictureModeChanged(inPip, configuration);
        if (topBar != null) topBar.setVisibility(inPip ? View.GONE : View.VISIBLE);
        if (bottomBar != null) bottomBar.setVisibility(inPip ? View.GONE : View.VISIBLE);
        Log.i(TAG, inPip ? "PIP_ENTERED" : "PIP_EXITED");
    }

    @Override
    public void onBackPressed() {
        finish();
    }

    @Override
    protected void onDestroy() {
        if (mediaPlayer != null) {
            try {
                mediaPlayer.stop();
                mediaPlayer.detachViews();
                mediaPlayer.release();
            } catch (RuntimeException error) {
                Log.w(TAG, "Player shutdown warning", error);
            }
            mediaPlayer = null;
        }
        if (libVLC != null) {
            libVLC.release();
            libVLC = null;
        }
        super.onDestroy();
    }
}
