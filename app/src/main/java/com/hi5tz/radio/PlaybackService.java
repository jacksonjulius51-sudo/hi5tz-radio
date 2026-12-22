package com.hi5tz.radio;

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

    @Override public void onCreate() {
        super.onCreate();
        player = new ExoPlayer.Builder(this).build();
        mediaSession = new MediaSession.Builder(this, player).build();
    }

    @Override public int onStartCommand(android.content.Intent intent, int flags, int startId) {
        if (intent != null && ACTION_PLAY_URL.equals(intent.getAction())) {
            String url = intent.getStringExtra(EXTRA_URL);
            if (url != null && (url.startsWith("https://") || url.startsWith("http://"))) {
                MediaMetadata metadata = new MediaMetadata.Builder()
                    .setTitle("HI5TZ Radio — Live")
                    .setArtist("HI5TZ Radio")
                    .setAlbumTitle("Live broadcast")
                    .build();
                MediaItem item = new MediaItem.Builder().setUri(url).setMediaMetadata(metadata).build();
                player.setMediaItem(item);
                player.prepare();
                player.play();
            }
        } else if (intent != null && ACTION_PAUSE.equals(intent.getAction())) {
            player.pause();
        }
        return super.onStartCommand(intent, flags, startId);
    }

    @Override public MediaSession onGetSession(MediaSession.ControllerInfo controllerInfo) {
        return mediaSession;
    }

    @Override public void onDestroy() {
        if (mediaSession != null) mediaSession.release();
        if (player != null) player.release();
        super.onDestroy();
    }
}
