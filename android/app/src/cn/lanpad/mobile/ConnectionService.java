package cn.lanpad.mobile;

import android.app.*;
import android.content.*;
import android.os.IBinder;
import java.lang.ref.WeakReference;

/**
 * Only for an approved connection with a live phone endpoint or return path.
 * The system directory picker obscures the activity. A cached Android process
 * may otherwise lose both its listening socket and its existing connections.
 * The service never discovers, approves or restores a device.
 */
public final class ConnectionService extends Service {
    private static final String CHANNEL="connected-device";
    static final String VIEW="cn.lanpad.mobile.connection";
    private static final int NOTICE=155;
    private static WeakReference<MainActivity> owner=new WeakReference<>(null);
    private static WeakReference<Lan> session=new WeakReference<>(null);
    private static boolean sharing;

    static boolean keep(MainActivity a,Lan link){
        if(link==null||link.closed||a.link!=link)return false;
        if(session.get()==link){refresh(a,link);return true;}
        if(!a.foreground)return false;
        try{
            if(a.startForegroundService(new Intent(a,ConnectionService.class))==null)return false;
            owner=new WeakReference<>(a);session=new WeakReference<>(link);
            sharing=a.sharedTree(link)!=null;
            return true;
        }catch(RuntimeException unavailable){return false;}
    }
    static void refresh(MainActivity a,Lan link){
        if(session.get()!=link||a.link!=link||link==null)return;
        boolean next=a.sharedTree(link)!=null;
        if(next==sharing)return;
        sharing=next;
        try{a.getSystemService(NotificationManager.class).notify(NOTICE,notice(a));}
        catch(RuntimeException ignored){}
    }
    static void end(MainActivity a,Lan link){
        if(link==null||session.get()!=link||owner.get()!=a)return;
        session.clear();owner.clear();sharing=false;
        a.stopService(new Intent(a,ConnectionService.class));
    }
    private static Notification notice(Context c){
        Intent intent=new Intent(c,MainActivity.class).setAction(VIEW).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent open=PendingIntent.getActivity(c,NOTICE,intent,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(c,CHANNEL).setSmallIcon(R.drawable.i_monitorsmartphone)
            .setContentTitle(sharing?"同桌 · 正在只读共享手机文件夹":"同桌 · 设备已连接")
            .setContentText(sharing?"点此管理共享或断开连接":"未共享手机文件夹，点此管理连接")
            .setContentIntent(open).setOngoing(true).setShowWhen(false).setOnlyAlertOnce(true)
            .setVisibility(Notification.VISIBILITY_PRIVATE).setCategory(Notification.CATEGORY_SERVICE).build();
    }
    @Override public void onCreate(){
        super.onCreate();
        NotificationChannel channel=new NotificationChannel(CHANNEL,"已连接的设备",NotificationManager.IMPORTANCE_LOW);
        channel.setShowBadge(false);
        getSystemService(NotificationManager.class).createNotificationChannel(channel);
    }
    @Override public int onStartCommand(Intent intent,int flags,int id){
        try{
            startForeground(NOTICE,notice(this));
            if(session.get()==null)stopSelf(id);
        }catch(RuntimeException unsupported){
            MainActivity a=owner.get();
            session.clear();owner.clear();stopSelf(id);
            if(a!=null)a.note("系统未允许保持设备连接，请让同桌留在前台");
        }
        return START_NOT_STICKY;
    }
    @Override public void onTaskRemoved(Intent rootIntent){
        MainActivity a=owner.get();Lan l=session.get();
        if(a!=null&&l!=null&&a.link==l)a.leave();
        else stopSelf();
    }
    @Override public IBinder onBind(Intent intent){return null;}
}
