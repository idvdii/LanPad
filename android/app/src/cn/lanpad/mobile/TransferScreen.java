package cn.lanpad.mobile;

import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.os.Build;
import android.text.TextUtils;
import android.view.*;
import android.widget.*;
import java.util.*;
import static cn.lanpad.mobile.TransferState.*;
import static cn.lanpad.mobile.Ui.*;

/** Transfer history is virtualized. Progress ticks only update visible rows. */
final class TransferScreen {
    final MainActivity a;
    final List<Transfers.Job> rows=new ArrayList<>();
    final TextView[] filters=new TextView[3];
    int filter;
    ListView list;
    View empty;
    final BaseAdapter adapter=new BaseAdapter(){
        public int getCount(){return rows.size();}
        public Transfers.Job getItem(int position){return rows.get(position);}
        public long getItemId(int position){return position;}
        public View getView(int position,View recycled,ViewGroup parent){
            Row row=recycled==null?new Row():(Row)recycled.getTag();
            row.bind(getItem(position));return row.outer;
        }
    };

    TransferScreen(MainActivity owner){a=owner;}

    void show(){
        a.header("传输",R.drawable.i_eraser,"清除已结束的记录",this::clear);
        if(a.tasks.jobs.isEmpty()){
            LinearLayout body=a.body();
            LinearLayout intro=a.empty(R.drawable.i_arrowdownup,"还没有传输记录","上传和下载任务会显示在这里。记录只保留在本次运行中。");
            a.item(intro,a.primary(R.drawable.i_folderopen,a.link==null?"去连接":"浏览文件",()->a.show(a.link==null?0:1)),20);
            a.item(body,intro,12);a.localCard(body);return;
        }

        LinearLayout picker=a.pad(a.row(),3,3);
        picker.setBackground(a.box(LINE,16));
        for(int i=0;i<filters.length;i++){
            int which=i;
            TextView button=filters[i]=a.text("",14,MUTE,true);
            button.setMinHeight(a.dp(48));button.setGravity(Gravity.CENTER);
            a.fill(picker,a.tap(button,()->{
                if(which==filter)return;
                filter=which;update();list.setSelection(0);
            }));
        }
        a.add(a.page,picker,MATCH,WRAP,0,16,0,16,4);
        FrameLayout frame=a.fill(a.page,new FrameLayout(a));
        list=new ListView(a);list.setDivider(null);list.setClipToPadding(false);
        list.setPadding(a.dp(16),0,a.dp(16),a.dp(16));list.setSelector(new ColorDrawable(Color.TRANSPARENT));
        LinearLayout footer=a.col();a.localCard(footer);list.addFooterView(footer,null,false);
        list.setAdapter(adapter);frame.addView(list,new FrameLayout.LayoutParams(MATCH,MATCH));
        empty=a.empty(R.drawable.i_circlecheck,"这里没有任务","切回「全部」查看其他传输。");
        frame.addView(empty,new FrameLayout.LayoutParams(MATCH,WRAP,Gravity.CENTER));
        update();
    }

    void clear(){
        int count=a.tasks.jobs.size()-a.tasks.activeCount();
        if(count==0){a.note("没有已结束的传输");return;}
        // Snapshot the selection. A task that finishes during confirmation
        // should not silently lose its record.
        List<Transfers.Job> finished=new ArrayList<>();
        for(Transfers.Job job:a.tasks.jobs)if(!job.pending())finished.add(job);
        a.confirm("清除 "+finished.size()+" 条传输记录？","已保存的文件会保留。清除后，失败的任务需要重新选择文件再传输。","清除",()->{
            a.tasks.jobs.removeAll(new HashSet<>(finished));
            if(a.tab==3)a.show(3);
        });
    }

    void update(){
        if(list==null)return;
        List<Transfers.Job> current=new ArrayList<>(),history=new ArrayList<>();
        int failed=0;
        for(Transfers.Job job:a.tasks.jobs){
            int state=job.status;
            if(state==ACTIVE||state==WAIT)current.add(job);
            else{
                if(state==FAILED)failed++;
                if(filter==0||filter==2&&state==FAILED)history.add(job);
            }
        }
        String[] labels={"全部 "+a.tasks.jobs.size(),"进行中 "+current.size(),"失败 "+failed};
        for(int i=0;i<filters.length;i++){
            TextView b=filters[i];
            if(!labels[i].contentEquals(b.getText()))b.setText(labels[i]);
            if(b.getBackground()==null||b.isSelected()!=(i==filter)){
                b.setSelected(i==filter);
                b.setTextColor(i==filter?TEAL:MUTE);b.setBackground(a.box(i==filter?WHITE:LINE,14));
            }
        }
        if(filter==2)current.clear();
        Collections.reverse(history);current.addAll(history);
        list.setVisibility(current.isEmpty()?View.GONE:View.VISIBLE);
        empty.setVisibility(current.isEmpty()?View.VISIBLE:View.GONE);
        if(!rows.equals(current)){
            rows.clear();rows.addAll(current);adapter.notifyDataSetChanged();
        }else{
            for(int i=0;i<list.getChildCount();i++){
                Object tag=list.getChildAt(i).getTag();
                if(tag instanceof Row){Row row=(Row)tag;row.bind(row.job);}
            }
        }
    }

    final class Row {
        final LinearLayout outer=a.col();
        final ImageView icon=a.tile(R.drawable.i_arrowdown,TEAL,MINT);
        final ImageView action=a.action(R.drawable.i_x,"取消传输",this::act);
        final TextView name=a.one(a.text("",15,INK,true));
        final TextView detail=a.text("",13,MUTE,false);
        final ProgressBar progress=new ProgressBar(a,null,android.R.attr.progressBarStyleHorizontal);
        Transfers.Job job;
        int lastState=NEW;
        boolean lastCanceled;
        Row(){
            outer.setTag(this);
            LinearLayout card=a.pad(a.card(),13,10,4,10),row=a.row(),text=a.col();
            a.add(row,icon,40,40);a.gap(row,11);
            a.item(text,name,0);a.item(text,detail,5);a.fill(row,text);
            a.add(row,action,48,48);a.item(card,row,0);
            progress.setMax(100);a.add(card,progress,MATCH,8,0,0,7,10,1);
            a.item(outer,card,10);
        }
        void act(){
            if(job==null)return;
            if(job.pending()){a.tasks.cancel(job);return;}
            if(job.status==DONE){
                if(!job.upload&&job.destination!=null)a.localTools.saved(job.destination,job.name);
                return;
            }
            if(job.link!=a.link||!job.permitted()){
                a.note("请先让对方确认权限，再重新选择文件");return;
            }
            if(!job.upload&&Build.VERSION.SDK_INT<29)a.files.saveToPhone(job);
            else a.startJobs(Collections.singletonList(job));
        }
        void bind(Transfers.Job value){
            int state=value.status;
            boolean canceling=state==ACTIVE&&value.canceled;
            boolean rebind=job!=value||state!=lastState||lastCanceled!=canceling;
            job=value;lastState=state;lastCanceled=canceling;
            if(!rebind&&state!=ACTIVE)return;
            if(rebind){
                name.setText(job.name);name.setTooltipText(job.name);
                icon.setImageResource(job.upload?R.drawable.i_arrowup:R.drawable.i_arrowdown);
                icon.setColorFilter(state==FAILED?RED:job.upload?BLUE:TEAL);
                icon.setBackground(a.box(state==FAILED?PINK:job.upload?SKY:MINT,13));
                detail.setTextColor(state==FAILED?RED:MUTE);
                progress.setVisibility(state==ACTIVE?View.VISIBLE:View.GONE);
                String label;
                int resource;
                boolean enabled=!canceling;
                if(state==WAIT||state==ACTIVE){
                    resource=R.drawable.i_x;label=canceling?"正在取消":"取消传输";
                }else if(state==DONE){
                    enabled=!job.upload&&job.destination!=null;
                    resource=enabled?R.drawable.i_ellipsis:R.drawable.i_circlecheck;
                    label=enabled?"打开或分享":"已完成";
                }else{
                    enabled=job.link==a.link;
                    resource=R.drawable.i_rotateccw;
                    label=!job.upload&&Build.VERSION.SDK_INT<29?"重新选择保存位置":"重新传输";
                }
                action.setEnabled(enabled);action.setImageResource(resource);
                action.setColorFilter(enabled?INK:state==DONE?TEAL:SOFT);
                action.setVisibility(enabled||state==DONE?View.VISIBLE:View.INVISIBLE);
                action.setContentDescription(label+" · "+job.name);action.setTooltipText(label);
            }
            String summary=job.detail;
            if(state==ACTIVE){
                summary=canceling?"正在取消…":summary+" · "+Transfers.fmt(job.current)
                    +(job.length>=0?" / "+Transfers.fmt(job.length):"");
                progress.setIndeterminate(job.length<0);progress.setProgress(job.percent());
            }else if(state==DONE)summary+=" · "+Transfers.fmt(job.length);
            if(!TextUtils.equals(detail.getText(),summary))detail.setText(summary);
        }
    }
}
