package cn.lanpad.mobile;


import android.app.*;
import android.content.*;
import android.graphics.*;
import android.net.Uri;
import android.os.Build;
import android.text.*;
import android.view.*;
import android.view.inputmethod.EditorInfo;
import android.widget.*;
import java.text.SimpleDateFormat;
import java.util.*;
import org.json.*;
import cn.lanpad.mobile.DirectoryIndex.Entry;
import static cn.lanpad.mobile.Ui.*;

final class FileScreen {
    final MainActivity a;
    final List<String> dirs=new ArrayList<>();
    DirectoryIndex index=DirectoryIndex.EMPTY;
    List<Entry> visible=Collections.emptyList();
    final LinkedHashSet<Entry> marked=new LinkedHashSet<>();
    final SimpleDateFormat dateFormat=new SimpleDateFormat("MM-dd HH:mm",Locale.CHINA);
    final Runnable runFilter=this::filter;
    final Runnable runRefresh=this::refresh;
    String fid="",rootName="",query="";
    int generation,sort;
    boolean loading,refreshQueued;
    LinearLayout dock;
    View empty;
    ListView list;
    BaseAdapter adapter;
    TextView stat,sortLabel;
    ImageView clearQuery;
    Transfers.Job waitingSave;
    String problem="";
    FileScreen(MainActivity host){a=host;}
    String detail(Entry e){
        String date=e.time>0?dateFormat.format(new Date(e.time)):"";
        return (e.dir?"文件夹":Transfers.fmt(e.bytes))+(date.isEmpty()?"":"   ·   "+date);
    }
    boolean inFolder(){return !fid.isEmpty();}
    String path(){return TextUtils.join("/",dirs);}
    boolean waitingForFolder;
    void reset(){waitingForFolder=false;fid="";rootName="";dirs.clear();waitingSave=null;invalidate();}
    void invalidate(){
        generation++;query="";index=DirectoryIndex.EMPTY;visible=Collections.emptyList();
        marked.clear();problem="";loading=refreshQueued=false;
        a.ui.removeCallbacks(runFilter);a.ui.removeCallbacks(runRefresh);
        adapter=null;list=null;dock=null;stat=sortLabel=null;clearQuery=null;empty=null;
    }
    boolean back(){
        if(!marked.isEmpty()){marked.clear();dock();describe();if(adapter!=null)adapter.notifyDataSetChanged();return true;}
        if(!inFolder())return false;
        if(!dirs.isEmpty()){dirs.remove(dirs.size()-1);invalidate();}else reset();
        a.show(1);return true;
    }
    JSONArray roots(){return a.link==null?null:a.link.info.optJSONArray("folders");}
    // Only skip the chooser on arrival. Back, explicit directory switching and
    // files received from the system share sheet must keep the user's choice.
    void enterOnlyFolder(){
        waitingForFolder=false;
        JSONArray roots=roots();
        if(!a.shared.isEmpty()||inFolder()||roots==null||roots.length()!=1)return;
        JSONObject folder=roots.optJSONObject(0);
        if(folder==null||!folder.optString("id").matches("[a-f0-9]{16}"))return;
        fid=folder.optString("id");rootName=folder.optString("name","共享文件夹");
    }
    void permissionsChanged(){
        if(waitingForFolder&&a.tab==1)enterOnlyFolder();
        else waitingForFolder=false;
        if(inFolder()){
            JSONObject active=null;JSONArray f=roots();
            if(f!=null)for(int i=0;i<f.length();i++){JSONObject d=f.optJSONObject(i);if(d!=null&&fid.equals(d.optString("id")))active=d;}
            if(active==null)reset();else rootName=active.optString("name",rootName);
        }
        if(a.tab==1)a.show(1);
    }
    void render(){
        if(a.link==null){
            a.header("文件",0,"",null);
            LinearLayout c=a.body(),e=a.empty(R.drawable.i_folderopen,"连接后查看共享文件","连接电脑或安卓手机后，可浏览、预览和下载文件。电脑开放读写权限后，还能向电脑发送照片和文件。");
            a.item(e,a.primary(R.drawable.i_link,"去连接",()->a.show(0)),20);a.item(c,e,12);return;
        }
        if(!inFolder()){rootPage();return;}
        folderPage();
    }
    void rootPage(){
        boolean phone=a.link.phone();
        a.header(phone?"对方的文件":a.link.remote?"远程文件":"电脑文件",R.drawable.i_refreshcw,"刷新授权",()->a.reloadInfo(true));
        LinearLayout c=a.body();
        LinearLayout who=a.pad(a.row(),3,8);a.add(who,a.icon(phone?R.drawable.i_smartphone:R.drawable.i_monitor,TEAL),21,21);a.gap(who,8);
        a.fill(who,a.one(a.text(a.link.device(),15,MUTE,true)));
        a.add(who,a.badge(a.syncFails>=2?"正在重连":"已连接",a.syncFails>=2?ORANGE:TEAL,a.syncFails>=2?CREAM:MINT),WRAP,WRAP);
        a.item(c,who,0);
        if(!a.shared.isEmpty())sharedHint(c);
        JSONArray f=roots();
        waitingForFolder=f==null||f.length()==0;
        if(waitingForFolder){
            LinearLayout e=a.empty(R.drawable.i_lockkeyhole,phone?"等待对方共享文件夹":"等待电脑开放目录",phone?"请对方在手机上点「共享手机文件夹」。共享后，文件夹会自动出现在这里。":a.link.nearby()?"请在电脑左侧点这台手机，再点「向这台手机共享文件夹」。授权后，目录会自动出现在这里。":"在电脑「设置 → 已授权设备」中选择这台手机，给文件夹设置「只读」或「读写」并保存。");
            a.item(e,a.btn(R.drawable.i_refreshcw,"刷新目录",WHITE,TEAL,()->a.reloadInfo(true)),20);a.item(c,e,18);
        }else{
            a.item(c,a.section("共享文件夹",null,null),10);
            LinearLayout card=a.card();
            for(int i=0;i<f.length();i++){
                JSONObject r=f.optJSONObject(i);if(r==null||!r.optString("id").matches("[a-f0-9]{16}"))continue;
                if(card.getChildCount()>0)a.line(card,70);
                String title=r.optString("name","共享文件夹");
                a.item(card,a.rowItem(R.drawable.i_folder,ORANGE,CREAM,title,!phone&&r.optBoolean("write")?"读写 · 可上传、下载、改名和移除":"只读 · 可以查看和下载",()->{
                    invalidate();fid=r.optString("id");rootName=title;dirs.clear();a.show(1);
                }),0);
            }
            a.item(c,card,3);
        }
        if(a.link.remote){
            a.item(c,a.label("本次远程访问仅可查看和下载。需要更换目录时，请在电脑上重新设置。"),16);return;
        }
        a.item(c,a.section("这部手机",null,null),16);
        LinearLayout offer=a.card();
        a.shareRow(offer);a.item(c,offer,2);
    }
    void sharedHint(LinearLayout c){
        LinearLayout v=a.pad(a.row(),14,8,1,8);v.setBackground(a.box(SKY,16));
        JSONArray roots=roots();boolean writable=false;
        if(roots!=null)for(int i=0;i<roots.length();i++){
            JSONObject root=roots.optJSONObject(i);
            if(root!=null&&root.optBoolean("write")){writable=true;break;}
        }
        a.fill(v,a.text("待发送 "+a.shared.size()+" 项。"+(a.link.remote?"远程访问只读，请连接有读写权限的局域网电脑。":a.link.phone()?"手机间请使用文件夹共享，向电脑发送需先连接电脑。":writable?"请选择读写目录。":"请先在电脑上开放一个读写目录。"),14,BLUE,true));
        a.add(v,a.action(R.drawable.i_x,"取消待发送文件",()->{a.shared.clear();a.show(1);}),48,48);a.item(c,v,8);
    }
    void folderPage(){
        LinearLayout bar=a.pad(a.row(),6,7,6,3);
        a.add(bar,a.action(R.drawable.i_arrowleft,"上一级",this::back),48,48);
        a.fill(bar,a.one(a.text(dirs.isEmpty()?rootName:dirs.get(dirs.size()-1),21,INK,true)));
        a.add(bar,a.action(R.drawable.i_refreshcw,"刷新目录",()->a.reloadInfo(true)),48,48);
        a.add(bar,a.action(R.drawable.i_ellipsis,"目录菜单",this::menu),48,48);a.item(a.page,bar,0);
        LinearLayout trail=a.pad(a.row(),17,2,18,9);
        TextView path=a.one(a.text("共享文件夹   /   "+rootName+(dirs.isEmpty()?"":"   /   "+TextUtils.join("   /   ",dirs)),13,MUTE,false));path.setEllipsize(TextUtils.TruncateAt.START);
        a.fill(trail,a.tap(path,()->{reset();a.show(1);}));a.gap(trail,8);
        boolean writable=a.link.writable(fid);a.add(trail,a.badge(writable?"读写":"只读",writable?TEAL:MUTE,writable?MINT:LINE),WRAP,WRAP);
        a.item(a.page,trail,0);
        LinearLayout controls=a.pad(a.row(),12,0,0,0);controls.setBackground(a.border(WHITE,LINE,15));
        a.add(controls,a.icon(R.drawable.i_search,MUTE),20,20);EditText search=a.input("搜索当前目录",false);
        search.setBackground(null);search.setMinHeight(a.dp(48));search.setText(query);search.setSelection(query.length());a.fill(controls,search);
        search.setImeOptions(EditorInfo.IME_ACTION_SEARCH);
        search.setOnEditorActionListener((v,action,key)->{
            if(action!=EditorInfo.IME_ACTION_SEARCH)return false;
            a.ui.removeCallbacks(runFilter);filter();a.quiet();return true;
        });
        clearQuery=a.action(R.drawable.i_x,"清空搜索",()->search.setText(""));
        clearQuery.setVisibility(query.isEmpty()?View.GONE:View.VISIBLE);
        a.add(controls,clearQuery,48,48);
        a.add(a.page,controls,MATCH,WRAP,0,16,0,16,0);
        LinearLayout meta=a.pad(a.row(),18,0,12,0);
        stat=a.one(a.text("",13,MUTE,false));a.fill(meta,stat);
        LinearLayout sortBy=a.pad(a.row(),8,0);
        sortLabel=a.text("",13,TEAL,true);a.add(sortBy,sortLabel,WRAP,WRAP);
        a.gap(sortBy,5);a.add(sortBy,a.icon(R.drawable.i_arrowdownup,TEAL),16,16);
        a.add(meta,a.tap(sortBy,this::sortMenu),WRAP,48);a.item(a.page,meta,0);
        FrameLayout frame=a.fill(a.page,new FrameLayout(a));frame.setBackgroundColor(WHITE);
        list=new ListView(a);list.setDivider(null);list.setClipToPadding(false);list.setPadding(0,0,0,a.dp(16));list.setSelector(new android.graphics.drawable.ColorDrawable(Color.TRANSPARENT));
        adapter=new BaseAdapter(){
            public int getCount(){return visible.size();}
            public Entry getItem(int pos){return visible.get(pos);}
            public long getItemId(int pos){return pos;}
            public View getView(int i,View old,ViewGroup parent){
                Row row=old==null?new Row():(Row)old.getTag();
                row.bind(getItem(i));return row.root;
            }
        };
        list.setAdapter(adapter);frame.addView(list,new FrameLayout.LayoutParams(MATCH,MATCH));
        empty=a.empty(R.drawable.i_inbox,"正在打开…","");frame.addView(empty,new FrameLayout.LayoutParams(MATCH,WRAP,Gravity.CENTER));
        dock=a.pad(a.row(),16,9);dock.setBackgroundColor(WHITE);a.item(a.page,dock,0);dock();
        search.addTextChangedListener(new TextWatcher(){
            public void beforeTextChanged(CharSequence s,int start,int count,int after){}
            public void onTextChanged(CharSequence s,int start,int before,int count){
                query=s.toString();clearQuery.setVisibility(query.isEmpty()?View.GONE:View.VISIBLE);
                a.ui.removeCallbacks(runFilter);
                if(index.rows.size()>3000&&!query.isEmpty())a.ui.postDelayed(runFilter,90);
                else filter();
            }
            public void afterTextChanged(Editable s){}
        });
        filter();refresh();
    }
    void dock(){
        if(a.tab!=1||dock==null||a.link==null||!inFolder())return;
        dock.removeAllViews();
        if(!marked.isEmpty()){
            a.add(dock,a.action(R.drawable.i_x,"退出多选",()->{marked.clear();dock();describe();adapter.notifyDataSetChanged();}),48,48);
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
        }else if(a.link.remote)a.fill(dock,a.btn(R.drawable.i_lock,"远程只读 · 如何下载？",BG,TEAL,()->a.note("点文件名预览，点文件旁的「更多操作」可下载到手机。")));
        else if(a.link.phone())a.fill(dock,a.btn(R.drawable.i_smartphone,a.shareAction(),MINT,TEAL,a::phoneFolder));
        else a.fill(dock,a.btn(R.drawable.i_lock,"只读 · 如何上传？",BG,MUTE,()->a.note("请在电脑「设置 → 已授权设备」里选择这台手机，将目录改为「读写」并保存")));
    }
    void scheduleRefresh(){
        if(a.tab!=1||!inFolder()||a.link==null)return;
        // Coalesce bursts generated by uploads and folder notifications. A running
        // request may predate the last notification, so keep one trailing refresh.
        if(loading){refreshQueued=true;return;}
        a.ui.removeCallbacks(runRefresh);
        a.ui.postDelayed(runRefresh,180);
    }
    void refresh(){
        if(a.tab!=1||!inFolder()||a.link==null)return;
        a.ui.removeCallbacks(runRefresh);
        if(loading){refreshQueued=true;return;}
        int current=++generation,order=sort;
        Lan l=a.link;String id=fid,p=path();loading=true;problem="";filter();
        a.async(()->{
            JSONArray files=l.list(id,p);ArrayList<Entry> copy=new ArrayList<>(files.length());
            for(int i=0;i<files.length();i++){
                JSONObject obj=files.getJSONObject(i);
                String name=obj.getString("name");
                if(ReturnChannel.safe(name))copy.add(new Entry(name,obj.getBoolean("dir"),obj.optLong("size",-1),obj.optLong("time",0)));
            }
            return new DirectoryIndex(copy,order);
        },data->accept(current,data),e->failed(current,e));
    }
    void accept(int current,DirectoryIndex data){
        if(current!=generation)return;
        if(data.order!=sort){
            int order=sort;
            a.async(()->new DirectoryIndex(data.rows,order),sorted->accept(current,sorted),e->failed(current,e));
            return;
        }
        index=data;
        int removed=data.reconcile(marked);
        if(removed>0&&a.tab==1)a.note(removed+" 项已变化，已从选择中移除");
        finish();
    }
    void failed(int current,Exception e){
        if(current!=generation)return;
        index=DirectoryIndex.EMPTY;marked.clear();problem=Lan.describe(e);finish();
    }
    void finish(){
        loading=false;
        if(a.tab==1){filter();dock();}
        if(refreshQueued){refreshQueued=false;scheduleRefresh();}
    }
    void describe(){
        if(stat==null)return;
        String summary=visible.size()+" 项";
        if(!query.isEmpty())summary+=" / 共 "+index.rows.size()+" 项";
        else if(!marked.isEmpty())summary+=" · 已选 "+marked.size()+" 项";
        else if(Build.VERSION.SDK_INT>=29&&visible.size()>1)summary+=" · 长按多选";
        stat.setText(loading?"正在刷新…":summary);
        sortLabel.setText(new String[]{"按名称","最近修改","大文件优先"}[sort]);
    }
    void filter(){
        if(stat==null||adapter==null||!inFolder())return;
        visible=index.find(query);
        describe();
        adapter.notifyDataSetChanged();
        empty.setVisibility(visible.isEmpty()?View.VISIBLE:View.GONE);
        LinearLayout msg=(LinearLayout)empty;
        ((TextView)msg.getChildAt(1)).setText(loading?"正在打开…":!problem.isEmpty()?"无法读取目录":query.isEmpty()?"这里还没有文件":"没有匹配的文件");
        ((TextView)msg.getChildAt(2)).setText(loading?"":!problem.isEmpty()?problem:!query.isEmpty()?"试试其他关键词":a.link!=null&&a.link.writable(fid)?"点下方「上传文件」开始传输":"刷新后查看对方的新文件");
    }
    static int symbol(Entry e){
        if(e.dir)return R.drawable.i_folder;
        int type=e.kind;
        if(type==Preview.TEXT||type==Preview.OFFICE){
            if(e.searchKey.matches(".*\\.(xlsx?|xlsm|ods|csv|tsv|et)"))return R.drawable.i_filespreadsheet;
            return R.drawable.i_filetext;
        }
        String m=type==Preview.NONE?Transfers.mime(e.name):"";
        if(type==Preview.IMAGE||m.startsWith("image/"))return R.drawable.i_fileimage;
        if(type==Preview.VIDEO||m.startsWith("video/"))return R.drawable.i_filevideo;
        if(type==Preview.AUDIO||m.startsWith("audio/"))return R.drawable.i_filemusic;
        if(type!=Preview.NONE)return R.drawable.i_filetext;
        if(m.startsWith("text/")||e.name.matches("(?i).*\\.(docx?|pdf|rtf|md|csv)$"))return R.drawable.i_filetext;
        if(e.name.matches("(?i).*\\.(zip|rar|7z|tar|gz)$"))return R.drawable.i_filearchive;
        return R.drawable.i_file;
    }
    final class Row {
        final LinearLayout root=a.pad(a.row(),16,10,6,10);
        final TextView name=a.text("",16,INK,true),metadata=a.text("",13,MUTE,false);
        final ImageView icon=a.tile(R.drawable.i_file,BLUE,SKY);
        final ImageView more=a.action(R.drawable.i_ellipsis,"更多操作",this::openOptions);
        Entry entry;
        int background;
        Row(){
            root.setTag(this);root.setMinimumHeight(a.dp(70));
            name.setMaxLines(2);name.setEllipsize(TextUtils.TruncateAt.END);
            a.add(root,icon,43,43);a.gap(root,12);
            LinearLayout labels=a.col();
            a.item(labels,name,0);a.item(labels,metadata,5);a.fill(root,labels);
            a.add(root,more,48,48);
            a.tap(root,()->{
                Entry e=entry;
                if(!marked.isEmpty()){mark(e);return;}
                if(e.dir){dirs.add(e.name);invalidate();a.show(1);}
                else if(previewable(e))preview(e);else options(e);
            });
            root.setOnLongClickListener(v->{
                if(Build.VERSION.SDK_INT>=29&&!entry.dir)mark(entry);else openOptions();
                return true;
            });
        }
        void openOptions(){options(entry);}
        void bind(Entry e){
            if(entry!=e){
                entry=e;name.setText(e.name);metadata.setText(detail(e));
                String label="更多操作 · "+e.name;
                more.setContentDescription(label);more.setTooltipText(label);
            }
            boolean chosen=marked.contains(e);
            int image=chosen?R.drawable.i_circlecheck:symbol(e);
            int fg=chosen?TEAL:e.dir?ORANGE:image==R.drawable.i_fileimage||image==R.drawable.i_filespreadsheet?TEAL:BLUE;
            int bg=chosen?WHITE:e.dir?CREAM:fg==TEAL?MINT:SKY;
            root.setActivated(chosen);root.setBackgroundColor(chosen?MINT:WHITE);
            icon.setImageResource(image);icon.setColorFilter(fg);
            if(bg!=background){background=bg;icon.setBackground(a.box(bg,13));}
        }
    }
    void mark(Entry e){
        if(e.dir){a.note("多选仅支持文件");return;}
        if(!marked.remove(e)){if(marked.size()>=100){a.note("一次最多选择 100 项");return;}marked.add(e);}
        adapter.notifyDataSetChanged();describe();dock();
    }
    void menu(){
        Ui.Sheet s=a.new Sheet("目录操作");
        if(a.link.writable(fid)){
            s.choice(R.drawable.i_folderplus,"新建文件夹",TEAL,()->nameDialog(null));
            s.choice(R.drawable.i_upload,"上传到这里",INK,this::uploadMenu);
        }
        s.choice(R.drawable.i_folderopen,a.link.remote?"查看远程目录":"切换共享目录",INK,()->{reset();a.show(1);});
        s.choice(R.drawable.i_arrowdownup,"排序方式",INK,this::sortMenu);
        if(!a.link.remote)s.choice(R.drawable.i_smartphone,a.shareAction(),INK,a::phoneFolder);
        s.show();
    }
    void sortMenu(){
        Ui.Sheet s=a.new Sheet("排序方式");
        String[] options={"按名称","最近修改优先","大文件优先"};
        for(int i=0;i<3;i++){
            int k=i;
            s.choice(k==sort?R.drawable.i_check:R.drawable.i_arrowdownup,options[i],k==sort?TEAL:MUTE,()->{
                if(!inFolder()||sort==k)return;
                sort=k;
                if(!loading){loading=true;accept(++generation,index);}
                describe();
            });
        }
        s.show();
    }
    void options(Entry e){
        if(a.link==null||!inFolder())return;
        Ui.Sheet s=a.new Sheet(e.name);a.item(s.body,a.label(detail(e)),0);
        if(!e.dir){
            if(previewable(e))s.choice(R.drawable.i_eye,"预览",INK,()->preview(e));
            s.choice(R.drawable.i_download,"下载到手机",TEAL,()->download(e));
        }
        if(a.link.writable(fid)){
            s.choice(R.drawable.i_pencil,"重命名",INK,()->nameDialog(e));
            String target=fid,p=path();
            s.choice(R.drawable.i_trash2,"移到电脑回收目录",RED,()->a.confirm("移到回收目录？","「"+e.name+"」将移至共享目录下的 .lanpad-trash 文件夹。","确认移除",()->change(target,p,"delete",e,"")));
        }
        s.show();
    }
    void nameDialog(Entry e){
        String target=fid,p=path();
        Ui.Sheet d=a.new Sheet(e==null?"新建文件夹":"重命名");
        EditText name=a.input("输入名称",false);if(e!=null){name.setText(e.name);name.selectAll();}
        a.item(d.body,name,5);a.item(d.body,a.primary(R.drawable.i_check,e==null?"创建":"保存",()->{
            String n=name.getText().toString().trim();
            if(!ReturnChannel.safe(n)||!Transfers.clean(n).equals(n)){name.setError("请使用有效的文件名");return;}
            d.dismiss();change(target,p,e==null?"mkdir":"rename",e,n);
        }),15);d.show();name.requestFocus();
    }
    void change(String target,String p,String op,Entry e,String name){
        Lan l=a.link;
        if(!target.equals(fid)||!p.equals(path())){a.note("目录已切换，请重新操作");return;}
        if(e!=null&&!index.rows.contains(e)){
            boolean same=false;
            for(Entry row:index.rows){
                if(row.name.equals(e.name)&&row.dir==e.dir&&row.time==e.time&&row.bytes==e.bytes){same=true;break;}
            }
            if(!same){a.note("文件已变化，请重新选择");return;}
        }
        if(l==null||!l.writable(fid)){a.note("此目录不可写");return;}
        String url="/"+op+Lan.path(fid,e==null?path():Lan.join(path(),e.name))+"&name="+Uri.encode(name);
        a.async(()->l.call(url,true),v->{if(a.link==l){scheduleRefresh();a.note(op.equals("delete")?"已移到电脑回收目录":"已保存");}},error->{if(a.link==l)a.note(Lan.describe(error));});
    }
    void uploadMenu(){
        Ui.Sheet s=a.new Sheet("上传到当前目录");
        s.choice(R.drawable.i_image,"选择图片和视频",TEAL,()->a.pickUploads(true));
        s.choice(R.drawable.i_file,"选择文件，可多选",INK,()->a.pickUploads(false));s.show();
    }
    void send(ArrayList<Uri> selected){
        if(selected.isEmpty())return;
        Lan l=a.link;String id=fid,dir=path(),root=rootName;
        if(l==null||!l.writable(id)){a.note("请选择有读写权限的电脑目录");return;}
        a.async(()->{
            ArrayList<Transfers.Job> jobs=new ArrayList<>();
            for(Uri u:selected){
                Transfers.Local file=new Transfers.Local(a.getContentResolver(),u);
                jobs.add(new Transfers.Job(l,true,id,dir,file.name,file.size,u));
            }
            return jobs;
        },jobs->{
            if(l!=a.link)return;
            if(!l.writable(id)){a.note("电脑已收回写入权限，未发送文件");return;}
            String message=jobs.size()==1?jobs.get(0).name:"已选 "+jobs.size()+" 个文件";
            a.confirm("发送到 "+l.device()+"？",message+"\n保存位置  "+root+(dir.isEmpty()?"":"/"+dir)+"\n重名文件不会被覆盖。","发送",()->{
                if(l==a.link&&l.writable(id)){a.shared.removeAll(selected);a.startJobs(jobs);}
                else a.note("连接或写入权限已变化，未发送文件");
            });
        },e->a.note(Lan.describe(e)));
    }
    Transfers.Job job(Entry e){return new Transfers.Job(a.link,false,fid,path(),e.name,e.bytes,null);}
    void download(Entry e){
        if(!inFolder()||a.link==null){a.note("请重新连接设备");return;}
        saveToPhone(job(e));
    }
    void saveToPhone(Transfers.Job j){
        if(j.link!=a.link||j.link.closed||j.upload){a.note("请重新连接设备");return;}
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
    boolean previewable(Entry e){return e.kind!=Preview.NONE;}
    void preview(Entry target){
        Lan l=a.link;if(l==null||!inFolder()||!previewable(target))return;
        int pos=-1;
        String id=fid,dir=path();
        List<Entry> media=new ArrayList<>();
        if(target.kind>=Preview.IMAGE&&target.kind<=Preview.AUDIO){
            for(Entry e:visible){
                if(e.kind!=target.kind)continue;
                if(e==target)pos=media.size();
                media.add(e);
            }
        }else{pos=0;media.add(target);}
        // The current item is the only one that needs a URL and a save action.
        // A large photo album should not allocate a transfer job for every photo.
        List<Preview.Item> docs=new AbstractList<Preview.Item>(){
            public int size(){return media.size();}
            public Preview.Item get(int position){
                Entry e=media.get(position);
                String url="/download"+Lan.path(id,Lan.join(dir,e.name));
                return new Preview.Item(e.name,e.bytes,url,()->saveToPhone(new Transfers.Job(l,false,id,dir,e.name,e.bytes,null)));
            }
        };
        if(pos>=0)Preview.open(a,l,docs,pos,false);
    }
}
