package cn.lanpad.mobile;
import android.content.Context;
import android.graphics.*;
import android.media.*;
import android.os.*;
import android.view.*;
import android.widget.*;
import java.util.*;
import static cn.lanpad.mobile.Ui.*;

/** Uses the platform decoder; the desktop file is fetched as authenticated ranges. */
final class PlayerPane extends FrameLayout implements TextureView.SurfaceTextureListener {
    final MainActivity a;
    final Preview preview;
    final Preview.Item item;
    final StreamSource source;
    final TextureView canvas;
    final SeekBar bar;
    final TextView play,time,speed;
    final LinearLayout controls;
    final ProgressBar loading;
    final boolean audio;
    final float[] rates={1,1.25f,1.5f,2f,.75f};
    MediaPlayer player;
    Surface surface;
    AudioFocusRequest focus;
    volatile boolean released;
    boolean prepared,scrubbing,completed;
    int duration=0,currentSpeed=0;
    final Runnable tick=new Runnable(){public void run(){
        if(released||!prepared)return;
        try{if(!scrubbing)position(player.getCurrentPosition());if(player.isPlaying())postDelayed(this,350);}catch(IllegalStateException ignored){}
    }};
    PlayerPane(Preview owner){
        super(owner.a);a=owner.a;preview=owner;item=owner.item();
        audio=item.kind==Preview.AUDIO;
        source=new StreamSource(owner.link,item.route,item.size);
        setBackgroundColor(0xff0a1013);
        canvas=new TextureView(a);
        if(!audio){canvas.setSurfaceTextureListener(this);addView(canvas,new LayoutParams(MATCH,MATCH));}
        else{
            LinearLayout title=a.col();title.setGravity(Gravity.CENTER);
            a.add(title,a.icon(R.drawable.i_filemusic,LIME),68,68);
            TextView name=a.pad(a.text(item.name,17,WHITE,true),16,14);name.setGravity(Gravity.CENTER);
            a.item(title,name,12);addView(title,new LayoutParams(MATCH,WRAP,Gravity.CENTER));
        }
        loading=new ProgressBar(a);addView(loading,new LayoutParams(a.dp(36),a.dp(36),Gravity.CENTER));
        controls=a.pad(a.col(),12,2,12,9);controls.setBackgroundColor(0xbc0a1013);
        bar=new SeekBar(a);bar.setEnabled(false);bar.setMax(10000);bar.setContentDescription("播放进度");
        bar.setProgressTintList(android.content.res.ColorStateList.valueOf(LIME));bar.setThumbTintList(android.content.res.ColorStateList.valueOf(LIME));
        a.add(controls,bar,MATCH,48);
        LinearLayout row=a.row();
        play=button("播放",()->{if(prepared){if(playing())pause();else start();}});
        play.setEnabled(false);a.add(row,play,58,48);
        time=a.text("正在缓冲",13,0xffe0e7e8,false);time.setGravity(Gravity.CENTER);
        a.fill(row,time);
        speed=button("1×",this::speed);speed.setEnabled(false);a.add(row,speed,56,48);
        a.item(controls,row,0);
        addView(controls,new LayoutParams(MATCH,WRAP,Gravity.BOTTOM));
        controls.setOnClickListener(v->{});
        setOnClickListener(v->{controls.setVisibility(controls.getVisibility()==VISIBLE?GONE:VISIBLE);preview.toggleChrome();});
        bar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener(){
            public void onStartTrackingTouch(SeekBar s){scrubbing=true;}
            public void onProgressChanged(SeekBar s,int val,boolean user){
                if(user&&prepared){int dest=(int)((long)duration*val/10000);time.setText(clock(dest)+" / "+clock(duration));if(!scrubbing)seek(dest);}
            }
            public void onStopTrackingTouch(SeekBar s){scrubbing=false;if(prepared)seek((int)((long)duration*s.getProgress()/10000));}
        });
        if(audio)post(this::open);
    }
    void seek(long at){
        if(!prepared||released)return;
        try{
            player.seekTo(at,MediaPlayer.SEEK_CLOSEST);
            if(completed&&at<duration){completed=false;play.setText("播放");}
        }catch(IllegalStateException e){failed();}
    }
    TextView button(String name,Runnable run){
        TextView text=a.text(name,15,WHITE,true);text.setGravity(Gravity.CENTER);return a.tap(text,run);
    }
    void open(){
        if(player!=null||released)return;
        try{
            MediaPlayer p=player=new MediaPlayer();
            AudioAttributes attr=new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(audio?AudioAttributes.CONTENT_TYPE_MUSIC:AudioAttributes.CONTENT_TYPE_MOVIE).build();
            p.setAudioAttributes(attr);
            focus=new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT).setAudioAttributes(attr)
                .setOnAudioFocusChangeListener(change->{if(change<0)pause();}).build();
            if(surface!=null)p.setSurface(surface);
            p.setOnErrorListener((mp,what,extra)->{post(this::failed);return true;});
            p.setOnPreparedListener(mp->{
                if(released||player!=mp)return;
                prepared=true;duration=Math.max(0,mp.getDuration());bar.setEnabled(duration>0);
                play.setEnabled(true);speed.setEnabled(true);
                position(0);fit();loading.setVisibility(GONE);start();
            });
            p.setOnVideoSizeChangedListener((mp,w,h)->fit());
            p.setOnInfoListener((mp,what,extra)->{
                if(what==MediaPlayer.MEDIA_INFO_BUFFERING_START)loading.setVisibility(VISIBLE);
                if(what==MediaPlayer.MEDIA_INFO_BUFFERING_END||what==MediaPlayer.MEDIA_INFO_VIDEO_RENDERING_START)loading.setVisibility(GONE);
                return true;
            });
            p.setOnSeekCompleteListener(mp->{if(!released&&prepared)position(mp.getCurrentPosition());});
            p.setOnCompletionListener(mp->{
                if(released||player!=mp)return;
                completed=true;removeCallbacks(tick);play.setText("重播");position(duration);setKeepScreenOn(false);dropFocus();
                controls.setVisibility(VISIBLE);preview.showChrome(true);
            });
            a.io.execute(()->{
                try{if(!released)p.setDataSource(source);if(!released)p.prepareAsync();}
                catch(Exception e){post(this::failed);}
            });
        }catch(Exception e){failed();}
    }
    void failed(){
        if(!released&&preview.player==this){
            release();preview.message("无法播放这段媒体。请确认网络连接和设备的解码支持，或保存原件后打开。");
        }
    }
    void position(int at){
        if(duration>0&&!scrubbing)bar.setProgress((int)(10000L*at/duration));
        time.setText(clock(at)+" / "+clock(duration));
    }
    static String clock(int ms){
        int s=Math.max(0,ms/1000);
        return s>=3600?String.format(Locale.US,"%d:%02d:%02d",s/3600,s/60%60,s%60):String.format(Locale.US,"%02d:%02d",s/60,s%60);
    }
    void fit(){
        if(audio||released||player==null)return;
        int width=canvas.getWidth(),height=canvas.getHeight(),w=player.getVideoWidth(),h=player.getVideoHeight();
        if(width<=0||height<=0||w<=0||h<=0)return;
        float scale=Math.min(width/(float)w,height/(float)h);
        Matrix m=new Matrix();m.setScale(w*scale/width,h*scale/height,width/2f,height/2f);canvas.setTransform(m);
    }
    boolean playing(){try{return !released&&prepared&&player.isPlaying();}catch(Exception e){return false;}}
    void start(){
        if(!prepared||released||!a.foreground)return;
        try{
            if(a.getSystemService(AudioManager.class).requestAudioFocus(focus)!=AudioManager.AUDIOFOCUS_REQUEST_GRANTED){
                a.note("当前音频被占用，请稍后点播放");return;
            }
            if(completed)seek(0);
            if(released)return;
            completed=false;
            player.start();play.setText("暂停");setKeepScreenOn(true);removeCallbacks(tick);post(tick);
        }catch(Exception err){failed();}
    }
    void dropFocus(){if(focus!=null)try{a.getSystemService(AudioManager.class).abandonAudioFocusRequest(focus);}catch(Exception ignored){}}
    void pause(){
        try{if(playing())player.pause();}catch(Exception ignored){}
        if(!completed)play.setText("播放");
        setKeepScreenOn(false);removeCallbacks(tick);dropFocus();
    }
    void speed(){
        if(!prepared||released)return;
        int n=(currentSpeed+1)%rates.length;boolean playing=playing();
        try{
            player.setPlaybackParams(player.getPlaybackParams().setSpeed(rates[n]));
            if(!playing)player.pause();currentSpeed=n;speed.setText((rates[n]==1?"1":String.valueOf(rates[n]))+"×");
        }catch(Exception e){a.note("该媒体不支持调整倍速");}
    }
    void release(){
        if(released)return;released=true;prepared=false;source.close();removeCallbacks(tick);setKeepScreenOn(false);dropFocus();
        MediaPlayer old=player;player=null;
        if(old!=null){try{old.release();}catch(Exception ignored){}}
        if(surface!=null){surface.release();surface=null;}
    }
    public void onSurfaceTextureAvailable(SurfaceTexture t,int w,int h){
        if(released)return;
        surface=new Surface(t);if(player==null)open();else{player.setSurface(surface);fit();}
    }
    public void onSurfaceTextureSizeChanged(SurfaceTexture t,int w,int h){fit();}
    public void onSurfaceTextureUpdated(SurfaceTexture t){}
    public boolean onSurfaceTextureDestroyed(SurfaceTexture t){
        if(player!=null)try{player.setSurface(null);}catch(Exception ignored){}
        if(surface!=null){surface.release();surface=null;}return true;
    }
}
