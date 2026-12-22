package com.hi5tz.radio;

import android.app.PendingIntent;
import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;

public class PlaybackService extends MediaSessionService {
    public static final String ACTION_PLAY_URL = "com.hi5tz.radio.PLAY_URL";
    public static final String ACTION_PAUSE = "com.hi5tz.radio.PAUSE";
    public static final String EXTRA_URL = "stream_url";
    private ExoPlayer player;
    private MediaSession mediaSession;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private String currentUrl;
    private int retryCount = 0;
    private boolean retryPending = false;
    private boolean wantsPlayback = false;

    @Override public void onCreate() {
        super.onCreate();
        AudioAttributes attrs = new AudioAttributes.Builder().setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build();
        player = new ExoPlayer.Builder(this).build();
        player.setAudioAttributes(attrs, true);
        player.setHandleAudioBecomingNoisy(true);
        player.setWakeMode(C.WAKE_MODE_NETWORK);
        player.addListener(new Player.Listener() {
            @Override public void onPlayerError(PlaybackException error) { scheduleReconnect(); }
            @Override public void onPlaybackStateChanged(int state) {
                if (state == Player.STATE_READY) { retryCount = 0; retryPending = false; }
            }
        });
        Intent open = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent activity = PendingIntent.getActivity(this, 100, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        mediaSession = new MediaSession.Builder(this, player).setSessionActivity(activity).build();
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_PLAY_URL.equals(intent.getAction())) {
            String url = intent.getStringExtra(EXTRA_URL);
            if (isHttpUrl(url)) {
                currentUrl = url;
                wantsPlayback = true;
                retryCount = 0;
                retryPending = false;
                handler.removeCallbacksAndMessages(null);
                MediaMetadata metadata = new MediaMetadata.Builder().setTitle("HI5TZ Radio")
                        .setArtist("Live Radio").setAlbumTitle("HI5TZ Radio").build();
                player.setMediaItem(new MediaItem.Builder().setUri(Uri.parse(url)).setMediaMetadata(metadata).build());
                player.prepare();
                player.play();
            }
        } else if (intent != null && ACTION_PAUSE.equals(intent.getAction())) {
            wantsPlayback = false;
            handler.removeCallbacksAndMessages(null);
            retryPending = false;
            player.pause();
        }
        return super.onStartCommand(intent, flags, startId);
    }

    private void scheduleReconnect() {
        if (!wantsPlayback || currentUrl == null || retryPending || retryCount >= 8) return;
        retryPending = true;
        long delay = Math.min(30000L, 2000L * (1L << retryCount));
        retryCount++;
        handler.postDelayed(() -> {
            retryPending = false;
            if (player != null && currentUrl != null && wantsPlayback) {
                player.prepare();
                player.play();
            }
        }, delay);
    }

    private boolean isHttpUrl(String url) { return url != null && (url.startsWith("https://") || url.startsWith("http://")); }
    @Override public MediaSession onGetSession(MediaSession.ControllerInfo controllerInfo) { return mediaSession; }

    @Override public void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        if (mediaSession != null) { mediaSession.release(); mediaSession = null; }
        if (player != null) { player.release(); player = null; }
        super.onDestroy();
    }
}
