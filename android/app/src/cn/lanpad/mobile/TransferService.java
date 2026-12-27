package cn.lanpad.mobile;


import android.app.*;
import android.content.*;
import android.os.*;
import java.lang.ref.WeakReference;

public final class TransferService extends Service {
    static final String ID="file-transfer";
    static final int NOTICE=154;
    // Accessed only on the main thread. An old activity being torn down must
    // not stop a newer activity's transfer service.
    private static WeakReference<Transfers> owner=new WeakReference<>(null);
    static boolean start(Context ctx,Transfers tasks){
        try{
            if(ctx.startForegroundService(new Intent(ctx,TransferService.class))==null)return false;
            owner=new WeakReference<>(tasks);return true;
        }catch(RuntimeException unavailable){return false;}
    }
    static void stop(Context ctx,Transfers tasks){
        if(owner.get()!=tasks)return;
        owner.clear();ctx.stopService(new Intent(ctx,TransferService.class));
    }
    public IBinder onBind(Intent i){return null;}
    public void onCreate(){
        super.onCreate();
        NotificationManager n=getSystemService(NotificationManager.class);
        NotificationChannel chan=new NotificationChannel(ID,"文件传输",NotificationManager.IMPORTANCE_LOW);
        chan.setShowBadge(false);n.createNotificationChannel(chan);
        startForeground(NOTICE,notification(this,"正在准备传输",0,true));
    }
    static Notification notification(Context c,String text,int progress,boolean wait){
        PendingIntent open=PendingIntent.getActivity(c,0,new Intent(c,MainActivity.class).setAction("cn.lanpad.mobile.transfers").addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        return new Notification.Builder(c,ID).setSmallIcon(R.drawable.i_arrowdownup).setContentTitle("同桌 · 文件传输")
          .setContentText(text).setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false)
          .setContentIntent(open).setCategory(Notification.CATEGORY_PROGRESS).setVisibility(Notification.VISIBILITY_PRIVATE)
          .setProgress(100,progress,wait).build();
    }
    public int onStartCommand(Intent i,int flags,int id){return START_NOT_STICKY;}
    @Override public void onTimeout(int id,int reason){
        Transfers tasks=owner.get();owner.clear();
        if(tasks!=null)tasks.timedOut();
        stopSelf();
    }
}
