package cn.lanpad.mobile;


import android.app.*;
import android.content.*;
import android.graphics.*;
import android.net.Uri;
import android.os.Build;
import android.text.*;
import android.view.*;
import android.widget.*;
import java.io.*;
import java.text.SimpleDateFormat;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.*;
import okhttp3.*;
import static cn.lanpad.mobile.Ui.*;

final class FileScreen {
    final MainActivity a;
    final List<String> dirs=new ArrayList<>();
    final ArrayList<Entry> all=new ArrayList<>(),visible=new ArrayList<>();
    final LinkedHashSet<Entry> marked=new LinkedHashSet<>();
    String fid="",rootName="",query="";
    int generation,sort;
    boolean loading=false;
    LinearLayout dock;
    View empty;
    ListView list;
    BaseAdapter adapter;
    TextView stat;
    JSONObject folder;
    Transfers.Job waitingSave;
    String problem="";
    FileScreen(MainActivity host){a=host;}
    static final class Entry {
        final String name;
        final boolean dir;
        final long bytes,time;
        Entry(JSONObject obj)throws Exception{
            name=obj.getString("name");dir=obj.getBoolean("dir");
            bytes=obj.optLong("size",-1);time=obj.optLong("time",0);
        }
        String detail(){
            String date=time>0?new SimpleDateFormat("MM-dd HH:mm",Locale.CHINA).format(new Date(time)):"";
            return (dir?"文件夹":Transfers.fmt(bytes))+(date.isEmpty()?"":"   ·   "+date);
        }
    }
    boolean inFolder(){return !fid.isEmpty();}
    String path(){return TextUtils.join("/",dirs);}
    void reset(){fid="";rootName="";dirs.clear();marked.clear();folder=null;waitingSave=null;invalidate();}
    void invalidate(){generation++;query="";all.clear();visible.clear();marked.clear();problem="";loading=false;}
    boolean back(){
        if(!marked.isEmpty()){marked.clear();dock();if(adapter!=null)adapter.notifyDataSetChanged();return true;}
        if(!inFolder())return false;
        if(!dirs.isEmpty()){dirs.remove(dirs.size()-1);invalidate();}else reset();
        a.show(1);return true;
    }
    JSONArray roots(){return a.link==null?null:a.link.info.optJSONArray("folders");}
    void permissionsChanged(){
        if(inFolder()){
            JSONObject active=null;JSONArray f=roots();
            if(f!=null)for(int i=0;i<f.length();i++){JSONObject d=f.optJSONObject(i);if(d!=null&&fid.equals(d.optString("id")))active=d;}
            if(active==null)reset();else folder=active;
        }
        if(a.tab==1)a.show(1);
    }
    void render(){
        if(a.link==null){
            a.header("文件",0,"",null);
            LinearLayout c=a.body(),e=a.empty(R.drawable.i_folderopen,"连接后查看电脑文件","手机可以浏览、预览和下载文件。获得读写权限后，还能把照片和文件发到电脑。");
            a.item(e,a.primary(R.drawable.i_link,"去连接",()->a.show(0)),20);a.item(c,e,12);return;
        }
        if(!inFolder()){rootPage();return;}
        folderPage();
    }
    void rootPage(){
        a.header("电脑文件",R.drawable.i_refreshcw,"刷新授权",()->a.reloadInfo(true));
        LinearLayout c=a.body();
        LinearLayout who=a.pad(a.row(),3,8);a.add(who,a.icon(R.drawable.i_monitor,TEAL),21,21);a.gap(who,8);
        a.fill(who,a.one(a.text(a.link.device(),15,MUTE,true)));a.add(who,a.badge("已连接",TEAL,MINT),WRAP,WRAP);a.item(c,who,0);
        if(!a.shared.isEmpty())sharedHint(c);
        JSONArray f=roots();
        if(f==null||f.length()==0){
            LinearLayout e=a.empty(R.drawable.i_lockkeyhole,"等待电脑开放目录","在电脑上点手机名称旁的设置，将要共享的文件夹改为「只读」或「读写」，这里会自动更新。");
            a.item(e,a.btn(R.drawable.i_refreshcw,"刷新目录",WHITE,TEAL,()->a.reloadInfo(true)),20);a.item(c,e,18);
        }else{
            a.item(c,a.section("共享文件夹",null,null),10);
            LinearLayout card=a.card();
            for(int i=0;i<f.length();i++){
                JSONObject r=f.optJSONObject(i);if(r==null||!r.optString("id").matches("[a-f0-9]{16}"))continue;
                if(card.getChildCount()>0)a.line(card,70);
                String title=r.optString("name","共享文件夹");
                a.item(card,a.rowItem(R.drawable.i_folder,ORANGE,CREAM,title,r.optBoolean("write")?"读写 · 可以上传和下载":"只读 · 可以查看和下载",()->{
                    invalidate();fid=r.optString("id");rootName=title;folder=r;dirs.clear();a.show(1);
                }),0);
            }
            a.item(c,card,3);
        }
        a.item(c,a.section("这部手机",null,null),16);
        LinearLayout offer=a.card();
        ReturnChannel r=a.link.reverse;
        boolean on=r!=null&&r.tree!=null;
        a.item(offer,a.rowItem(R.drawable.i_smartphone,TEAL,MINT,on?"管理手机共享":"共享手机文件夹",on?"仅供电脑读取 · "+r.tree.name:"由你选择，默认关闭",a::phoneFolder),0);a.item(c,offer,2);
    }
    void sharedHint(LinearLayout c){
        LinearLayout v=a.pad(a.row(),14,8,1,8);v.setBackground(a.box(SKY,16));
        a.fill(v,a.text("已选 "+a.shared.size()+" 项，请进入可写目录发送",14,BLUE,true));
        a.add(v,a.action(R.drawable.i_x,"取消待发送文件",()->{a.shared.clear();a.show(1);}),44,44);a.item(c,v,8);
    }
    void folderPage(){
        LinearLayout bar=a.pad(a.row(),6,7,6,3);
        a.add(bar,a.action(R.drawable.i_arrowleft,"上一级",this::back),48,48);
        a.fill(bar,a.one(a.text(dirs.isEmpty()?rootName:dirs.get(dirs.size()-1),21,INK,true)));
        a.add(bar,a.action(R.drawable.i_refreshcw,"刷新目录",()->a.reloadInfo(true)),47,48);
        a.add(bar,a.action(R.drawable.i_ellipsis,"目录菜单",this::menu),47,48);a.item(a.page,bar,0);
        LinearLayout trail=a.pad(a.row(),17,2,18,9);
        TextView path=a.one(a.text("共享文件夹   /   "+rootName+(dirs.isEmpty()?"":"   /   "+TextUtils.join("   /   ",dirs)),13,MUTE,false));path.setEllipsize(TextUtils.TruncateAt.START);
        a.fill(trail,a.tap(path,()->{reset();a.show(1);}));a.gap(trail,8);
        boolean writable=a.link.writable(fid);a.add(trail,a.badge(writable?"读写":"只读",writable?TEAL:MUTE,writable?MINT:LINE),WRAP,WRAP);
        a.item(a.page,trail,0);
        LinearLayout controls=a.pad(a.row(),12,0,0,0);controls.setBackground(a.border(WHITE,LINE,15));
        a.add(controls,a.icon(R.drawable.i_search,MUTE),20,20);EditText search=a.input("搜索当前目录",false);
        search.setBackground(null);search.setMinHeight(a.dp(48));search.setText(query);a.fill(controls,search);
        a.add(controls,a.action(R.drawable.i_arrowdownup,"排序",this::sortMenu),48,48);
        a.add(a.page,controls,MATCH,WRAP,0,16,0,16,0);
        stat=a.pad(a.text("",13,MUTE,false),19,12);a.item(a.page,stat,0);
        FrameLayout frame=a.fill(a.page,new FrameLayout(a));frame.setBackgroundColor(WHITE);
        list=new ListView(a);list.setDivider(null);list.setClipToPadding(false);list.setPadding(0,0,0,a.dp(16));list.setSelector(new android.graphics.drawable.ColorDrawable(Color.TRANSPARENT));
        adapter=new BaseAdapter(){
            public int getCount(){return visible.size();}
            public Entry getItem(int pos){return visible.get(pos);}
            public long getItemId(int pos){return pos;}
            public View getView(int i,View old,ViewGroup parent){return fileRow(getItem(i));}
        };
        list.setAdapter(adapter);frame.addView(list,new FrameLayout.LayoutParams(MATCH,MATCH));
        empty=a.empty(R.drawable.i_inbox,"正在打开…","");frame.addView(empty,new FrameLayout.LayoutParams(MATCH,WRAP,Gravity.CENTER));
        dock=a.pad(a.row(),16,9);dock.setBackgroundColor(WHITE);a.item(a.page,dock,0);dock();
        search.addTextChangedListener(new TextWatcher(){
            public void beforeTextChanged(CharSequence s,int start,int count,int after){}
            public void onTextChanged(CharSequence s,int start,int before,int count){query=s.toString();filter();}
            public void afterTextChanged(Editable s){}
        });
        refresh();
    }
    void dock(){
        if(a.tab!=1||dock==null||a.link==null||!inFolder())return;
        dock.removeAllViews();
        if(!marked.isEmpty()){
            a.add(dock,a.action(R.drawable.i_x,"退出多选",()->{marked.clear();dock();adapter.notifyDataSetChanged();}),48,48);
            a.fill(dock,a.primary(R.drawable.i_download,"下载所选 "+marked.size()+" 项",()->{
                List<Transfers.Job> q=new ArrayList<>();for(Entry e:marked)q.add(job(e));marked.clear();a.startJobs(q);
            }));
        }else if(a.link.writable(fid)){
            if(!a.shared.isEmpty()){
                a.add(dock,a.action(R.drawable.i_x,"取消发送",()->{a.shared.clear();dock();}),48,48);
                a.fill(dock,a.primary(R.drawable.i_send,"发送 "+a.shared.size()+" 项到此目录",()->send(new ArrayList<>(a.shared))));
            }else{
                a.fill(dock,a.primary(R.drawable.i_upload,"上传文件",this::uploadMenu));
                a.gap(dock,10);
                ImageView folderButton=a.action(R.drawable.i_folderplus,"新建文件夹",()->nameDialog(null));folderButton.setBackground(a.box(MINT,14));folderButton.setColorFilter(TEAL);a.add(dock,folderButton,50,50);
            }
        }else a.fill(dock,a.btn(R.drawable.i_lock,"只读 · 如何上传？",BG,MUTE,()->a.note("请在电脑上点手机旁的设置，将本目录权限改为「读写」")));
    }
    void refresh(){
        if(a.tab!=1||!inFolder()||a.link==null)return;
        int current=++generation;
        Lan l=a.link;String id=fid,p=path();loading=true;problem="";filter();
        a.async(()->{
            JSONArray files=l.list(id,p);ArrayList<Entry> copy=new ArrayList<>();
            for(int i=0;i<files.length();i++){
                Entry e=new Entry(files.getJSONObject(i));if(ReturnChannel.safe(e.name))copy.add(e);
            }
            return copy;
        },data->{
            if(l!=a.link||current!=generation)return;
            loading=false;all.clear();all.addAll(data);marked.clear();
            if(a.tab==1){filter();dock();}
        },e->{if(l==a.link&&current==generation){loading=false;all.clear();problem=Lan.describe(e);if(a.tab==1)filter();}});
    }
    void filter(){
        if(stat==null||adapter==null||!inFolder())return;
        visible.clear();
        for(Entry e:all)if(e.name.toLowerCase(Locale.ROOT).contains(query.toLowerCase(Locale.ROOT)))visible.add(e);
        visible.sort((x,y)->{
            if(x.dir!=y.dir)return x.dir?-1:1;
            if(sort==1&&x.time!=y.time)return Long.compare(y.time,x.time);
            if(sort==2&&x.bytes!=y.bytes)return Long.compare(y.bytes,x.bytes);
            return x.name.compareToIgnoreCase(y.name);
        });
        stat.setText(loading?"正在刷新…":visible.size()+" 项  ·  "+new String[]{"名称排序","最近修改","从大到小"}[sort]+(Build.VERSION.SDK_INT>=29&&visible.size()>1?"    长按文件可多选":""));
        adapter.notifyDataSetChanged();
        empty.setVisibility(visible.isEmpty()?View.VISIBLE:View.GONE);
        LinearLayout msg=(LinearLayout)empty;
        ((TextView)msg.getChildAt(1)).setText(loading?"正在打开…":!problem.isEmpty()?"无法读取目录":query.isEmpty()?"这里还没有文件":"没有匹配的文件");
        ((TextView)msg.getChildAt(2)).setText(loading?"":!problem.isEmpty()?problem:!query.isEmpty()?"试试其他关键词":a.link!=null&&a.link.writable(fid)?"点下方「上传文件」开始传输":"刷新后查看电脑的新文件");
    }
    static int symbol(Entry e){
        String m=Transfers.mime(e.name);
        if(e.dir)return R.drawable.i_folder;
        int type=Preview.kind(e.name);
        if(type==Preview.IMAGE||m.startsWith("image/"))return R.drawable.i_fileimage;
        if(type==Preview.VIDEO||m.startsWith("video/"))return R.drawable.i_filevideo;
        if(type==Preview.AUDIO||m.startsWith("audio/"))return R.drawable.i_filemusic;
        if(type!=Preview.NONE)return R.drawable.i_filetext;
        if(m.startsWith("text/")||e.name.matches("(?i).*\\.(docx?|pdf|rtf|md|csv)$"))return R.drawable.i_filetext;
        if(e.name.matches("(?i).*\\.(zip|rar|7z|tar|gz)$"))return R.drawable.i_filearchive;
        return R.drawable.i_file;
    }
    View fileRow(Entry e){
        boolean chosen=marked.contains(e);
        LinearLayout r=a.pad(a.row(),16,12,6,12);r.setBackgroundColor(chosen?MINT:WHITE);r.setMinimumHeight(a.dp(70));
        int icon=symbol(e),fg=e.dir?ORANGE:icon==R.drawable.i_fileimage?TEAL:BLUE,bg=e.dir?CREAM:fg==TEAL?MINT:SKY;
        a.add(r,a.tile(chosen?R.drawable.i_circlecheck:icon,chosen?TEAL:fg,chosen?WHITE:bg),43,43);a.gap(r,12);
        a.fill(r,a.pairText(e.name,e.detail()));
        a.add(r,a.action(R.drawable.i_ellipsis,"更多操作 · "+e.name,()->options(e)),48,48);
        a.tap(r,()->{
            if(!marked.isEmpty()){mark(e);return;}
            if(e.dir){dirs.add(e.name);invalidate();a.show(1);}
            else if(previewable(e))preview(e);else options(e);
        });
        r.setOnLongClickListener(v->{if(Build.VERSION.SDK_INT>=29&&!e.dir)mark(e);else options(e);return true;});
        return r;
    }
    void mark(Entry e){
        if(e.dir){a.note("多选仅支持文件");return;}
        if(!marked.remove(e)){if(marked.size()>=100){a.note("一次最多选择 100 项");return;}marked.add(e);}
        adapter.notifyDataSetChanged();dock();
    }
    void menu(){
        Ui.Sheet s=a.new Sheet("目录操作");
        if(a.link.writable(fid)){
            s.choice(R.drawable.i_folderplus,"新建文件夹",TEAL,()->nameDialog(null));
            s.choice(R.drawable.i_upload,"上传到这里",INK,this::uploadMenu);
        }
        s.choice(R.drawable.i_folderopen,"切换共享目录",INK,()->{reset();a.show(1);});
        s.choice(R.drawable.i_arrowdownup,"排序方式",INK,this::sortMenu);
        s.choice(R.drawable.i_smartphone,"共享手机文件夹",INK,a::phoneFolder);
        s.show();
    }
    void sortMenu(){
        Ui.Sheet s=a.new Sheet("排序方式");
        String[] options={"按名称","最近修改优先","大文件优先"};
        for(int i=0;i<3;i++){int k=i;s.choice(k==sort?R.drawable.i_check:R.drawable.i_arrowdownup,options[i],k==sort?TEAL:MUTE,()->{sort=k;filter();});}s.show();
    }
    void options(Entry e){
        Ui.Sheet s=a.new Sheet(e.name);a.item(s.body,a.label(e.detail()),0);
        if(!e.dir){
            if(previewable(e))s.choice(R.drawable.i_eye,"预览",INK,()->preview(e));
            s.choice(R.drawable.i_download,"下载到手机",TEAL,()->download(e));
        }
        if(a.link.writable(fid)){
            s.choice(R.drawable.i_pencil,"重命名",INK,()->nameDialog(e));
            s.choice(R.drawable.i_trash2,"移到电脑回收目录",RED,()->a.confirm("移到回收目录？","「"+e.name+"」将从电脑共享目录移除，保存在电脑的 .lanpad-trash 中。","确认移除",()->change("delete",e,"")));
        }
        s.show();
    }
    void nameDialog(Entry e){
        Ui.Sheet d=a.new Sheet(e==null?"新建文件夹":"重命名");
        EditText name=a.input("输入名称",false);if(e!=null){name.setText(e.name);name.selectAll();}
        a.item(d.body,name,5);a.item(d.body,a.primary(R.drawable.i_check,e==null?"创建":"保存",()->{
            String n=name.getText().toString().trim();
            if(!ReturnChannel.safe(n)||!Transfers.clean(n).equals(n)){name.setError("请使用有效的文件名");return;}
            d.dismiss();change(e==null?"mkdir":"rename",e,n);
        }),15);d.show();name.requestFocus();
    }
    void change(String op,Entry e,String name){
        Lan l=a.link;
        if(l==null||!l.writable(fid)){a.note("此目录不可写");return;}
        String url="/"+op+Lan.path(fid,e==null?path():Lan.join(path(),e.name))+"&name="+Uri.encode(name);
        a.async(()->l.call(url,true),v->{if(a.link==l){refresh();a.note(op.equals("delete")?"已移到电脑回收目录":"已保存");}},error->a.note(Lan.describe(error)));
    }
    void uploadMenu(){
        Ui.Sheet s=a.new Sheet("上传到当前目录");
        s.choice(R.drawable.i_image,"选择图片和视频",TEAL,()->a.pickUploads(true));
        s.choice(R.drawable.i_file,"选择文件，可多选",INK,()->a.pickUploads(false));s.show();
    }
    void send(ArrayList<Uri> selected){
        if(selected.isEmpty())return;
        Lan l=a.link;String id=fid,dir=path();
        if(l==null||!l.writable(id)){a.note("请选择有读写权限的电脑目录");return;}
        a.async(()->{
            ArrayList<Transfers.Job> jobs=new ArrayList<>();
            for(Uri u:selected){
                Transfers.Local file=new Transfers.Local(a.getContentResolver(),u);
                jobs.add(new Transfers.Job(l,true,id,dir,file.name,file.size,u));
            }
            return jobs;
        },jobs->{
            if(l!=a.link||!l.writable(id))return;
            String message=jobs.size()==1?jobs.get(0).name:"已选 "+jobs.size()+" 个文件";
            a.confirm("发送到 "+l.device()+"？",message+"\n保存位置  "+rootName+(dir.isEmpty()?"":"/"+dir)+"\n重名文件不会被覆盖。","发送",()->{
                if(l==a.link&&l.writable(id)){a.shared.removeAll(selected);a.startJobs(jobs);}
            });
        },e->a.note(Lan.describe(e)));
    }
    Transfers.Job job(Entry e){return new Transfers.Job(a.link,false,fid,path(),e.name,e.bytes,null);}
    void download(Entry e){
        if(!inFolder()||a.link==null){a.note("请重新连接电脑");return;}
        saveToPhone(job(e));
    }
    void saveToPhone(Transfers.Job j){
        if(j.link!=a.link||j.link.closed||j.upload){a.note("请重新连接电脑");return;}
        if(Build.VERSION.SDK_INT>=29){a.startJobs(Collections.singletonList(j));return;}
        waitingSave=j;
        try{a.startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).setType(Transfers.mime(j.name)).addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE,Transfers.clean(j.name)),MainActivity.SAVE);}
        catch(Exception ex){waitingSave=null;a.note("无法打开系统保存窗口");}
    }
    void saveResult(Uri u){
        Transfers.Job j=waitingSave;waitingSave=null;
        if(j==null||j.link!=a.link)return;
        j.destination=u;a.startJobs(Collections.singletonList(j));
    }
    boolean previewable(Entry e){return !e.dir&&Preview.kind(e.name)!=Preview.NONE;}
    void preview(Entry target){
        Lan l=a.link;if(l==null||!inFolder()||!previewable(target))return;
        int kind=Preview.kind(target.name),pos=-1;
        List<Preview.Item> docs=new ArrayList<>();
        for(Entry e:visible){
            if(e.dir||e!=target&&(kind<Preview.IMAGE||kind>Preview.AUDIO||Preview.kind(e.name)!=kind))continue;
            if(e==target)pos=docs.size();
            Transfers.Job j=job(e);
            String url="/download"+Lan.path(fid,Lan.join(path(),e.name));
            docs.add(new Preview.Item(e.name,e.bytes,url,()->saveToPhone(j)));
        }
        if(pos>=0)Preview.open(a,l,docs,pos,false);
    }
}
