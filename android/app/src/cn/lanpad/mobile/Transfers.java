package cn.lanpad.mobile;


import android.app.*;
import android.content.*;
import android.database.Cursor;
import android.net.Uri;
import android.os.*;
import android.provider.*;
import android.webkit.MimeTypeMap;
import org.json.*;
import java.io.*;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.*;
import okhttp3.*;

final class Transfers {
    static final int BLOCK=2*1024*1024;
    static final int WAIT=0,ACTIVE=1,DONE=2,FAILED=3,CANCELED=4;
    static final class Job {
        final Lan link;
        final boolean upload;
        final Uri source;
        final String fid,dir;
        volatile Uri destination;
        volatile String name,detail="";
        volatile long length,current,mark,started;
        volatile int status=WAIT;
        volatile boolean canceled;
        volatile Call call;
        volatile long lastPulse;
        String token,etag,attachment;
        Job(Lan l,boolean up,String f,String path,String n,long size,Uri item){
            link=l;upload=up;fid=f;dir=path;name=n;length=size;
            source=up?item:null;destination=up?null:item;
            token=Lan.random(24);
        }
        boolean pending(){return status==WAIT||status==ACTIVE;}
        int percent(){return length>0?(int)Math.min(100,100*current/length):0;}
        void abort()throws IOException{if(link.closed||canceled||Thread.currentThread().isInterrupted())throw new Lan.Notice("传输已取消");}
        void cancel(){canceled=true;Call c=call;if(c!=null)c.cancel();if(status==WAIT){status=CANCELED;detail="已取消";}}
        Response run(Request req)throws Exception{
            abort();call=link.newCall(req);abort();
            Response r=call.execute();
            try{Lan.check(r);return r;}catch(Exception e){r.close();throw e;}
        }
    }
    final Context ctx;
    final ContentResolver resolver;
    final List<Job> jobs=new CopyOnWriteArrayList<>();
    final ExecutorService runner=Executors.newSingleThreadExecutor();
    final Handler ui=new Handler(Looper.getMainLooper());
    final Runnable changed;
    boolean service;
    Transfers(Context context,Runnable update){
        ctx=context.getApplicationContext();resolver=ctx.getContentResolver();changed=update;
    }
    static String mime(String name){
        int i=name.lastIndexOf('.');
        String m=i<0?null:MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substring(i+1).toLowerCase(Locale.ROOT));
        return m==null?"application/octet-stream":m;
    }
    static String clean(String s){
        String n=s==null?"":s.replaceAll("[\\x00-\\x1f<>:\"/\\\\|?*\\u202a-\\u202e\\u2066-\\u2069]","_").trim();
        n=n.replaceAll("^[.]+|[. ]+$","");
        if(n.matches("(?i)^(con|prn|aux|nul|com[1-9]|lpt[1-9])([.].*)?$"))n="_"+n;
        if(n.length()>200)n=n.substring(0,180);
        return n.isEmpty()?"文件-"+System.currentTimeMillis():n;
    }
    static String fmt(long n){
        if(n<0)return "等待获取大小";
        if(n<1024)return n+" B";
        String[] suffix={"KB","MB","GB","TB"};int idx=0;double v=n/1024d;
        while(v>=1024&&idx<suffix.length-1){idx++;v/=1024;}
        return String.format(Locale.US,v>=100?"%.0f %s":"%.1f %s",v,suffix[idx]);
    }
    static final class Local {
        String name;long size;
        Local(ContentResolver r,Uri uri)throws Exception{
            Lan.require(uri!=null&&"content".equals(uri.getScheme()),"请在系统文件选择器中选取文件");
            size=-1;
            try(Cursor c=r.query(uri,new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE},null,null,null)){
                if(c!=null&&c.moveToFirst()){
                    int i=c.getColumnIndex(OpenableColumns.DISPLAY_NAME),j=c.getColumnIndex(OpenableColumns.SIZE);
                    if(i>=0)name=c.getString(i);
                    if(j>=0&&!c.isNull(j))size=c.getLong(j);
                }
            }catch(SecurityException e){
                throw new Lan.Notice("来源应用没有提供读取权限，请在同桌中点「上传文件」重新选择。");
            }
            name=clean(name);
        }
    }
    int activeCount(){int n=0;for(Job j:jobs)if(j.pending()&&!j.canceled)n++;return n;}
    void enqueue(Job j){
        if(!jobs.contains(j))jobs.add(0,j);
        j.canceled=false;j.status=WAIT;j.detail="等待传输";j.call=null;
        if(!service){
            try{ctx.startForegroundService(new Intent(ctx,TransferService.class));service=true;}catch(RuntimeException ignored){}
        }
        runner.execute(()->work(j));
    }
    void cleanup(){
        for(Job j:jobs)if(j.pending())j.cancel();
        ui.post(this::maybeStop);
    }
    private void maybeStop(){
        if(activeCount()==0&&service){ctx.stopService(new Intent(ctx,TransferService.class));service=false;}
    }
    private void pulse(Job j,boolean force){
        long now=SystemClock.elapsedRealtime();
        if(!force&&now-j.lastPulse<260)return;
        j.lastPulse=now;
        ui.post(()->{
            if(service&&j.status==ACTIVE){
                try{ctx.getSystemService(NotificationManager.class).notify(TransferService.NOTICE,TransferService.notification(ctx,(j.upload?"正在上传":"正在下载")+" · "+fmt(j.current)+" / "+fmt(j.length),j.percent(),j.length<=0));}catch(RuntimeException ignored){}
            }
            changed.run();maybeStop();
        });
    }
    private void work(Job j){
        if(j.canceled){pulse(j,true);return;}
        j.status=ACTIVE;j.started=SystemClock.elapsedRealtime();j.current=0;j.detail=j.upload?"正在上传":"正在下载";
        pulse(j,true);
        try{
            j.abort();
            if(j.upload)upload(j);else download(j);
            j.status=DONE;
            j.detail=j.upload?"已上传到电脑":(Build.VERSION.SDK_INT>=29?"已保存到 下载/同桌":"已保存到所选位置");
        }catch(Exception e){
            j.status=j.canceled||j.link.closed?CANCELED:FAILED;
            j.detail=j.status==CANCELED?"已取消":e instanceof SecurityException&&j.upload?"无法读取此文件，请在同桌中点「上传文件」重新选择。":Lan.describe(e);
        }finally{j.call=null;pulse(j,true);}
    }
    JSONObject chunk(Job j,String action,byte[] block,int count)throws Exception{
        String route="/chunks"+Lan.path(j.fid,j.dir)+"&op="+action;
        if(action.equals("start"))route+="&name="+Uri.encode(j.name)+"&total="+j.length;
        if(block!=null)route+="&offset="+j.current;
        Request.Builder b=j.link.request(route).header("X-Transfer",j.token);
        if(block!=null){
            MessageDigest md=MessageDigest.getInstance("SHA-256");md.update(block,0,count);
            b.header("X-Digest",Lan.hex(md.digest())).post(RequestBody.create(block,Lan.BIN,0,count));
        }else b.post(Lan.EMPTY);
        try(Response r=j.run(b.build())){return new JSONObject(Lan.small(r,32768));}
    }
    void cancelStage(Job j){
        if(j.link.closed)return;
        try(Response ignored=j.link.client.newBuilder().callTimeout(4,TimeUnit.SECONDS).build().newCall(j.link.request("/chunks"+Lan.path(j.fid,j.dir)+"&op=cancel").header("X-Transfer",j.token).post(Lan.EMPTY).build()).execute()){}catch(Exception ignored){}
    }
    private void upload(Job j)throws Exception{
        Lan.require(j.link.writable(j.fid),"电脑目录当前不可写");
        Local meta=new Local(resolver,j.source);
        if(j.length<0)j.length=meta.size;
        if(meta.size>=0)Lan.require(j.length==meta.size,"原文件已变化，请重新选择");
        File cache=null;
        try{
            if(j.length<0){
                j.detail="正在准备文件";cache=File.createTempFile("staging-",".bin",ctx.getCacheDir());
                try(InputStream src=resolver.openInputStream(j.source);OutputStream dst=new FileOutputStream(cache)){
                    Lan.require(src!=null,"无法读取文件");byte[] b=new byte[65536];int n;
                    while((n=src.read(b))!=-1){j.abort();Lan.require(cache.getUsableSpace()>24*1024*1024,"临时空间不足");dst.write(b,0,n);j.current+=n;pulse(j,false);}
                }
                j.length=cache.length();j.current=0;j.detail="正在上传";
            }
            j.token=Lan.random(24);
            try(InputStream in=cache!=null?new FileInputStream(cache):resolver.openInputStream(j.source)){
                Lan.require(in!=null,"无法读取文件");
                JSONObject start=chunk(j,"start",null,0);
                Lan.require(start.getLong("offset")==0,"电脑端文件任务异常");
                byte[] buf=new byte[BLOCK];
                while(j.current<j.length){
                    j.abort();int need=(int)Math.min(buf.length,j.length-j.current),n=0;
                    while(n<need){int r=in.read(buf,n,need-n);Lan.require(r>0,"文件读取不完整，请重新选择");n+=r;}
                    JSONObject state=null;
                    for(int retry=0;retry<3;retry++){
                        try{state=chunk(j,"append",buf,n);break;}
                        catch(Lan.Notice e){throw e;}
                        catch(IOException e){
                            j.abort();if(retry==2)throw e;
                            Thread.sleep(500L*(retry+1));
                            JSONObject pos=chunk(j,"start",null,0);
                            if(pos.getLong("offset")==j.current+n){state=pos;break;}
                            Lan.require(pos.getLong("offset")==j.current,"电脑端接收进度异常");
                        }
                    }
                    Lan.require(state!=null&&state.getLong("offset")==j.current+n,"分块校验失败");
                    j.current+=n;pulse(j,false);
                }
                Lan.require(in.read()==-1,"文件大小发生变化，请重新选择");
                Lan.require(chunk(j,"finish",null,0).optBoolean("done"),"电脑端尚未完成保存");
            }catch(Exception e){cancelStage(j);throw e;}
        }finally{if(cache!=null)cache.delete();}
    }
    private void download(Job j)throws Exception{
        boolean modern=Build.VERSION.SDK_INT>=29;
        Uri out=j.destination;
        String route=j.attachment!=null?j.attachment:"/download"+Lan.path(j.fid,Lan.join(j.dir,j.name));
        boolean done=false;
        try(Response r=j.run(j.link.request(route).build())){
            Lan.require(r.body()!=null,"未收到文件");
            long size=r.body().contentLength();
            Lan.require(size>=0&&(j.length<0||size==j.length),"文件已变化，请刷新目录");
            j.length=size;
            if(modern){
                ContentValues values=new ContentValues();
                values.put(MediaStore.MediaColumns.DISPLAY_NAME,clean(j.name));
                values.put(MediaStore.MediaColumns.RELATIVE_PATH,Environment.DIRECTORY_DOWNLOADS+"/同桌");
                values.put(MediaStore.MediaColumns.MIME_TYPE,mime(j.name));
                values.put(MediaStore.MediaColumns.IS_PENDING,1);
                out=resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI,values);
            }
            Lan.require(out!=null,"无法创建下载文件");
            try(InputStream src=r.body().byteStream();OutputStream dst=resolver.openOutputStream(out,"w")){
                Lan.require(dst!=null,"无法写入下载位置");byte[] b=new byte[128*1024];int n;
                while((n=src.read(b))!=-1){j.abort();dst.write(b,0,n);j.current+=n;pulse(j,false);}
                dst.flush();
            }
            j.abort();Lan.require(j.current==size,"下载不完整");
            if(modern){
                ContentValues v=new ContentValues();v.put(MediaStore.MediaColumns.IS_PENDING,0);
                Lan.require(resolver.update(out,v,null,null)==1,"系统未能保存下载文件");
            }
            j.destination=out;done=true;
        }finally{
            if(!done&&modern&&out!=null&&out!=j.destination)try{resolver.delete(out,null,null);}catch(Exception ignored){}
        }
    }
}
