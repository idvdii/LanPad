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
import java.util.concurrent.atomic.AtomicBoolean;
import okhttp3.*;

final class Transfers {
    static final int BLOCK=2*1024*1024;
    static final class Job extends TransferState {
        final Lan link;
        final boolean upload;
        final Uri source;
        final String fid,dir;
        volatile Uri destination;
        final String name;
        volatile long length,current;
        volatile Call call;
        volatile long lastPulse;
        String token,attachment;
        Job(Lan l,boolean up,String f,String path,String n,long size,Uri item){
            link=l;upload=up;fid=f;dir=path;name=n;length=size;
            source=up?item:null;destination=up?null:item;
        }
        int percent(){return length>0?(int)Math.min(100,100d*current/length):0;}
        void abort()throws IOException{if(link.closed||canceled||Thread.currentThread().isInterrupted())throw new Lan.Notice("传输已取消");}
        void cancel(String reason){
            if(!requestCancel(reason))return;
            Call c=call;if(c!=null)c.cancel();
        }
        boolean permitted(){
            if(link.closed)return false;
            if(attachment!=null)return link.info!=null&&link.info.optBoolean("docs");
            return link.permitted(fid,upload);
        }
        Response run(Request req)throws Exception{
            abort();call=link.newCall(req);abort();
            Response r=call.execute();
            try{Lan.check(r);return r;}catch(Exception e){r.close();throw e;}
        }
    }
    final Context ctx;
    final ContentResolver resolver;
    // Only the main thread mutates or iterates this list. The serial worker
    // owns file I/O and updates the state of its current job.
    final List<Job> jobs=new ArrayList<>();
    final ExecutorService runner=Executors.newSingleThreadExecutor();
    final Handler ui=new Handler(Looper.getMainLooper());
    final Runnable changed;
    final AtomicBoolean refreshPending=new AtomicBoolean();
    boolean service;
    Transfers(Context context,Runnable update){
        ctx=context.getApplicationContext();resolver=ctx.getContentResolver();changed=update;
    }
    static String mime(String name){
        int i=name.lastIndexOf('.');
        String m=i<0?null:MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substring(i+1).toLowerCase(Locale.ROOT));
        return m==null?"application/octet-stream":m;
    }
    static String clean(String s){return FileInfo.clean(s);}
    static String fmt(long n){return FileInfo.size(n);}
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
    int activeCount(){int n=0;for(Job j:jobs)if(j.pending())n++;return n;}
    void enqueue(Job j){
        if(runner.isShutdown())return;
        long ticket=j.queue();
        if(ticket==0)return;
        jobs.remove(j);jobs.add(j);
        j.call=null;j.current=0;
        if(!service)service=TransferService.start(ctx,this);
        runner.execute(()->work(j,ticket));
    }
    void cancel(Job j){
        j.cancel("已取消");refresh();
    }
    void permissionsChanged(){
        boolean changed=false;
        for(Job j:jobs)if(j.pending()&&!j.permitted()){j.cancel("对方已收回权限，传输已取消");changed=true;}
        if(changed)refresh();
    }
    void timedOut(){
        service=false;
        for(Job j:jobs)if(j.pending())j.cancel("后台传输已超时，请在前台重试");
        refresh();
    }
    void cleanup(){
        for(Job j:jobs)if(j.pending())j.cancel("连接已断开，传输已取消");
        refresh();
    }
    private void maybeStop(){
        if(activeCount()==0&&service){TransferService.stop(ctx,this);service=false;}
    }
    private void refresh(){
        if(!refreshPending.compareAndSet(false,true))return;
        ui.post(()->{
            refreshPending.set(false);
            if(service){
                Job current=null;
                for(Job item:jobs)if(item.status==TransferState.ACTIVE){current=item;break;}
                if(current!=null){
                    String progress=fmt(current.current)+(current.length>=0?" / "+fmt(current.length):"");
                    String label=current.canceled?"正在取消":current.detail+" · "+progress;
                    try{
                        ctx.getSystemService(NotificationManager.class).notify(TransferService.NOTICE,
                            TransferService.notification(ctx,label,current.percent(),current.length<=0));
                    }catch(RuntimeException ignored){}
                }
            }
            changed.run();maybeStop();
        });
    }
    private void pulse(Job j,boolean force){
        long now=SystemClock.elapsedRealtime();
        if(!force&&now-j.lastPulse<260)return;
        j.lastPulse=now;
        refresh();
    }
    private void work(Job j,long ticket){
        if(!j.begin(ticket,j.upload?"正在上传":"正在下载"))return;
        pulse(j,true);
        try{
            j.abort();
            Lan.require(j.permitted(),"请对方重新授权后再试");
            if(j.upload)upload(j);else download(j);
            j.succeeded(j.upload?"已上传到电脑":(Build.VERSION.SDK_INT>=29?"已保存到 下载/同桌":"已保存到所选位置"));
        }catch(Exception e){
            String message=e instanceof SecurityException&&j.upload?"无法读取此文件，请在同桌中点「上传文件」重新选择。":Lan.describe(e);
            String warning=!j.upload&&Build.VERSION.SDK_INT<29&&j.current>0?"。所选位置可能保留不完整的文件":"";
            j.failed(message,j.link.closed,warning);
        }finally{j.call=null;pulse(j,true);}
    }
    JSONObject chunk(Job j,String action,byte[] block,int count)throws Exception{
        String route="/chunks"+Lan.path(j.fid,j.dir)+"&op="+action;
        if(action.equals("start")||action.equals("status"))route+="&name="+Uri.encode(j.name)+"&total="+j.length;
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
                    long checkAt=0;
                    while((n=src.read(b))!=-1){
                        j.abort();
                        if(j.current>=checkAt){
                            Lan.require(cache.getUsableSpace()>28*1024*1024,"临时空间不足");
                            checkAt=j.current+4*1024*1024;
                        }
                        Lan.require(j.current+n<=128L*1024*1024*1024,"文件超过 128 GiB，无法发送");
                        dst.write(b,0,n);j.current+=n;pulse(j,false);
                    }
                }
                j.length=cache.length();j.current=0;j.detail="正在上传";
            }
            j.token=Lan.random(24);
            try(InputStream in=cache!=null?new FileInputStream(cache):resolver.openInputStream(j.source)){
                Lan.require(in!=null,"无法读取文件");
                JSONObject start=chunk(j,"start",null,0);
                Lan.require(start.getLong("offset")==0,"电脑端文件任务异常");
                byte[] buf=new byte[(int)Math.min(BLOCK,j.length)];
                while(j.current<j.length){
                    j.abort();int need=(int)Math.min(buf.length,j.length-j.current),n=0;
                    while(n<need){j.abort();int r=in.read(buf,n,need-n);Lan.require(r>0,"文件读取不完整，请重新选择");n+=r;}
                    JSONObject state=null;
                    for(int retry=0;retry<3;retry++){
                        try{state=chunk(j,"append",buf,n);break;}
                        catch(Lan.Notice e){throw e;}
                        catch(IOException e){
                            j.abort();if(retry==2)throw e;
                            Thread.sleep(500L*(retry+1));
                            JSONObject pos=chunk(j,"status",null,0);
                            if(pos.getLong("offset")==j.current+n){state=pos;break;}
                            Lan.require(pos.getLong("offset")==j.current,"电脑端接收进度异常");
                        }
                    }
                    Lan.require(state!=null&&state.getLong("offset")==j.current+n,"分块校验失败");
                    j.current+=n;pulse(j,false);
                }
                Lan.require(in.read()==-1,"文件大小发生变化，请重新选择");
                JSONObject result;
                try{result=chunk(j,"finish",null,0);}
                catch(Lan.Notice invalid){throw invalid;}
                catch(IOException uncertain){
                    // The desktop may already have committed the file. Never
                    // begin another transfer just because the reply was lost.
                    j.abort();j.detail="正在核对保存结果";pulse(j,true);
                    try{
                        result=chunk(j,"status",null,0);
                        if(!result.optBoolean("done")&&result.optLong("offset",-1)==j.length)
                            result=chunk(j,"finish",null,0);
                    }catch(Exception unavailable){
                        throw new Lan.Notice("未收到保存结果，请先检查电脑目录再重试");
                    }
                }
                Lan.require(result.optBoolean("done"),"电脑端尚未完成保存");
            }catch(Exception e){cancelStage(j);throw e;}
        }finally{if(cache!=null)cache.delete();}
    }
    private void download(Job j)throws Exception{
        boolean modern=Build.VERSION.SDK_INT>=29;
        Uri out=modern?null:j.destination;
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
            try(InputStream src=r.body().byteStream();OutputStream dst=resolver.openOutputStream(out,modern?"w":"wt")){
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
            if(!done&&modern&&out!=null)try{resolver.delete(out,null,null);}catch(Exception ignored){}
        }
    }
}
