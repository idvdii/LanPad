package cn.lanpad.mobile;

import android.text.InputFilter;
import android.view.Gravity;
import android.widget.*;
import java.util.*;
import static cn.lanpad.mobile.Ui.*;

/** Owns the visible Devices page. Discovery never grants access to a folder. */
final class NearbyPanel implements PhoneEndpoint.Events {
    private final MainActivity a;
    private final NearbyWire.Budget budget=new NearbyWire.Budget();
    private volatile PhoneEndpoint endpoint;
    private volatile int epoch;
    private PhoneEndpoint.Attempt shown;
    private Ui.Sheet sheet;
    private String status="";
    private boolean scanning;
    private final Runnable tick=()->search(false);
    private final Runnable expire=this::expire;
    private boolean manualPending;

    NearbyPanel(MainActivity owner){a=owner;}
    boolean automatic(){return a.settings.getBoolean("discover",true);}
    boolean receive(){return PhoneEndpoint.supported()&&a.settings.getBoolean("nearReceive",automatic());}
    private String alias(){return a.settings.getString("nearName","");}
    private boolean here(){return a.foreground&&a.tab==0&&a.link==null&&!a.connecting&&a.networkGranted();}
    private boolean valid(int id){return epoch==id&&here();}
    void update(){
        a.ui.removeCallbacks(tick);
        if(!here()){pause();return;}
        if(manualPending){manualPending=false;search(true);return;}
        if((automatic()||receive())&&!scanning&&shown==null)a.ui.post(tick);
    }
    void pause(){
        epoch++;a.ui.removeCallbacks(tick);scanning=false;a.discovering=false;
        PhoneEndpoint p=endpoint;
        if(p!=null)p.hide();
        dismiss(true);
        a.nearby.clear();status="";
    }
    void close(){
        pause();
        PhoneEndpoint p;
        synchronized(this){p=endpoint;endpoint=null;}
        if(p!=null)p.close();
    }
    private void changed(){
        pause();a.discoverNote="";a.updateNearby();update();
    }
    void manual(){
        a.localNetwork(()->{
            if(!a.foreground)manualPending=true;
            else search(true);
        });
    }
    private void later(){
        if(!here()||shown!=null)return;
        a.ui.removeCallbacks(tick);
        if(automatic()||receive())a.ui.postDelayed(tick,automatic()?4700:10000);
    }
    void renderIdentity(){
        TextView t=a.page.findViewWithTag("nearIdentity");
        if(t==null)return;
        PhoneEndpoint p=endpoint;
        String title=!PhoneEndpoint.supported()?"此系统可扫码或输入连接码":!a.networkGranted()?"点下方卡片允许本地网络访问":
            !status.isEmpty()?status:!receive()?"已关闭接收申请 · 可在设置中开启":
            p==null?"正在准备本机标识…":"本机  "+p.label();
        if(!title.contentEquals(t.getText()))t.setText(title);
    }
    // Key generation, interface inspection, multicast membership and UDP waits
    // all run off the UI thread. A stale setup may not re-enable visibility.
    private void search(boolean explicit){
        if(!here()||shown!=null||scanning)return;
        boolean query=explicit||automatic(),listen=receive();
        if(!query&&!listen)return;
        int id=++epoch;
        a.ui.removeCallbacks(tick);
        scanning=true;
        if(query&&(explicit||a.nearby.isEmpty()&&a.discoverNote.isEmpty())){
            a.discovering=true;a.updateNearby();
        }
        String name=alias();
        a.async(()->{
            NearbyNetwork n=NearbyNetwork.current(a);
            if(id!=epoch)return null;
            PhoneEndpoint p=endpoint;
            if(p!=null&&(n==null||!p.network.key().equals(n.key())||p.stale())){
                if(p.busy())return null;
                synchronized(this){
                    if(id!=epoch)return null;
                    endpoint=null;
                }
                p.close();p=null;
            }
            if(n==null)throw new Lan.Notice("请连接 Wi-Fi，确认两台设备在同一局域网");
            String warning="";
            if(PhoneEndpoint.supported()&&p==null){
                try{p=new PhoneEndpoint(n,a.getContentResolver(),a.version,budget,this);}
                catch(Exception e){warning="附近连接暂不可用，可改用扫码";}
                synchronized(this){
                    if(id!=epoch){if(p!=null)p.close();return null;}
                    endpoint=p;
                }
            }
            if(p!=null){
                n=p.network;
                long generation=p.generation();
                if(id!=epoch)return null;
                try{p.expose(listen,name,generation);}
                catch(Exception e){p.hide();warning="暂时无法接收申请，可主动搜索";}
                if(id!=epoch)return null;
                if(p.busy())return null;
            }
            String message=warning;
            a.post(()->{if(valid(id)){status=message;renderIdentity();}});
            if(!query)return null;
            return n.discover(p==null?"":p.fp,p!=null,()->id==epoch,rows->a.post(()->{
                if(valid(id)&&shown==null&&a.nearby.isEmpty()){a.nearby=rows;a.updateNearby();}
            }));
        },rows->{
            if(!valid(id))return;
            scanning=false;a.discovering=false;
            if(rows!=null){
                a.nearby=rows;
                a.discoverNote=rows.isEmpty()?"让对方打开同桌并允许接收申请。连接电脑也可以扫码。":"";
            }
            a.updateNearby();later();
        },e->{
            if(!valid(id))return;
            scanning=false;a.discovering=false;a.nearby.clear();
            status="请检查本地网络";a.discoverNote=Lan.describe(e);a.updateNearby();later();
        });
    }
    void settings(Ui.Sheet d){
        Switch sw=toggle(d,"自动搜索附近设备","在「设备」页查找同一局域网的设备",automatic());
        sw.setOnCheckedChangeListener((v,on)->{
            a.settings.edit().putBoolean("nearReceive",receive()).putBoolean("discover",on).apply();changed();
        });
        if(!PhoneEndpoint.supported())return;
        Switch receive=toggle(d,"接收附近设备的申请","仅在未连接时，停留在「设备」页可见",receive());
        receive.setOnCheckedChangeListener((v,on)->{a.settings.edit().putBoolean("nearReceive",on).apply();changed();});
        d.choice(R.drawable.i_smartphone,"本机名称 · "+(alias().isEmpty()?"Android 手机":alias()),INK,()->{
            Ui.Sheet s=a.new Sheet("本机名称");
            EditText field=a.input("Android 手机",false);
            field.setFilters(new InputFilter[]{new InputFilter.LengthFilter(16)});field.setText(alias());
            a.item(s.body,field,10);
            a.item(s.body,a.label("附近设备可见，建议使用昵称。最多 16 个字符，留空恢复默认。"),12);
            a.item(s.body,a.primary(R.drawable.i_smartphone,"保存名称",()->{
                String n=java.text.Normalizer.normalize(field.getText().toString().trim(),java.text.Normalizer.Form.NFC);
                if(!NearbyWire.alias(n)){field.setError("请使用文字、数字、空格、括号、点、短横线或下划线");return;}
                a.settings.edit().putString("nearName",n).apply();s.dismiss();changed();
                if(a.link!=null)a.note("下次连接时使用新名称");
            }),18);s.show();
        });
    }
    private Switch toggle(Ui.Sheet d,String title,String hint,boolean on){
        Switch control=new Switch(a);control.setChecked(on);control.setContentDescription(title);
        LinearLayout row=a.pad(a.row(),4,10);
        a.fill(row,a.pairText(title,hint));a.gap(row,8);a.add(row,control,WRAP,WRAP);
        a.item(d.body,a.tap(row,control::toggle),0);return control;
    }
    void connect(Lan.Device d){
        if(!here()||shown!=null)return;
        PhoneEndpoint p=endpoint;
        if(p==null){a.note("正在更新设备列表，请重试");manual();return;}
        try{
            PhoneEndpoint.Attempt q=p.begin(d);
            TextView code=present(p,q);
            a.io.execute(()->p.dial(q,mark->a.post(()->{
                if(shown==q)code.setText(group(mark));
            })));
        }catch(Exception e){a.note(Lan.describe(e));manual();}
    }
    private static String group(String s){return s.substring(0,3)+" "+s.substring(3);}
    @Override public void review(PhoneEndpoint.Attempt q){
        a.post(()->{
            PhoneEndpoint p=endpoint;
            if(p==null||!p.current(q))return;
            // Never overlay a code confirmation, settings sheet or a system dialog.
            if(!here()||!receive()||q.left()<=0||shown==null&&!a.hasWindowFocus()){p.decide(q,false);return;}
            dismiss(false);present(p,q);
        });
    }
    private TextView present(PhoneEndpoint p,PhoneEndpoint.Attempt q){
        a.ui.removeCallbacks(tick);shown=q;
        a.ui.postDelayed(expire,Math.max(1,q.left()));
        Lan.Device d=q.device;
        Ui.Sheet s=sheet=a.new Sheet(q.incoming?"收到连接申请":"等待对方确认");
        a.item(s.body,a.rowItem(d.phone()?R.drawable.i_smartphone:R.drawable.i_monitor,TEAL,MINT,
            d.label(),d.platform+"  ·  "+d.ip(),null),4);
        TextView code=a.pad(a.text(q.incoming?group(q.mark):"正在连接…",30,DARK,true),8,13);
        code.setGravity(Gravity.CENTER);code.setBackground(a.box(MINT,16));
        code.setAccessibilityLiveRegion(android.view.View.ACCESSIBILITY_LIVE_REGION_POLITE);
        a.item(s.body,code,8);
        a.item(s.body,a.label(q.incoming?"请在 90 秒内核对两端数字，一致才确认。连接后不会自动共享文件。":
            "请让对方在 90 秒内核对数字并确认。无需输入，连接时不会自动共享文件。"),14);
        if(q.incoming){
            LinearLayout buttons=a.row();
            a.fill(buttons,a.btn(0,"拒绝",PINK,RED,s::dismiss));a.gap(buttons,10);
            a.fill(buttons,a.primary(0,"确认连接",()->{
                if(shown!=q||!p.current(q)||!here()||q.left()<=0){s.dismiss();return;}
                p.decide(q,true);buttons.removeAllViews();
                a.fill(buttons,a.btn(0,"正在连接…",MINT,TEAL,null));
            }));a.item(s.body,buttons,20);
        }else a.item(s.body,a.btn(0,"取消连接",WHITE,MUTE,s::dismiss),20);
        s.setOnDismissListener(ignored->{if(shown==q){dismiss(true);later();}});
        s.show();return code;
    }
    private void expire(){
        if(shown==null||endpoint==null||!endpoint.current(shown))return;
        dismiss(true);a.note("申请已过期，请重新连接");later();
    }
    private void dismiss(boolean cancel){
        a.ui.removeCallbacks(expire);
        PhoneEndpoint.Attempt q=shown;Ui.Sheet s=sheet;
        sheet=null;shown=null;
        if(cancel&&q!=null&&endpoint!=null){
            if(q.incoming&&q.decision!=1)endpoint.decide(q,false);
            else endpoint.cancel(q);
        }
        if(s!=null&&s.isShowing())s.dismiss();
    }
    @Override public void result(PhoneEndpoint.Attempt q,Lan link,String error){
        a.post(()->{
            boolean accept=shown==q&&sheet!=null&&sheet.isShowing()&&here();
            if(shown==q)dismiss(false);
            if(!accept){
                if(link!=null)link.close();
            }else if(link!=null&&!link.closed){
                a.joined(link);return;
            }else if(!error.isEmpty())a.note(error);
            later();
        });
    }
    @Override public void ended(Lan link){
        a.post(()->{if(a.link==link){a.leave();a.note("对方已断开或连接已到期");}});
    }
}
