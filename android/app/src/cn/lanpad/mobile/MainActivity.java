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
    Transfers tasks;
    LocalFiles localTools;
    FileScreen files;
    Editor editor;
    LinearLayout outer,layout,page,tabs,transferBox;
    FrameLayout holder;
    TextView transferNum;
    boolean foreground,discovering,connecting,editing;
    int tab=0,scanSerial;
    volatile int attempt;
    String discoverNote="";
    List<Lan.Device> nearby=new ArrayList<>();
    ArrayList<Uri> shared=new ArrayList<>();
    Runnable afterGrant;
    Sheet pending;
    android.content.SharedPreferences settings;
    int syncFails=0;
    boolean syncing;
    String lastFolders="";
    final Runnable heartbeat=new Runnable(){
        public void run(){
            if(foreground&&link!=null&&!syncing)reloadInfo(false);
            ui.postDelayed(this,4200);
        }
    };
    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        Preview.purge(this);
        settings=getSharedPreferences("local",MODE_PRIVATE);
        tasks=new Transfers(this,this::transferChanged);
        localTools=new LocalFiles(this);
        files=new FileScreen(this);
        outer=col();outer.setGravity(Gravity.CENTER_HORIZONTAL);outer.setBackgroundColor(BG);setContentView(outer);edge(outer,false);
        layout=col();add(outer,layout,MATCH,MATCH);
        holder=fill(layout,new FrameLayout(this));
        tabs=row();tabs.setBackgroundColor(WHITE);item(layout,tabs,0);
        adjust();handleIntent(getIntent());show(tab);ui.post(heartbeat);
        if(Build.VERSION.SDK_INT>=33)getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0,this::back);
        if(networkGranted()&&settings.getBoolean("discover",true))ui.postDelayed(()->{if(foreground&&tab==0&&link==null)discover();},400);
    }
    @Override protected void onNewIntent(Intent in){super.onNewIntent(in);setIntent(in);handleIntent(in);show(tab);}
    void handleIntent(Intent in){
        if(in==null)return;
        if("cn.lanpad.mobile.transfers".equals(in.getAction())){tab=3;return;}
        if(!Intent.ACTION_SEND.equals(in.getAction())&&!Intent.ACTION_SEND_MULTIPLE.equals(in.getAction()))return;
        try{
            LinkedHashSet<Uri> items=new LinkedHashSet<>();
            ClipData d=in.getClipData();
            if(d!=null)for(int i=0;i<Math.min(d.getItemCount(),100);i++){Uri u=d.getItemAt(i).getUri();if(acceptable(u))items.add(u);}
            if(Intent.ACTION_SEND.equals(in.getAction())){
                Uri u=in.getParcelableExtra(Intent.EXTRA_STREAM);if(acceptable(u))items.add(u);
            }else{
                ArrayList<Uri> more=in.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if(more!=null)for(Uri u:more)if(acceptable(u)&&items.size()<100)items.add(u);
            }
            if(items.isEmpty()){note("请选择要发送的文件或图片");return;}
            shared.clear();shared.addAll(items);tab=link==null?0:1;
        }catch(Exception invalid){note("暂时无法读取这些文件，请从同桌里选择文件");}
    }
    static boolean acceptable(Uri u){return u!=null&&"content".equals(u.getScheme())&&u.getAuthority()!=null;}
    void adjust(){
        int w=getResources().getDisplayMetrics().widthPixels;
        layout.getLayoutParams().width=w>dp(720)?dp(720):MATCH;layout.requestLayout();
    }
    @Override public void onConfigurationChanged(Configuration c){super.onConfigurationChanged(c);adjust();}
    @Override protected void onResume(){super.onResume();foreground=true;if(link!=null)reloadInfo(false);}
    @Override protected void onPause(){foreground=false;if(preview!=null)preview.pauseMedia();super.onPause();}
    @Override protected void onDestroy(){
        if(preview!=null)preview.dismiss();
        ui.removeCallbacksAndMessages(null);attempt++;scanSerial++;if(dialing!=null)dialing.close();
        if(editor!=null)editor.destroy();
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
        quiet();tab=which;holder.removeAllViews();transferBox=null;
        page=col();holder.addView(page,new FrameLayout.LayoutParams(MATCH,MATCH));
        if(which==0)devices();
        else if(which==1)files.render();
        else if(which==2)docs();
        else transferList();
        nav();
    }
    void nav(){
        tabs.removeAllViews();
        int[] imgs={R.drawable.i_monitorsmartphone,R.drawable.i_folder,R.drawable.i_notebookpen,R.drawable.i_arrowdownup};
        String[] names={"设备","文件","协作","传输"};
        tabs.setPadding(dp(6),dp(7),dp(6),dp(6));tabs.setMinimumHeight(dp(70));
        for(int i=0;i<4;i++){
            int k=i;boolean on=i==tab;
            LinearLayout b=col();b.setGravity(Gravity.CENTER);b.setContentDescription(names[i]);b.setSelected(on);
            FrameLayout top=new FrameLayout(this);if(on)top.setBackground(box(MINT,18));add(b,top,58,32);
            top.addView(icon(imgs[i],on?TEAL:SOFT),new FrameLayout.LayoutParams(dp(23),dp(23),Gravity.CENTER));
            if(i==3){
                transferNum=text("",10,WHITE,true);transferNum.setGravity(Gravity.CENTER);transferNum.setBackground(box(TEAL,10));top.addView(transferNum,new FrameLayout.LayoutParams(dp(17),dp(17),Gravity.RIGHT|Gravity.TOP));countBadge();
            }
            TextView title=text(names[i],12,on?TEAL:MUTE,on);title.setGravity(Gravity.CENTER);item(b,title,4);
            add(tabs,tap(b,()->{if(tab!=k)show(k);else if(k==1)files.refresh();else if(k==0&&link==null)discover();}),0,WRAP,1,0,0,0,0);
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
        gap(bar,7);fill(bar,text("LanPad",14,TEAL,true));
        add(bar,action(R.drawable.i_settings,"设置",this::preferences),48,48);
        item(page,bar,0);
        LinearLayout c=body();
        if(!shared.isEmpty()){
            LinearLayout pendingFiles=pad(row(),14,9,4,9);pendingFiles.setBackground(box(SKY,17));
            add(pendingFiles,icon(R.drawable.i_send,BLUE),22,22);gap(pendingFiles,12);
            LinearLayout summary=pairText(shared.size()+" 个文件待发送",link==null?"连接电脑后选择保存位置":"打开电脑目录后点发送");
            fill(pendingFiles,link==null?summary:tap(summary,()->show(1)));
            add(pendingFiles,action(R.drawable.i_x,"取消待发送文件",()->{shared.clear();show(0);}),48,48);
            item(c,pendingFiles,8);
        }
        if(link!=null){connected(c);return;}
        LinearLayout hero=pad(col(),20,20,20,18);
        GradientDrawable gradient=new GradientDrawable(GradientDrawable.Orientation.TL_BR,new int[]{0xff0c574d,0xff087562});
        gradient.setCornerRadius(dp(23));hero.setBackground(gradient);
        LinearLayout top=row(),left=col();
        item(left,text("连接电脑",25,WHITE,true),0);
        TextView guide=text("在电脑打开「连接信息」\n用手机扫描同桌二维码",14,0xffceeee2,false);guide.setLineSpacing(dp(5),1);item(left,guide,10);
        fill(top,left);LinkArt illustration=add(top,new LinkArt(this),108,93);item(hero,top,0);
        top.addOnLayoutChangeListener((v,x,y,r,b,oldX,oldY,oldR,oldB)->{
            int space=v.getWidth()-(int)Math.ceil(guide.getPaint().measureText("在电脑打开「连接信息」"))-dp(5);
            int width=space<dp(55)?0:Math.min(space,dp(108));
            ViewGroup.LayoutParams lp=illustration.getLayoutParams();
            if(lp.width!=width){lp.width=width;lp.height=Math.round(width*93f/108);illustration.setLayoutParams(lp);}
        });
        item(hero,btn(R.drawable.i_scanline,"扫一扫",LIME,0xff0a4639,this::scan),20);
        item(c,hero,9);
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
        LinearLayout nearTitle=section("附近的电脑",discovering?"搜索中…":"重新搜索",this::discover);nearTitle.getChildAt(1).setTag("searchAgain");item(c,nearTitle,15);
        LinearLayout list=card();list.setTag("nearby");item(c,list,1);nearbyList(list);
        String last=settings.getString("address","");
        if(!last.isEmpty()){
            item(c,section("上次连接","清除",()->{settings.edit().remove("address").remove("device").apply();show(0);}),11);
            LinearLayout lastCard=card();item(lastCard,rowItem(R.drawable.i_monitor,TEAL,MINT,settings.getString("device","电脑"),last+" · 输入新限时码",()->manual(new Lan.Device(last,"","电脑",true))),0);item(c,lastCard,0);
        }
        localCard(c);
        LinearLayout tip=pad(row(),8,16);add(tip,icon(R.drawable.i_shieldcheck,SOFT),17,17);gap(tip,7);
        fill(tip,text("文件直接传到电脑，仅访问获准的目录",12,MUTE,false));item(c,tip,0);
    }
    void localCard(LinearLayout parent){
        LinearLayout tool=card();
        item(tool,rowItem(R.drawable.i_lockkeyhole,BLUE,SKY,"本机文件工具","文件加解密 · 蓝牙与系统分享",localTools::menu),0);
        item(parent,tool,14);
    }
    void nearbyList(LinearLayout list){
        list.removeAllViews();
        if(nearby.isEmpty()){
            boolean permission=!networkGranted();
            String heading=permission?"允许本地网络访问":discovering?"正在查找同桌…":"暂未发现电脑";
            String desc=permission?"允许后可以搜索和连接电脑":discovering?"请确认电脑已开启局域网发现":!discoverNote.isEmpty()?discoverNote:"不同网段也可扫码或粘贴直连码";
            item(list,rowItem(R.drawable.i_radar,TEAL,MINT,heading,desc,permission?this::discover:null),0);
        }else{
            for(Lan.Device d:nearby){
                if(list.getChildCount()>0)line(list,69);
                item(list,rowItem(R.drawable.i_monitor,d.ready?TEAL:MUTE,d.ready?MINT:BG,d.platform+" · "+d.fp.substring(0,8),d.address+(d.ready?"":" · 等待共享"),d.ready?()->manual(d):null),0);
            }
        }
    }
    void updateNearby(){
        if(tab!=0||link!=null)return;
        LinearLayout list=page.findViewWithTag("nearby");
        if(list!=null){nearbyList(list);TextView btn=page.findViewWithTag("searchAgain");if(btn!=null)btn.setText(discovering?"搜索中…":"重新搜索");}
    }
    void connected(LinearLayout c){
        Lan l=link;
        LinearLayout hero=pad(col(),20,21);hero.setBackground(box(DARK,22));
        LinearLayout h=row();add(h,icon(R.drawable.i_monitor,LIME),25,25);gap(h,10);
        fill(h,text("已连接",15,LIME,true));add(h,icon(R.drawable.i_shieldcheck,WHITE),20,20);item(hero,h,0);
        item(hero,one(text(l.device(),24,WHITE,true)),18);item(hero,text(l.address,14,0xffc1e4dc,false),5);
        item(hero,btn(R.drawable.i_folderopen,"浏览电脑文件",LIME,DARK,()->show(1)),20);
        item(c,hero,9);
        item(c,section("本次连接",null,null),15);
        LinearLayout list=card();
        item(list,rowItem(R.drawable.i_notebookpen,BLUE,SKY,"实时文本与文档",l.info.optBoolean("docs")?"已授权，可与电脑同步":"需在电脑上单独授权",()->show(2)),0);
        line(list,70);
        ReturnChannel channel=l.reverse;ReturnChannel.Tree tree=channel==null?null:channel.tree;
        item(list,rowItem(R.drawable.i_smartphone,TEAL,MINT,"共享手机文件夹",tree!=null?(channel.ready?"电脑只读 · ":"正在开启 · ")+tree.name:"仅共享你选中的目录",this::phoneFolder),0);item(c,list,0);
        localCard(c);
        item(c,btn(R.drawable.i_unplug,"断开连接",WHITE,RED,this::askLeave),18);
        item(c,pad(label("如果看不到电脑中的文件，请让对方在设备旁的设置中分配目录权限。"),6,4),10);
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
            else confirm("需要本地网络权限","同桌通过本地网络连接你选择的电脑。可以在应用设置中允许附近设备访问。","打开设置",this::systemSettings);
        }
    }
    void systemSettings(){
        try{startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+getPackageName())));}catch(Exception e){note("请在系统设置中找到同桌");}
    }
    void discover(){
        if(discovering||link!=null)return;
        localNetwork(()->{
            if(discovering||link!=null)return;
            discovering=true;int serial=++scanSerial;discoverNote="";updateNearby();
            async(Lan::discover,result->{if(scanSerial==serial){nearby=result;discovering=false;updateNearby();}},
              e->{if(scanSerial==serial){discovering=false;nearby.clear();discoverNote="请检查 Wi-Fi 或改用扫码连接";updateNearby();}});
        });
    }
    void manual(Lan.Device selected){
        Sheet s=new Sheet("手动连接");
        EditText a=input("电脑地址或带指纹的完整地址",false),p=input("直连码、限时码或自定义码",true);
        p.setFilters(new InputFilter[]{new InputFilter.LengthFilter(250)});a.setFilters(new InputFilter[]{new InputFilter.LengthFilter(250)});
        if(selected!=null){
            a.setText(selected.address);
            item(s.body,label(selected.fp.isEmpty()?"请在电脑「连接信息」中查看新的限时码。":"请确认电脑标识以 "+selected.fp.substring(0,8)+" 开头。"),1);
        }else item(s.body,label("使用直连码时，地址可以留空。请勿粘贴浏览器顶部的管理页地址。"),2);
        item(s.body,text("电脑地址",14,INK,true),18);item(s.body,a,8);
        item(s.body,text("连接码",14,INK,true),17);item(s.body,p,8);
        TextView warning=text("",13,RED,false);warning.setVisibility(View.GONE);item(s.body,warning,8);
        Runnable go=()->{
            try{
                String addr=a.getText().toString().trim();
                if(selected!=null&&!selected.fp.isEmpty()&&addr.equals(selected.address))addr+="#"+selected.fp;
                Lan.Target t=Lan.Target.read(addr,p.getText().toString());
                if(selected!=null&&!selected.fp.isEmpty())Lan.require(t.fingerprint.equals(selected.fp),"连接码与所选电脑不符，请核对标识");
                Runnable begin=()->{s.dismiss();connect(t);};
                if(t.auto)begin.run();else confirm("确认电脑标识","请在目标电脑核对标识 "+t.fingerprint.substring(0,12)+" 后再发送自定义码。","已核对",begin);
            }catch(Exception e){warning.setText(Lan.describe(e));warning.setVisibility(View.VISIBLE);}
        };
        a.setImeOptions(EditorInfo.IME_ACTION_NEXT);
        a.setOnEditorActionListener((v,action,key)->{
            if(action==EditorInfo.IME_ACTION_NEXT||key!=null&&key.getKeyCode()==KeyEvent.KEYCODE_ENTER){
                if(key==null||key.getAction()==KeyEvent.ACTION_DOWN)p.requestFocus();return true;
            }
            return false;
        });
        p.setImeOptions(EditorInfo.IME_ACTION_DONE);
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
            Lan.require(t!=null&&t.length()<260,"剪贴板中没有直连码，请在电脑选择「复制直连码」");
            acceptTicket(t.toString().trim());
        }catch(Exception e){note(Lan.describe(e));}
    }
    void scan(){startActivityForResult(new Intent(this,ScannerActivity.class),SCAN);}
    void acceptTicket(String raw){
        try{
            Lan.Target t=Lan.Target.read("",raw);
            Sheet s=new Sheet("连接这台电脑？");
            item(s.body,rowItem(R.drawable.i_monitor,TEAL,MINT,t.address,"设备标识  "+t.fingerprint.substring(0,12),null),2);
            item(s.body,label("请核对电脑「连接信息」中的标识。连接后，电脑不会自动看到手机文件。"),9);
            item(s.body,primary(R.drawable.i_link,"确认连接",()->{s.dismiss();connect(t);}),18);s.show();
        }catch(Exception e){confirm("无法读取连接信息",Lan.describe(e)+"。可改用电脑提供的地址和限时码。","手动连接",()->manual(null));}
    }
    void connect(Lan.Target t){
        if(connecting||link!=null)return;
        localNetwork(()->login(t));
    }
    void login(Lan.Target target){
        if(link!=null||connecting)return;
        connecting=true;final int id=++attempt;
        Sheet s=new Sheet("正在连接电脑");pending=s;
        LinearLayout l=row();add(l,new ProgressBar(this),35,35);gap(l,16);fill(l,pairText(target.address,"如电脑弹出加入请求，请在电脑上批准并选择文件夹权限。"));item(s.body,l,12);
        item(s.body,btn(0,"取消连接",WHITE,MUTE,s::dismiss),20);
        s.setOnDismissListener(x->{if(attempt==id&&connecting){attempt++;connecting=false;if(dialing!=null)dialing.close();dialing=null;}});
        s.show();
        async(()->{
            Lan temp=new Lan(target);
            if(attempt!=id){temp.close();throw new IOException();}
            dialing=temp;
            try{temp.login(target);return temp;}catch(Exception e){temp.close();throw e;}
        },l1->{
            if(attempt!=id||!s.isShowing()){l1.close();return;}
            connecting=false;dialing=null;s.dismiss();link=l1;syncFails=0;
            lastFolders=String.valueOf(l1.info.optJSONArray("folders"));
            settings.edit().putString("address",l1.address).putString("device",l1.device()).apply();
            files.reset();editor=new Editor(this,l1);editor.start();
            show(1);note("已连接 "+l1.device());
        },e->{
            if(attempt!=id)return;
            connecting=false;dialing=null;s.dismiss();
            Sheet retry=new Sheet("未能连接");
            item(retry.body,label(Lan.describe(e)),4);
            item(retry.body,primary(R.drawable.i_scanline,"重新扫码",()->{retry.dismiss();scan();}),18);
            retry.choice(R.drawable.i_keyboard,"手动输入新连接码",INK,()->manual(new Lan.Device(target.address,"","电脑",true)));
            retry.choice(R.drawable.i_circlehelp,"查看连接帮助",TEAL,this::help);retry.show();
        });
    }
    void reloadInfo(boolean manual){
        Lan l=link;if(l==null||syncing)return;syncing=true;
        async(l::refresh,j->{
            if(link!=l)return;
            syncing=false;syncFails=0;
            String f=String.valueOf(j.optJSONArray("folders"));boolean delta=!f.equals(lastFolders);lastFolders=f;
            boolean rights=editor!=null&&j.optBoolean("docs")!=editor.allowed;
            if(rights)editor.rights(j.optBoolean("docs"));
            if(delta&&preview!=null&&!preview.doc)preview.dismiss();
            if(delta)files.permissionsChanged();
            if((delta||rights)&&tab==0)show(0);
            if(rights&&tab==2)show(2);
            if(manual&&tab==1&&!delta)files.refresh();
        },e->{
            if(link!=l)return;
            syncing=false;
            if(e instanceof Lan.Notice&&"会话结束，请重新连接".equals(e.getMessage())){leave();note("电脑已断开或授权已到期");}
            else{syncFails++;if(manual||syncFails==2)note(Lan.describe(e));}
        });
    }
    void askLeave(){
        String extra=tasks.activeCount()>0?"进行中的传输将取消。":"";
        if(editor!=null&&editor.unsaved)extra+="尚未同步的文档修改可能丢失。";
        confirm("断开与电脑的连接？",extra+"手机文件夹将停止共享。","断开",this::leave);
    }
    void leave(){
        if(preview!=null)preview.dismiss();
        Lan l=link;link=null;syncing=false;
        tasks.cleanup();if(l!=null)l.close();
        if(editor!=null){editor.destroy();editor=null;}
        files.reset();nearby.clear();discovering=false;scanSerial++;
        show(0);
    }
    void phoneFolder(){
        if(link==null)return;
        Sheet d=new Sheet("共享手机文件夹");
        boolean active=link.reverse!=null&&link.reverse.tree!=null;
        item(d.body,label("这台电脑可以浏览和下载所选目录及子目录里的文件，无法上传或删除。请只选择愿意共享的文件夹。断开后自动停止。"),6);
        if(active){
            item(d.body,text(link.reverse.tree.name,18,INK,true),16);
            item(d.body,btn(R.drawable.i_x,"停止共享",PINK,RED,()->{d.dismiss();if(link!=null&&link.reverse!=null)link.reverse.allow(null);}),16);
        }
        item(d.body,primary(R.drawable.i_folder,active?"更换文件夹":"选择只读文件夹",()->{
            d.dismiss();try{startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION),TREE);}catch(Exception e){note("系统不支持文件夹选择");}
        }),13);
        d.show();
    }
    void selectedTree(Uri u){
        Lan l=link;if(l==null)return;
        async(()->new ReturnChannel.Tree(getContentResolver(),u),tree->{
            if(link!=l)return;
            confirm("允许电脑只读访问？","将「"+tree.name+"」及其子目录共享给 "+l.device()+"。","共享",()->{
                if(link!=l)return;
                if(l.reverse!=null){l.reverse.allow(tree);return;}
                try{
                    ReturnChannel ch=new ReturnChannel(getContentResolver(),l,tree,()->post(()->{
                        if(link!=l)return;
                        if(tab==0||(tab==1&&!files.inFolder()))show(tab);
                        if(l.reverse==null)note("手机目录共享已关闭，请检查电脑端是否支持双向连接");
                    }));
                    l.reverse=ch;ch.start();show(0);
                }catch(Exception e){if(l.reverse!=null)l.reverse.stop();note(Lan.describe(e));}
            });
        },e->note(Lan.describe(e)));
    }
    void preferences(){
        Sheet d=new Sheet("设置");
        Switch sw=new Switch(this);sw.setChecked(settings.getBoolean("discover",true));sw.setContentDescription("打开时搜索附近电脑");
        LinearLayout cr=pad(row(),4,10);fill(cr,pairText("打开时搜索附近电脑","仅向局域网发送同桌发现消息"));add(cr,sw,WRAP,WRAP);item(d.body,cr,0);
        sw.setOnCheckedChangeListener((v,on)->{settings.edit().putBoolean("discover",on).apply();if(!on){scanSerial++;discovering=false;nearby.clear();updateNearby();}});
        line(d.body,0);
        d.choice(R.drawable.i_shieldcheck,"权限和隐私",INK,()->{
            Sheet s=new Sheet("权限和隐私");
            item(s.body,label("仅连接你选定的局域网电脑。扫码时使用相机，传输时使用系统文件选择器。连接码和登录凭证不会写入连接历史。"),5);
            item(s.body,label("应用记住上次成功连接的电脑名称和地址。断开后停止文件夹共享，已保存到本机的文件会保留。"),13);
            s.choice(R.drawable.i_settings,"打开系统权限设置",TEAL,this::systemSettings);s.show();
        });
        d.choice(R.drawable.i_lockkeyhole,"本机文件工具",INK,localTools::menu);
        d.choice(R.drawable.i_circlehelp,"连接帮助",INK,this::help);
        if(link!=null)d.choice(R.drawable.i_unplug,"断开连接",RED,this::askLeave);
        d.choice(R.drawable.i_info,"同桌 5.5.0  ·  开源许可",MUTE,()->{
            Sheet s=new Sheet("开源许可");
            try(InputStream in=getAssets().open("licenses.txt")){
                ByteArrayOutputStream buf=new ByteArrayOutputStream();byte[] bytes=new byte[8192];int n;
                while((n=in.read(bytes))!=-1)buf.write(bytes,0,n);
                TextView t=text(buf.toString("UTF-8"),12,MUTE,false);t.setTextIsSelectable(true);item(s.body,t,4);
            }catch(Exception ignored){item(s.body,label("LanPad Android"),0);}s.show();
        });d.show();
    }
    void help(){
        Sheet d=new Sheet("怎样连接电脑？");
        String[][] help={{"01  打开电脑端同桌","选择共享文件夹，点右上角「连接信息」。"},{"02  手机扫码或粘贴","手机连 Wi-Fi 后扫描二维码，或粘贴电脑复制的直连码。跨网段时，手机须能直接访问电脑。"},{"03  在电脑上审批","目录默认不可见。选择只读可下载，选择读写可上传。勾选文档权限后可同步实时文本。"},{"04  从手机发送","在文件或相册里选择「分享 → 同桌」，然后选择可写目录并确认。"}};
        for(String[] h:help)item(d.body,pairText(h[0],h[1]),14);d.show();
    }
    void docs(){
        if(editor==null||!link.info.optBoolean("docs")){
            header("协作",0,"",null);LinearLayout c=body();
            LinearLayout empty=empty(R.drawable.i_notebookpen,link==null?"让文字在两端同步":"等待电脑授权",link==null?"连接后，手机和电脑可以一起编辑实时文本与文档。":"请在电脑端的授权设置中打开「实时文本、全部文档和附件」。");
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
        if(localTools.activityResult(req,result,d)||result!=RESULT_OK||d==null)return;
        Uri u=d.getData();
        if(req==SCAN){String raw=d.getStringExtra("ticket");if(raw!=null&&link==null)acceptTicket(raw);return;}
        if(link==null)return;
        if(req==TREE&&acceptable(u)){selectedTree(u);return;}
        if(req==UPLOAD||req==ALBUM){
            LinkedHashSet<Uri> picked=new LinkedHashSet<>();
            if(acceptable(u))picked.add(u);
            ClipData clip=d.getClipData();
            if(clip!=null)for(int i=0;i<Math.min(100,clip.getItemCount());i++){Uri x=clip.getItemAt(i).getUri();if(acceptable(x))picked.add(x);}
            files.send(new ArrayList<>(picked));
        }
    }
    void startJobs(List<Transfers.Job> jobs){
        if(jobs.isEmpty())return;
        if(Build.VERSION.SDK_INT>=33&&checkSelfPermission("android.permission.POST_NOTIFICATIONS")!=PackageManager.PERMISSION_GRANTED&&!settings.getBoolean("noticeAsked",false)){
            settings.edit().putBoolean("noticeAsked",true).apply();requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"},40);
        }
        for(Transfers.Job j:jobs)tasks.enqueue(j);show(3);
    }
    void transferChanged(){
        if(isDestroyed())return;countBadge();
        if(tab==3&&transferBox!=null)renderTransfers();
        if(tab==1&&tasks.activeCount()==0&&link!=null)files.refresh();
    }
    void transferList(){
        header("传输",R.drawable.i_eraser,"清除已结束的记录",()->{tasks.jobs.removeIf(j->!j.pending());renderTransfers();});
        transferBox=body();renderTransfers();
    }
    void renderTransfers(){
        LinearLayout l=transferBox;if(l==null)return;l.removeAllViews();
        if(tasks.jobs.isEmpty()){
            LinearLayout e=empty(R.drawable.i_arrowdownup,"还没有传输记录","上传和下载任务会显示在这里。记录只保留在本次运行中。");
            item(e,primary(R.drawable.i_folderopen,link==null?"去连接":"浏览文件",()->show(link==null?0:1)),20);item(l,e,12);localCard(l);return;
        }
        item(l,label(tasks.activeCount()>0?"正在处理 "+tasks.activeCount()+" 个任务":"本次传输 · "+tasks.jobs.size()+" 项"),2);
        for(Transfers.Job j:tasks.jobs){
            LinearLayout card=pad(card(),15,14),r=row();
            int color=j.status==Transfers.FAILED?RED:j.upload?BLUE:TEAL;
            add(r,tile(j.upload?R.drawable.i_arrowup:R.drawable.i_arrowdown,color,j.upload?SKY:MINT),40,40);gap(r,11);
            LinearLayout t=col();item(t,one(text(j.name,15,INK,true)),0);
            String detail=j.status==Transfers.ACTIVE?j.detail+"  "+Transfers.fmt(j.current)+" / "+Transfers.fmt(j.length):j.detail;
            item(t,text(detail,12,j.status==Transfers.FAILED?RED:MUTE,false),6);
            fill(r,t);
            if(j.pending())add(r,action(R.drawable.i_x,"取消传输",()->{j.cancel();renderTransfers();countBadge();}),48,48);
            else if(j.status==Transfers.DONE){
                if(!j.upload&&j.destination!=null)add(r,action(R.drawable.i_ellipsis,"打开或分享 · "+j.name,()->localTools.saved(j.destination,j.name)),48,48);
                else add(r,icon(R.drawable.i_circlecheck,TEAL),22,22);
            }else if(j.link==link){
                boolean choose=!j.upload&&Build.VERSION.SDK_INT<29;
                add(r,action(R.drawable.i_rotateccw,choose?"重新选择保存位置":"重新传输",()->{
                    if(j.pending()||j.link!=link)return;
                    if(choose)files.saveToPhone(j);else startJobs(Collections.singletonList(j));
                }),48,48);
            }
            item(card,r,0);
            if(j.status==Transfers.ACTIVE){
                ProgressBar p=new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);p.setMax(100);p.setProgress(j.percent());p.setIndeterminate(j.length<0);
                add(card,p,MATCH,7,0,0,10,0,0);
            }
            item(l,card,10);
        }
        localCard(l);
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
