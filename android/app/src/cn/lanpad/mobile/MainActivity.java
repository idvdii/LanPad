package cn.lanpad.mobile;


import android.app.*;
import android.content.*;
import android.content.pm.*;
import android.content.res.*;
import android.graphics.*;
import android.graphics.drawable.*;
import android.net.*;
import android.os.*;
import android.provider.Settings;
import android.text.*;
import android.view.*;
import android.view.inputmethod.*;
import android.widget.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;

public final class MainActivity extends Ui {
    static final int SCAN=101,UPLOAD=102,SAVE=103,TREE=104,ALBUM=105,ATTACH=106;
    final Handler ui=new Handler(Looper.getMainLooper());
    final ExecutorService io=Executors.newFixedThreadPool(5);
    volatile Lan link;
    volatile Preview preview;
    volatile Lan dialing;
    String version="unknown";
    Transfers tasks;
    LocalFiles localTools;
    FileScreen files;
    Editor editor;
    LinearLayout outer,layout,page,tabs;
    TransferScreen transferScreen;
    FrameLayout holder;
    TextView transferNum,networkWarning;
    boolean foreground,discovering,connecting,manualRefresh;
    int tab=0;
    final NearbyPanel near=new NearbyPanel(this);
    final RemotePanel remote=new RemotePanel(this);
    Lan pickingTree;
    volatile int attempt;
    String discoverNote="",renderedDevices="";
    private static final int NEARBY_PREVIEW=2;
    private boolean showAllNearby;
    List<Lan.Device> nearby=new ArrayList<>();
    ArrayList<Uri> shared=new ArrayList<>();
    Runnable afterGrant;
    android.content.SharedPreferences settings;
    int syncFails=0;
    boolean syncing;
    String lastFolders="";
    final Runnable heartbeat=new Runnable(){
        public void run(){
            if(!foreground)return;
            if(link!=null&&!syncing)reloadInfo(false);
            ui.postDelayed(this,link!=null&&link.phone()&&tab==1&&!files.inFolder()?1800:4200);
        }
    };
    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        try{
            String value=getPackageManager().getPackageInfo(getPackageName(),0).versionName;
            if(value!=null)version=value;
        }catch(PackageManager.NameNotFoundException ignored){}
        Preview.purge(this);
        settings=getSharedPreferences("local",MODE_PRIVATE);
        tasks=new Transfers(this,this::transferChanged);
        localTools=new LocalFiles(this);
        files=new FileScreen(this);
        outer=col();outer.setGravity(Gravity.CENTER_HORIZONTAL);outer.setBackgroundColor(BG);setContentView(outer);edge(outer,false);
        layout=col();add(outer,layout,MATCH,MATCH);
        networkWarning=pad(text("暂时联系不到对方，点此重试",14,ORANGE,true),16,10);
        networkWarning.setBackgroundColor(CREAM);networkWarning.setMinHeight(dp(48));
        networkWarning.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        networkWarning.setVisibility(View.GONE);item(layout,tap(networkWarning,()->reloadInfo(true)),0);
        holder=fill(layout,new FrameLayout(this));
        tabs=row();tabs.setBackgroundColor(WHITE);item(layout,tabs,0);
        adjust();handleIntent(getIntent());show(tab);
        if(Build.VERSION.SDK_INT>=33)getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0,this::back);
    }
    @Override protected void onNewIntent(Intent in){super.onNewIntent(in);setIntent(in);handleIntent(in);show(tab);}
    void handleIntent(Intent in){
        if(in==null)return;
        if(ConnectionService.VIEW.equals(in.getAction())){tab=0;return;}
        if("cn.lanpad.mobile.transfers".equals(in.getAction())){tab=3;return;}
        if(!Intent.ACTION_SEND.equals(in.getAction())&&!Intent.ACTION_SEND_MULTIPLE.equals(in.getAction()))return;
        try{
            LinkedHashSet<Uri> items=new LinkedHashSet<>();
            ClipData d=in.getClipData();
            if(d!=null&&d.getItemCount()>100){note("每次最多发送 100 项，请分批选择");return;}
            if(d!=null)for(int i=0;i<d.getItemCount();i++){Uri u=d.getItemAt(i).getUri();if(acceptable(u))items.add(u);}
            if(Intent.ACTION_SEND.equals(in.getAction())){
                Uri u=in.getParcelableExtra(Intent.EXTRA_STREAM);if(acceptable(u))items.add(u);
            }else{
                ArrayList<Uri> more=in.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if(more!=null&&more.size()>100){note("每次最多发送 100 项，请分批选择");return;}
                if(more!=null)for(Uri u:more)if(acceptable(u))items.add(u);
            }
            if(items.size()>100){note("每次最多发送 100 项，请分批选择");return;}
            if(items.isEmpty()){note("请选择要发送的文件或图片");return;}
            shared.clear();shared.addAll(items);tab=link==null||link.remote?0:1;
        }catch(Exception invalid){note("暂时无法读取这些文件，请从同桌里选择文件");}
    }
    static boolean acceptable(Uri u){return u!=null&&"content".equals(u.getScheme())&&u.getAuthority()!=null;}
    void adjust(){
        int w=getResources().getDisplayMetrics().widthPixels;
        layout.getLayoutParams().width=w>dp(720)?dp(720):MATCH;layout.requestLayout();
    }
    @Override public void onConfigurationChanged(Configuration c){super.onConfigurationChanged(c);adjust();}
    @Override protected void onResume(){
        super.onResume();foreground=true;
        ui.removeCallbacks(heartbeat);heartbeat.run();
        if(link==null){updateNearby();near.update();}
        else if(link.nearby()||link.reverse!=null)ConnectionService.keep(this,link);
    }
    @Override protected void onPause(){
        foreground=false;ui.removeCallbacks(heartbeat);near.pause();
        if(preview!=null)preview.pauseMedia();
        super.onPause();
    }
    void cancelLogin(){
        Lan temp;
        synchronized(this){attempt++;connecting=false;temp=dialing;dialing=null;}
        if(temp!=null)temp.close();
        if(foreground)near.update();
    }
    @Override protected void onDestroy(){
        if(preview!=null)preview.dismiss();
        ui.removeCallbacksAndMessages(null);cancelLogin();near.close();
        if(editor!=null)editor.destroy();
        ConnectionService.end(this,link);
        localTools.destroy();tasks.cleanup();tasks.runner.shutdown();if(link!=null)link.close();io.shutdownNow();
        super.onDestroy();
    }
    @Override public void onBackPressed(){back();}
    void back(){
        if(tab==2&&editor!=null&&editor.inside){editor.back();return;}
        if(tab==1&&files.back())return;
        if(tab!=0){show(0);return;}
        moveTaskToBack(true);
    }
    void post(Runnable f){ui.post(()->{if(!isDestroyed()&&!isFinishing())f.run();});}
    interface Work<T>{T run()throws Exception;}
    interface Result<T>{void done(T result);}
    <T>void async(Work<T> op,Result<T> success,Result<Exception> fail){
        if(io.isShutdown())return;
        io.execute(()->{try{T v=op.run();post(()->success.done(v));}
        catch(Exception e){post(()->fail.done(e));}});
    }
    void show(int which){
        if(isFinishing()||isDestroyed())return;
        quiet();tab=which;holder.removeAllViews();transferScreen=null;
        page=col();holder.addView(page,new FrameLayout.LayoutParams(MATCH,MATCH));
        if(which==0)devices();
        else if(which==1)files.render();
        else if(which==2)docs();
        else {transferScreen=new TransferScreen(this);transferScreen.show();}
        nav();near.update();
    }
    void nav(){
        tabs.removeAllViews();
        int[] imgs={R.drawable.i_monitorsmartphone,R.drawable.i_folder,R.drawable.i_notebookpen,R.drawable.i_arrowdownup};
        String[] names={"设备","文件","协作","传输"};
        tabs.setPadding(dp(6),dp(7),dp(6),dp(6));tabs.setMinimumHeight(dp(70));
        for(int i=0;i<4;i++){
            if(i==2&&link!=null&&link.remote)continue;
            int k=i;boolean on=i==tab;
            LinearLayout b=col();b.setGravity(Gravity.CENTER);b.setContentDescription(names[i]);b.setSelected(on);
            FrameLayout top=new FrameLayout(this);if(on)top.setBackground(box(MINT,18));add(b,top,58,32);
            top.addView(icon(imgs[i],on?TEAL:SOFT),new FrameLayout.LayoutParams(dp(23),dp(23),Gravity.CENTER));
            if(i==3){
                transferNum=text("",10,WHITE,true);transferNum.setGravity(Gravity.CENTER);transferNum.setBackground(box(TEAL,10));top.addView(transferNum,new FrameLayout.LayoutParams(dp(17),dp(17),Gravity.RIGHT|Gravity.TOP));countBadge();
            }
            TextView title=text(names[i],12,on?TEAL:MUTE,on);title.setGravity(Gravity.CENTER);item(b,title,4);
            add(tabs,tap(b,()->{if(tab!=k)show(k);else if(k==1)reloadInfo(true);else if(k==0&&link==null)discover();}),0,WRAP,1,0,0,0,0);
        }
        tabs.setVisibility(whichEditor()?View.GONE:View.VISIBLE);
    }
    boolean whichEditor(){return tab==2&&editor!=null&&editor.inside;}
    void countBadge(){if(transferNum==null)return;int n=tasks.activeCount();transferNum.setText(n>9?"9+":""+n);transferNum.setVisibility(n>0?View.VISIBLE:View.GONE);}
    LinearLayout header(String title,int iconId,String desc,Runnable task){
        LinearLayout t=pad(row(),20,9,8,8);
        fill(t,one(text(title,25,INK,true)));
        if(iconId!=0)add(t,action(iconId,desc,task),48,48);else t.setMinimumHeight(dp(65));
        item(page,t,0);return t;
    }
    LinearLayout body(){
        LinearLayout c=pad(col(),18,4,18,24);
        fill(page,scroll(c));return c;
    }
    void devices(){
        LinearLayout bar=pad(row(),20,10,8,9);
        add(bar,icon(R.drawable.mark,0),34,34);gap(bar,10);add(bar,text("同桌",23,INK,true),WRAP,WRAP);
        gap(bar,7);fill(bar,one(text("LanPad",14,TEAL,true)));
        if(link==null){
            TextView visit=pad(text("远程访问",14,TEAL,true),12,10);
            visit.setGravity(Gravity.CENTER);visit.setMinHeight(dp(48));
            add(bar,tap(visit,remote::open),WRAP,WRAP);
        }
        add(bar,action(R.drawable.i_settings,"设置",this::preferences),48,48);
        item(page,bar,0);
        LinearLayout c=body();
        if(!shared.isEmpty()){
            LinearLayout pendingFiles=pad(row(),14,9,4,9);pendingFiles.setBackground(box(SKY,17));
            add(pendingFiles,icon(R.drawable.i_send,BLUE),22,22);gap(pendingFiles,12);
            LinearLayout summary=pairText(shared.size()+" 个文件待发送",link==null?"连接电脑后选择保存位置":link.remote?"远程只读，请连接可写的局域网电脑":link.phone()?"发送单个文件需要连接电脑":"打开电脑目录后点发送");
            fill(pendingFiles,link==null?summary:tap(summary,()->show(1)));
            add(pendingFiles,action(R.drawable.i_x,"取消待发送文件",()->{shared.clear();show(0);}),48,48);
            item(c,pendingFiles,8);
        }
        if(link!=null){connected(c);return;}
        LinearLayout hero=pad(col(),20,20,20,18);
        GradientDrawable gradient=new GradientDrawable(GradientDrawable.Orientation.TL_BR,new int[]{0xff0c574d,0xff087562});
        gradient.setCornerRadius(dp(23));hero.setBackground(gradient);
        LinearLayout top=row(),left=col();
        item(left,text(PhoneEndpoint.supported()?"连接附近设备":"连接电脑",23,WHITE,true),0);
        TextView guide=text(PhoneEndpoint.supported()?"两端连同一 Wi-Fi，打开同桌\n点设备名称，让对方确认":"电脑点「共享本机文件夹」\n连同一 Wi-Fi，扫电脑上的码",14,0xffceeee2,false);guide.setLineSpacing(dp(5),1);item(left,guide,10);
        fill(top,left);LinkArt illustration=add(top,new LinkArt(this),108,93);item(hero,top,0);
        top.addOnLayoutChangeListener((v,x,y,r,b,oldX,oldY,oldR,oldB)->{
            float widest=0;
            for(String phrase:guide.getText().toString().split("\n"))widest=Math.max(widest,guide.getPaint().measureText(phrase));
            int space=v.getWidth()-(int)Math.ceil(widest)-dp(8);
            int width=space<dp(55)?0:Math.min(space,dp(108));
            ViewGroup.LayoutParams lp=illustration.getLayoutParams();
            if(lp.width!=width){lp.width=width;lp.height=Math.round(width*93f/108);illustration.setLayoutParams(lp);}
        });
        TextView identity=text("",13,LIME,true);identity.setTag("nearIdentity");item(hero,identity,12);
        item(c,hero,6);
        near.renderIdentity();
        LinearLayout nearTitle=section(PhoneEndpoint.supported()?"附近的设备":"附近的电脑",discovering?"搜索中…":"重新搜索",this::discover);
        nearTitle.getChildAt(1).setTag("searchAgain");item(c,nearTitle,10);
        LinearLayout list=card();list.setTag("nearby");renderedDevices="";item(c,list,1);nearbyList(list);
        item(c,section("用电脑上的连接码","连接帮助",this::help),10);
        item(c,primary(R.drawable.i_scanline,"扫一扫",this::scan),0);
        LinearLayout shortcuts=row();
        fill(shortcuts,btn(R.drawable.i_clipboardpaste,"粘贴直连码",WHITE,INK,this::paste));
        gap(shortcuts,10);fill(shortcuts,btn(R.drawable.i_keyboard,"手动连接",WHITE,INK,()->manual(null)));
        item(c,shortcuts,12);
        shortcuts.addOnLayoutChangeListener((v,x,y,r,b,oldX,oldY,oldR,oldB)->{
            LinearLayout pasteButton=(LinearLayout)shortcuts.getChildAt(0);
            TextView caption=(TextView)pasteButton.getChildAt(2);
            boolean fit=pasteButton.getWidth()>=caption.getPaint().measureText(caption.getText().toString())+dp(56);
            for(int col:new int[]{0,2}){
                LinearLayout button=(LinearLayout)shortcuts.getChildAt(col);
                for(int j=0;j<2;j++)button.getChildAt(j).setVisibility(fit?View.VISIBLE:View.GONE);
            }
        });
        String last=settings.getString("address","");
        if(!last.isEmpty()){
            item(c,section("上次连接","清除",()->{settings.edit().remove("address").remove("device").apply();show(0);}),11);
            LinearLayout lastCard=card();item(lastCard,rowItem(R.drawable.i_monitor,TEAL,MINT,settings.getString("device","电脑"),last+" · 输入新限时码",()->manual(new Lan.Device(last,"","电脑",true))),0);item(c,lastCard,0);
        }
        localCard(c);
        LinearLayout tip=pad(row(),8,16);add(tip,icon(R.drawable.i_shieldcheck,SOFT),17,17);gap(tip,7);
        fill(tip,text("连接后，对方不会自动看到手机文件",12,MUTE,false));item(c,tip,0);
    }
    void localCard(LinearLayout parent){
        LinearLayout tool=card();
        item(tool,rowItem(R.drawable.i_lockkeyhole,BLUE,SKY,"本机文件工具","文件加解密 · 蓝牙与系统分享",localTools::menu),0);
        item(parent,tool,14);
    }
    void nearbyList(LinearLayout list){
        // Keep scan and code entry within reach even in a busy network.
        if(nearby.size()<=NEARBY_PREVIEW)showAllNearby=false;
        int count=showAllNearby?nearby.size():Math.min(nearby.size(),NEARBY_PREVIEW);
        StringBuilder key=new StringBuilder().append(nearby.size()).append(':').append(count);
        for(int i=0;i<count;i++){
            Lan.Device d=nearby.get(i);
            key.append('|').append(d.key()).append(d.ready).append(d.nearby).append(d.name);
        }
        String fingerprint=key.toString();
        if(!nearby.isEmpty()&&fingerprint.equals(renderedDevices))return;
        renderedDevices=fingerprint;
        list.removeAllViews();
        if(nearby.isEmpty()){
            boolean permission=!networkGranted(),idle=!near.automatic()&&!discovering&&discoverNote.isEmpty();
            String heading=permission?"允许本地网络访问":discovering?"正在查找同桌…":idle?"点此搜索附近设备":"暂未发现设备";
            String desc=permission?"允许后可以发现和连接同一局域网的设备":discovering?"请让对方也打开同桌":!discoverNote.isEmpty()?discoverNote:near.receive()?"也可以让对方主动连接这台手机":"或用下方的扫一扫连接电脑";
            item(list,rowItem(R.drawable.i_radar,TEAL,MINT,heading,desc,discovering?null:this::discover),0);
        }else{
            for(int i=0;i<count;i++){
                Lan.Device d=nearby.get(i);
                if(i>0)line(list,69);
                if(d.nearby){
                    Runnable connect=()->near.connect(d);
                    LinearLayout row=pad(row(),13,12);
                    add(row,tile(d.phone()?R.drawable.i_smartphone:R.drawable.i_monitor,TEAL,MINT),42,42);gap(row,12);
                    LinearLayout name=pairText(d.label(),d.platform+" · "+d.ip());
                    // A long display name must not truncate the four identifying digits.
                    ((TextView)name.getChildAt(0)).setMaxLines(Integer.MAX_VALUE);
                    fill(row,name);gap(row,8);
                    LinearLayout action=primary(0,"连接",connect);
                    action.setContentDescription("连接 "+d.label());
                    add(row,action,WRAP,WRAP);item(list,tap(row,connect),0);
                }else{
                    item(list,rowItem(R.drawable.i_monitor,d.ready?TEAL:MUTE,d.ready?MINT:BG,d.platform+" · "+deviceMark(d.fp),d.address+(d.ready?" · 需连接码":" · 等待共享"),d.ready?()->manual(d):null),0);
                }
            }
            if(nearby.size()>NEARBY_PREVIEW){
                line(list,0);
                TextView more=text(showAllNearby?"收起列表":"查看全部 "+nearby.size()+" 台设备",14,TEAL,true);
                more.setMinHeight(dp(48));more.setGravity(Gravity.CENTER);
                item(list,tap(more,()->{showAllNearby=!showAllNearby;nearbyList(list);}),0);
            }
        }
    }
    void updateNearby(){
        if(tab!=0||link!=null)return;
        near.renderIdentity();
        LinearLayout list=page.findViewWithTag("nearby");
        if(list!=null){
            nearbyList(list);
            TextView btn=page.findViewWithTag("searchAgain");if(btn!=null)btn.setText(discovering?"搜索中…":"重新搜索");
        }
    }
    void connected(LinearLayout c){
        Lan l=link;
        LinearLayout hero=pad(col(),20,21);hero.setBackground(box(DARK,22));
        LinearLayout h=row();add(h,icon(l.phone()?R.drawable.i_smartphone:R.drawable.i_monitor,LIME),25,25);gap(h,10);
        fill(h,text(syncFails>=2?"正在重连":l.remote?"远程访问 · 只读":"已连接",15,LIME,true));add(h,icon(syncFails>=2?R.drawable.i_wifioff:R.drawable.i_shieldcheck,WHITE),20,20);item(hero,h,0);
        item(hero,one(text(l.device(),24,WHITE,true)),18);item(hero,text(l.address,14,0xffc1e4dc,false),5);
        boolean docsOnly=l.info.optBoolean("docs")&&l.info.optJSONArray("folders")!=null&&l.info.optJSONArray("folders").length()==0&&shared.isEmpty();
        if(docsOnly)item(hero,btn(R.drawable.i_notebookpen,"打开协作文档",LIME,DARK,()->show(2)),20);
        else item(hero,btn(R.drawable.i_folderopen,l.phone()?"浏览对方文件":l.remote||shared.isEmpty()?"浏览电脑文件":"选择文件发送位置",LIME,DARK,()->show(1)),20);
        item(c,hero,9);
        item(c,section("本次连接",null,null),15);
        LinearLayout list=card();
        if(l.remote){
            item(list,rowItem(R.drawable.i_shieldcheck,TEAL,MINT,"设备标识  "+deviceMark(l.pin.match),"仅能浏览、预览和下载电脑指定目录。不会开放手机文件或协作文档。",null),0);
            item(c,list,0);localCard(c);
            item(c,btn(R.drawable.i_unplug,"断开连接",WHITE,RED,this::askLeave),18);
            item(c,pad(label("如需撤销免确认授权，断开后点「远程访问」，再点该电脑旁的删除按钮。"),6,4),10);
            return;
        }
        if(!l.phone()){
            item(list,rowItem(R.drawable.i_notebookpen,BLUE,SKY,"实时文本与文档",l.info.optBoolean("docs")?"可读写全部协作文档和附件":"需在电脑上单独授权",()->show(2)),0);
            line(list,70);
        }
        shareRow(list);item(c,list,0);
        localCard(c);
        item(c,btn(R.drawable.i_unplug,"断开连接",WHITE,RED,this::askLeave),18);
        item(c,pad(label(l.phone()?"看不到文件？请对方点「共享手机文件夹」，选择一个文件夹并确认。":"看不到文件？请让对方在电脑的「设置 → 已授权设备」里选中这台手机，修改文件夹权限并保存。"),6,4),10);
    }
    boolean networkGranted(){return Build.VERSION.SDK_INT<37||checkSelfPermission("android.permission.ACCESS_LOCAL_NETWORK")==PackageManager.PERMISSION_GRANTED;}
    void localNetwork(Runnable job){
        if(networkGranted()){job.run();return;}
        afterGrant=job;requestPermissions(new String[]{"android.permission.ACCESS_LOCAL_NETWORK"},37);
    }
    @Override public void onRequestPermissionsResult(int id,String[] p,int[] status){
        super.onRequestPermissionsResult(id,p,status);
        if(id==37){Runnable job=afterGrant;afterGrant=null;
            if(networkGranted()){if(job!=null)job.run();}
            else confirm("需要本地网络权限","同桌通过本地网络连接你选择的设备。可以在应用设置中允许附近设备访问。","打开设置",this::systemSettings);
        }
    }
    void systemSettings(){
        try{startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+getPackageName())));}catch(Exception e){note("请在系统设置中找到同桌");}
    }
    void discover(){if(!discovering&&link==null)near.manual();}
    static String deviceMark(String fingerprint){
        return fingerprint.substring(0,4)+" "+fingerprint.substring(4,8)+" "+fingerprint.substring(8,12);
    }
    void manual(Lan.Device selected){
        boolean nearbyDevice=selected!=null&&!selected.fp.isEmpty();
        Sheet s=new Sheet(nearbyDevice?"连接附近的电脑":"手动连接");
        EditText a=input("电脑地址或带指纹的完整地址",false),p=input("直连码、限时码或自定义码",true);
        a.setSaveEnabled(false);p.setSaveEnabled(false);
        p.setFilters(new InputFilter[]{new InputFilter.LengthFilter(250)});a.setFilters(new InputFilter[]{new InputFilter.LengthFilter(250)});
        if(selected!=null)a.setText(selected.address);
        if(nearbyDevice){
            item(s.body,rowItem(R.drawable.i_monitor,TEAL,MINT,selected.platform+" · "+deviceMark(selected.fp),selected.address,null),1);
            item(s.body,label("核对电脑「连接信息」里的设备标识，再展开「手动连接」查看限时码。"),10);
        }else{
            item(s.body,label(selected!=null?"请在电脑「连接信息 → 手动连接」查看新的限时码。":"已复制直连码可直接粘贴到连接码栏，无需填地址。请勿使用浏览器顶部的管理页地址。"),2);
            item(s.body,text("电脑地址",14,INK,true),18);item(s.body,a,8);
        }
        item(s.body,text("连接码",14,INK,true),17);item(s.body,p,8);
        TextView warning=text("",13,RED,false);warning.setVisibility(View.GONE);item(s.body,warning,8);
        Runnable go=()->{
            try{
                String addr=a.getText().toString().trim();
                String pass=p.getText().toString().trim();
                if(!nearbyDevice&&(addr.startsWith(RemoteWire.PREFIX)||pass.startsWith(RemoteWire.PREFIX))){
                    String raw=addr.startsWith(RemoteWire.PREFIX)?addr:pass;
                    a.setText("");p.setText("");s.dismiss();remote.accept(raw);return;
                }
                if(nearbyDevice)addr+="#"+selected.fp;
                Lan.Target t=Lan.Target.read(addr,pass);
                if(nearbyDevice)Lan.require(t.fingerprint.equals(selected.fp),"连接码与所选电脑不符，请核对标识");
                Runnable begin=()->{s.dismiss();connect(t);};
                if(t.auto)begin.run();else confirm("确认电脑标识","请在目标电脑核对标识 "+deviceMark(t.fingerprint)+" 后再发送自定义码。","已核对",begin);
            }catch(Exception e){warning.setText(Lan.describe(e));warning.setVisibility(View.VISIBLE);}
        };
        a.setImeOptions(EditorInfo.IME_ACTION_NEXT|EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
        a.setOnEditorActionListener((v,action,key)->{
            if(action==EditorInfo.IME_ACTION_NEXT||key!=null&&key.getKeyCode()==KeyEvent.KEYCODE_ENTER){
                if(key==null||key.getAction()==KeyEvent.ACTION_DOWN)p.requestFocus();return true;
            }
            return false;
        });
        p.setImeOptions(EditorInfo.IME_ACTION_DONE|EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
        p.setOnEditorActionListener((v,action,key)->{
            if(action==EditorInfo.IME_ACTION_DONE||key!=null&&key.getKeyCode()==KeyEvent.KEYCODE_ENTER){
                if(key==null||key.getAction()==KeyEvent.ACTION_DOWN)go.run();return true;
            }
            return false;
        });
        item(s.body,primary(R.drawable.i_link,"连接电脑",go),19);s.show();
    }
    void paste(){
        try{
            android.content.ClipboardManager cm=getSystemService(android.content.ClipboardManager.class);
            ClipData clip=cm.getPrimaryClip();CharSequence t=clip==null||clip.getItemCount()==0?null:clip.getItemAt(0).getText();
            Lan.require(t!=null&&t.length()<260,"剪贴板中没有直连码，请在电脑「连接信息 → 另一台电脑」复制直连码");
            acceptTicket(t.toString().trim());
        }catch(Exception e){note(Lan.describe(e));}
    }
    void scan(){startActivityForResult(new Intent(this,ScannerActivity.class),SCAN);}
    void acceptTicket(String raw){
        if(raw.startsWith(RemoteWire.PREFIX)){remote.accept(raw);return;}
        try{
            Lan.Target t=Lan.Target.read("",raw);
            Sheet s=new Sheet("连接这台电脑？");
            item(s.body,rowItem(R.drawable.i_monitor,TEAL,MINT,t.address,"设备标识  "+deviceMark(t.fingerprint),null),2);
            item(s.body,label("和电脑「连接信息」上方的标识一致再确认。手机文件不会自动共享。"),9);
            item(s.body,primary(R.drawable.i_link,"确认连接",()->{s.dismiss();connect(t);}),18);s.show();
        }catch(Exception e){confirm("无法读取连接信息",Lan.describe(e)+"。可改用电脑提供的地址和限时码。","手动连接",()->manual(null));}
    }
    void connect(Lan.Target t){
        if(connecting||link!=null)return;
        localNetwork(()->login(t));
    }
    void login(Lan.Target target){
        if(link!=null||connecting)return;
        connecting=true;near.pause();final int id=++attempt;
        Sheet s=new Sheet("正在连接电脑");
        LinearLayout l=row();add(l,new ProgressBar(this),35,35);gap(l,16);
        fill(l,pairText(Lan.requestName(),"电脑上的申请设备名"));item(s.body,l,12);
        String tip=shared.isEmpty()?"只看文件选只读，上传需选读写。":"你有待发送的文件，请为目标文件夹选择读写权限。";
        item(s.body,label("请在电脑上核对并批准请求。"+tip),14);
        item(s.body,btn(0,"取消连接",WHITE,MUTE,s::dismiss),20);
        s.setOnDismissListener(x->{if(attempt==id&&connecting)cancelLogin();});
        s.show();
        async(()->{
            Lan temp=new Lan(target,version);
            synchronized(this){
                if(attempt!=id){temp.close();throw new IOException();}
                dialing=temp;
            }
            try{temp.login(target);return temp;}catch(Exception e){temp.close();throw e;}
        },l1->{
            if(attempt!=id||!s.isShowing()){l1.close();return;}
            connecting=false;dialing=null;s.dismiss();joined(l1);
        },e->{
            if(attempt!=id)return;
            connecting=false;dialing=null;s.dismiss();near.update();
            Sheet retry=new Sheet("未能连接");
            item(retry.body,label(Lan.describe(e)),4);
            item(retry.body,primary(R.drawable.i_scanline,"重新扫码",()->{retry.dismiss();scan();}),18);
            retry.choice(R.drawable.i_keyboard,"手动输入新连接码",INK,()->manual(new Lan.Device(target.address,"","电脑",true)));
            retry.choice(R.drawable.i_circlehelp,"查看连接帮助",TEAL,this::help);retry.show();
        });
    }
    void joined(Lan l){
        link=l;syncFails=0;
        if(l.nearby()&&!ConnectionService.keep(this,l))note("系统未允许保持设备连接，请让同桌留在前台");
        lastFolders=String.valueOf(l.info.optJSONArray("folders"));
        if(!l.nearby()&&!l.remote)settings.edit().putString("address",l.address).putString("device",l.device()).apply();
        files.reset();
        if(!l.phone()){
            if(l.nearby()&&!openReturn(l,null)){leave();return;}
            editor=new Editor(this,l);editor.start();
        }
        JSONArray folders=l.info.optJSONArray("folders");
        boolean docsOnly=l.info.optBoolean("docs")&&folders!=null&&folders.length()==0&&shared.isEmpty();
        files.enterOnlyFolder();
        show(docsOnly?2:1);note("已连接 "+l.device());
    }
    void reloadInfo(boolean manual){
        Lan l=link;if(l==null)return;
        manualRefresh|=manual;
        if(syncing)return;
        syncing=true;
        async(l::refresh,j->{
            if(link!=l)return;
            boolean recovered=syncFails>=2,requested=manualRefresh;
            manualRefresh=false;syncing=false;syncFails=0;
            l.info=j;
            networkWarning.setVisibility(View.GONE);
            String f=String.valueOf(j.optJSONArray("folders"));boolean delta=!f.equals(lastFolders);lastFolders=f;
            boolean rights=editor!=null&&j.optBoolean("docs")!=editor.allowed;
            if(rights)editor.rights(j.optBoolean("docs"));
            if(delta||rights)tasks.permissionsChanged();
            if(delta&&preview!=null&&!preview.doc)preview.dismiss();
            boolean openDocs=rights&&j.optBoolean("docs")&&tab==1&&files.waitingForFolder&&shared.isEmpty()
                &&j.optJSONArray("folders")!=null&&j.optJSONArray("folders").length()==0;
            if(delta)files.permissionsChanged();
            if(openDocs||(rights&&tab==2))show(2);
            if((delta||rights||recovered)&&tab==0)show(0);
            if((requested||recovered)&&tab==1&&!delta){
                if(files.inFolder())files.refresh();
                else if(recovered)show(1);
                else note("目录权限已是最新状态");
            }
            if(requested&&tab==2&&!rights&&!j.optBoolean("docs"))note("电脑还未开放文档权限");
        },e->{
            if(link!=l)return;
            boolean requested=manualRefresh;
            manualRefresh=false;syncing=false;
            if(e instanceof Lan.SessionEnded){
                boolean unsaved=editor!=null&&editor.unsaved;
                leave();note("对方已断开或授权已到期"+(unsaved?"，最后的修改可能未保存":""));
            }else{
                syncFails++;
                if(syncFails==2){
                    networkWarning.setVisibility(View.VISIBLE);
                    if(tab==0||tab==1&&!files.inFolder())show(tab);
                    else if(tab==1&&l.phone())files.dock();
                }
                if(requested)note(l.remote?RemoteSession.describe(e):Lan.describe(e));
            }
        });
    }
    void askLeave(){
        String extra=tasks.activeCount()>0?"进行中的传输将取消。":"";
        if(link!=null&&link.remote){
            confirm("断开远程连接？",extra+"已下载的文件会保留。断开不会撤销已批准的免确认授权。","断开",this::leave);
            return;
        }
        if(editor!=null&&editor.unsaved)extra+="尚未同步的文档修改可能丢失。";
        confirm(link!=null&&link.phone()?"断开与手机的连接？":"断开与电脑的连接？",extra+"手机文件夹将停止共享。","断开",this::leave);
    }
    void leave(){
        if(preview!=null)preview.dismiss();
        Lan l=link;link=null;syncing=false;manualRefresh=false;syncFails=0;
        networkWarning.setVisibility(View.GONE);
        ConnectionService.end(this,l);tasks.cleanup();if(l!=null)l.close();
        if(editor!=null){editor.destroy();editor=null;}
        files.reset();pickingTree=null;nearby.clear();discovering=false;discoverNote="";
        show(0);
    }
    ReturnChannel.Tree sharedTree(Lan l){
        PhoneShare direct=l.phoneShare;
        ReturnChannel channel=l.reverse;
        return direct!=null?direct.tree:channel!=null?channel.tree:null;
    }
    String shareAction(){return sharedTree(link)==null?"共享手机文件夹":"管理手机共享";}
    void shareRow(LinearLayout list){
        Lan l=link;if(l==null||l.remote)return;
        ReturnChannel.Tree tree=sharedTree(l);
        ReturnChannel r=l.reverse;
        boolean ready=l.phone()?l.phoneShare!=null&&l.phoneShare.ready():r!=null&&r.ready;
        String desc=tree==null?"只读共享你选中的文件夹，默认关闭":(ready?"对方只读 · ":"正在开启 · ")+tree.name;
        item(list,rowItem(R.drawable.i_smartphone,TEAL,MINT,shareAction(),desc,this::phoneFolder),0);
    }
    void phoneFolder(){
        Lan current=link;if(current==null||current.remote)return;
        Sheet d=new Sheet(shareAction());
        ReturnChannel.Tree tree=sharedTree(current);
        boolean active=tree!=null;
        item(d.body,label("对方可以浏览和下载所选目录及子目录里的文件，无法上传或删除。请只选择愿意共享的文件夹。断开后自动停止。"),6);
        if(active){
            item(d.body,text(tree.name,18,INK,true),16);
            item(d.body,btn(R.drawable.i_x,"停止共享",PINK,RED,()->{
                d.dismiss();
                if(link==current&&sharedTree(current)==tree)applyTree(current,null);
            }),16);
        }
        item(d.body,primary(R.drawable.i_folder,active?"更换文件夹":"选择只读文件夹",()->{
            d.dismiss();if(link!=current){note("连接已变化，请重新选择设备");return;}
            if(!ConnectionService.keep(this,current))note("系统未允许保持设备连接，请尽快选择文件夹");
            try{pickingTree=current;startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION),TREE);}catch(Exception e){pickingTree=null;releasePicker(current);note("系统不支持文件夹选择");}
        }),13);
        d.show();
    }
    void releasePicker(Lan l){
        if(l!=null&&!l.nearby()&&l.reverse==null)ConnectionService.end(this,l);
    }
    void selectedTree(Uri u){
        Lan l=link;if(l==null)return;
        async(()->new ReturnChannel.Tree(getContentResolver(),u),tree->{
            if(link!=l)return;
            new AlertDialog.Builder(this).setTitle(l.phone()?"允许对方只读访问？":"允许电脑只读访问？")
                .setMessage("将「"+tree.name+"」及其子目录共享给 "+l.device()+"。")
                .setPositiveButton("共享",(d,w)->applyTree(l,tree)).setNegativeButton("取消",null)
                .setOnDismissListener(d->releasePicker(l)).show();
        },e->{releasePicker(l);if(link==l)note(Lan.describe(e));});
    }
    void applyTree(Lan l,ReturnChannel.Tree tree){
        if(link!=l||l.closed)return;
        if(l.phone()){
            PhoneShare direct=l.phoneShare;
            if(direct==null||!direct.ready()){note("共享连接已关闭，请重新连接");return;}
            direct.allow(tree);sharingChanged(l);
        }else{
            ReturnChannel prior=l.reverse;
            if(prior!=null&&prior.allow(tree))return;
            if(tree!=null&&!l.nearby())openReturn(l,tree);
        }
    }
    void sharingChanged(Lan l){
        if(link!=l)return;
        ConnectionService.refresh(this,l);releasePicker(l);
        if(!l.phone()&&l.reverse==null){
            if(l.nearby()){leave();note("与电脑的共享连接已断开，请重新连接");return;}
            note("手机目录共享已关闭，请检查电脑端是否支持双向连接");
        }
        if(tab==0||tab==1&&!files.inFolder())show(tab);
        else if(tab==1&&l.phone())files.dock();
    }
    boolean openReturn(Lan l,ReturnChannel.Tree tree){
        if(l.remote)return false;
        try{
            ReturnChannel ch=new ReturnChannel(getContentResolver(),l,tree,()->post(()->sharingChanged(l)));
            l.reverse=ch;ch.start();return true;
        }catch(Exception e){
            ReturnChannel failed=l.reverse;if(failed!=null)failed.stop();
            note(Lan.describe(e));return false;
        }
    }
    void preferences(){
        Sheet d=new Sheet("设置");
        near.settings(d);
        line(d.body,0);
        d.choice(R.drawable.i_shieldcheck,"权限和隐私",INK,()->{
            Sheet s=new Sheet("权限和隐私");
            item(s.body,label("仅连接你确认的设备。开启接收申请后，附近的同桌可以看到本机名称、地址和临时标识。扫码时使用相机，传输时使用系统文件选择器。连接码和登录凭证不会写入连接历史。"),5);
            item(s.body,label("使用连接码时，应用记住上次连接的电脑名称和地址。附近连接不保留历史。附近连接或手机共享期间，切到后台也会保持本次连接。断开后停止共享，已下载的文件会保留。"),13);
            item(s.body,label("远程邀请只用一次。双方都同意免确认后，本机才会加密保存独立授权。断开后可到「远程访问」撤销授权并忘记电脑。"),13);
            s.choice(R.drawable.i_settings,"打开系统权限设置",TEAL,this::systemSettings);s.show();
        });
        d.choice(R.drawable.i_lockkeyhole,"本机文件工具",INK,localTools::menu);
        d.choice(R.drawable.i_circlehelp,"连接帮助",INK,this::help);
        if(link!=null)d.choice(R.drawable.i_unplug,"断开连接",RED,this::askLeave);
        d.choice(R.drawable.i_info,"同桌 "+version+"  ·  开源许可",MUTE,()->{
            Sheet s=new Sheet("开源许可");
            try(InputStream in=getAssets().open("licenses.txt")){
                ByteArrayOutputStream buf=new ByteArrayOutputStream();byte[] bytes=new byte[8192];int n;
                while((n=in.read(bytes))!=-1)buf.write(bytes,0,n);
                TextView t=text(buf.toString("UTF-8"),12,MUTE,false);t.setTextIsSelectable(true);item(s.body,t,4);
            }catch(Exception ignored){item(s.body,label("LanPad Android"),0);}s.show();
        });d.show();
    }
    void help(){
        Sheet d=new Sheet("怎样连接设备？");
        String[][] help={
            {"01  找到对方","两端连入同一局域网，打开新版同桌。手机停留在「设备」页，检查设置里已开启接收申请。免扫码需要 Android 12 或更新系统。"},
            {"02  点一下连接","任意一端点附近设备的「连接」。两端数字一致，收到申请的一方点「确认连接」。无需输入数字。"},
            {"03  再选择文件夹","手机点「共享手机文件夹」，选好后点「共享」。对方只能查看和下载。电脑可在已连接设备上单独共享文件夹或授权协作。"},
            {"没有发现电脑？","电脑点「共享本机文件夹」，打开「连接信息」。手机点「扫一扫」，也可以粘贴直连码。最后在电脑上批准。"},
            {"在外面访问家里的电脑","两端先加入同一个私人网络。手机点「远程访问」，扫描或粘贴电脑生成的远程邀请。首次连接由电脑确认，只能查看和下载文件。"},
            {"向电脑发送文件","电脑需给目标文件夹读写权限，这也会允许改名和删除。手机在文件或相册里选择「分享 → 同桌」，再选择可写目录。"}
        };
        for(String[] h:help)item(d.body,pairText(h[0],h[1]),14);d.show();
    }
    void docs(){
        if(link!=null&&link.remote){show(1);return;}
        if(link!=null&&link.phone()){
            header("协作",0,"",null);LinearLayout c=body();
            LinearLayout empty=empty(R.drawable.i_notebookpen,"当前已连接安卓手机","两部手机可以相互共享文件夹，查看和下载文件。协作文档需要连接电脑。");
            item(empty,primary(R.drawable.i_folder,"查看共享文件",()->show(1)),20);item(c,empty,10);return;
        }
        if(editor==null||!link.info.optBoolean("docs")){
            header("协作",0,"",null);LinearLayout c=body();
            LinearLayout empty=empty(R.drawable.i_notebookpen,link==null?"让文字在两端同步":"等待电脑授权",link==null?"连接后，手机和电脑可以一起编辑实时文本与文档。":"在电脑「设置 → 已授权设备」中选择这台手机，勾选「实时文本、全部文档和附件」并保存。");
            item(empty,primary(R.drawable.i_refreshcw,link==null?"去连接":"刷新授权",()->{if(link==null)show(0);else reloadInfo(true);}),20);item(c,empty,10);return;
        }
        editor.show();
    }
    void pickUploads(boolean images){
        try{
            Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).setType(images?"image/*":"*/*").addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true);
            if(images)i.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"image/*","video/*"}).setType("*/*");
            startActivityForResult(i,images?ALBUM:UPLOAD);
        }catch(Exception e){note("无法打开系统文件选择器");}
    }
    @Override protected void onActivityResult(int req,int result,Intent d){
        super.onActivityResult(req,result,d);
        if(req==ATTACH){
            Uri pick=result==RESULT_OK&&d!=null?d.getData():null;
            if(editor!=null)editor.picked(acceptable(pick)?pick:null);
            return;
        }
        if(req==SAVE){
            Uri target=result==RESULT_OK&&d!=null?d.getData():null;
            if(target!=null&&acceptable(target))files.saveResult(target);
            else files.waitingSave=null;
            return;
        }
        if(req==TREE){
            Lan selected=pickingTree;pickingTree=null;
            if(selected!=null&&selected==link&&result==RESULT_OK&&d!=null&&acceptable(d.getData()))selectedTree(d.getData());
            else releasePicker(selected);
            return;
        }
        if(localTools.activityResult(req,result,d)||result!=RESULT_OK||d==null)return;
        Uri u=d.getData();
        if(req==SCAN){String raw=d.getStringExtra("ticket");if(raw!=null&&link==null)acceptTicket(raw);return;}
        if(link==null)return;
        if((req==UPLOAD||req==ALBUM)&&!link.remote){
            LinkedHashSet<Uri> picked=new LinkedHashSet<>();
            if(acceptable(u))picked.add(u);
            ClipData clip=d.getClipData();
            if(clip!=null&&clip.getItemCount()>100){note("每次最多发送 100 项，请分批选择");return;}
            if(clip!=null)for(int i=0;i<clip.getItemCount();i++){Uri x=clip.getItemAt(i).getUri();if(acceptable(x))picked.add(x);}
            if(picked.size()>100){note("每次最多发送 100 项，请分批选择");return;}
            files.send(new ArrayList<>(picked));
        }
    }
    void startJobs(List<Transfers.Job> jobs){
        if(jobs.isEmpty())return;
        if(Build.VERSION.SDK_INT>=33&&checkSelfPermission("android.permission.POST_NOTIFICATIONS")!=PackageManager.PERMISSION_GRANTED&&!settings.getBoolean("noticeAsked",false)){
            settings.edit().putBoolean("noticeAsked",true).apply();requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"},40);
        }
        for(Transfers.Job j:jobs){
            if(j.link!=link||!j.permitted()){note("对方授权已变化，请重新选择文件");return;}
        }
        for(Transfers.Job j:jobs)tasks.enqueue(j);
        if(!tasks.service&&tasks.activeCount()>0)note("系统暂未允许后台传输，请保持同桌在前台");
        show(3);
    }
    void transferChanged(){
        if(isDestroyed()||isFinishing())return;
        countBadge();
        if(tab==3&&transferScreen!=null)transferScreen.update();
        if(tab==1&&tasks.activeCount()==0&&link!=null)files.scheduleRefresh();
    }
    final class LinkArt extends View {
        LinkArt(Context c){super(c);}
        protected void onDraw(Canvas canvas){
            Paint p=new Paint(Paint.ANTI_ALIAS_FLAG);p.setStrokeCap(Paint.Cap.ROUND);
            canvas.scale(getWidth()/108f,getHeight()/93f);
            p.setColor(0x1ccefa9e);canvas.drawCircle(59,46,44,p);
            p.setColor(0x39b5ecd6);p.setStyle(Paint.Style.STROKE);p.setStrokeWidth(1.2f);canvas.drawCircle(59,46,37,p);
            p.setStyle(Paint.Style.FILL);p.setColor(0xffcff6e8);canvas.drawRoundRect(5,26,79,73,6,6,p);
            p.setColor(0xff1d7364);canvas.drawRoundRect(8,29,76,70,4,4,p);
            p.setColor(0xffc6f4dc);canvas.drawRoundRect(0,72,85,78,3,3,p);
            p.setColor(0xff123f3b);canvas.drawRoundRect(65,33,103,89,8,8,p);
            p.setColor(0xffeffff9);canvas.drawRoundRect(67,35,101,87,7,7,p);
            p.setColor(0xff13483b);canvas.drawRoundRect(78,37,90,40,2,2,p);canvas.drawRoundRect(77,82,91,84,1,1,p);
            p.setStyle(Paint.Style.STROKE);p.setStrokeWidth(2.5f);p.setColor(LIME);
            canvas.drawRect(28,40,41,53,p);p.setColor(WHITE);canvas.drawRect(36,46,49,59,p);
            p.setColor(TEAL);canvas.drawLine(77,61,82,66,p);canvas.drawLine(82,66,92,55,p);
            p.setColor(LIME);p.setStrokeWidth(2.3f);canvas.drawArc(65,10,98,43,221,98,false,p);canvas.drawArc(71,16,92,37,224,92,false,p);canvas.drawPoint(81,23,p);
        }
    }
}
