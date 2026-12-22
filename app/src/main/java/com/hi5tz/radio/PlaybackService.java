package com.hi5tz.radio;

import android.app.PendingIntent;
import android.content.Intent;
import android.net.Uri;

import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;

public class PlaybackService extends MediaSessionService {
    public static final String ACTION_PLAY_URL = "com.hi5tz.radio.PLAY_URL";
    public static final String ACTION_PAUSE = "com.hi5tz.radio.PAUSE";
    public static final String EXTRA_URL = "stream_url";

    private ExoPlayer player;
    private MediaSession mediaSession;

    @Override
    public void onCreate() {
        super.onCreate();

        AudioAttributes audioAttributes = new AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                .build();

        player = new ExoPlayer.Builder(this).build();
        player.setAudioAttributes(audioAttributes, true);
        player.setHandleAudioBecomingNoisy(true);
        player.setWakeMode(C.WAKE_MODE_NETWORK);

        Intent openApp = new Intent(this, MainActivity.class);
        openApp.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent sessionActivity = PendingIntent.getActivity(
                this, 100, openApp,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        mediaSession = new MediaSession.Builder(this, player)
                .setSessionActivity(sessionActivity)
                .build();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_PLAY_URL.equals(intent.getAction())) {
            String url = intent.getStringExtra(EXTRA_URL);
            if (isHttpUrl(url)) {
                MediaMetadata metadata = new MediaMetadata.Builder()
                        .setTitle("HI5TZ Radio")
                        .setArtist("Live Radio")
                        .setAlbumTitle("HI5TZ Radio")
                        .build();

                MediaItem item = new MediaItem.Builder()
                        .setUri(Uri.parse(url))
                        .setMediaMetadata(metadata)
                        .build();

                player.setMediaItem(item);
                player.prepare();
                player.play();
            }
        } else if (intent != null && ACTION_PAUSE.equals(intent.getAction())) {
            player.pause();
        }

        return super.onStartCommand(intent, flags, startId);
    }

    private boolean isHttpUrl(String url) {
        return url != null && (url.startsWith("https://") || url.startsWith("http://"));
    }

    @Override
    public MediaSession onGetSession(MediaSession.ControllerInfo controllerInfo) {
        return mediaSession;
    }

    @Override
    public void onDestroy() {
        if (mediaSession != null) {
            mediaSession.release();
            mediaSession = null;
        }
        if (player != null) {
            player.release();
            player = null;
        }
        super.onDestroy();
    }
}
