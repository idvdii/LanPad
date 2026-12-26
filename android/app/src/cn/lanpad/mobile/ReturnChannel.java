package cn.lanpad.mobile;


import android.content.ContentResolver;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import java.io.*;
import java.net.Socket;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.util.regex.*;
import org.json.*;
import okhttp3.*;
import okhttp3.internal.concurrent.TaskRunner;
import okhttp3.internal.http2.*;
import okio.*;

/**
 * Read-only phone folder. Only an explicit system tree selection grants access.
 * No path supplied by a peer is ever interpreted as a local path or URI.
 */
final class ReturnChannel extends WebSocketListener {
    static final class Tree {
        final String id=Lan.random(8),name;
        final Uri uri;
        Tree(ContentResolver r,Uri folder)throws Exception{
            Lan.require(folder!=null&&"content".equals(folder.getScheme())&&DocumentsContract.isTreeUri(folder),"请通过系统选择共享文件夹");
            uri=folder;
            String doc=DocumentsContract.getTreeDocumentId(folder);
            Uri root=DocumentsContract.buildDocumentUriUsingTree(folder,doc);
            try(Cursor c=r.query(root,new String[]{Document.COLUMN_DISPLAY_NAME,Document.COLUMN_MIME_TYPE},null,null,null)){
                Lan.require(c!=null&&c.moveToFirst()&&Document.MIME_TYPE_DIR.equals(c.getString(1)),"无法读取所选文件夹");
                String s=c.getString(0);
                name=(s==null||s.isEmpty())?"手机文件夹":s;
            }
        }
    }
    static final class Entry {
        String id,name;boolean dir;long size,time;
        Entry(Cursor c){id=c.getString(0);name=c.getString(1);dir=Document.MIME_TYPE_DIR.equals(c.getString(2));size=c.isNull(3)?-1:c.getLong(3);time=c.getLong(4);}
    }
    final ContentResolver files;
    final Lan link;
    final Runnable update;
    final Pipe pipe=new Pipe(2L*1024*1024);
    final Set<Http2Stream> transfers=Collections.newSetFromMap(new ConcurrentHashMap<>());
    final Semaphore slots=new Semaphore(6);
    final AtomicBoolean closed=new AtomicBoolean();
    volatile Tree tree;
    volatile WebSocket socket;
    volatile Http2Connection h2;
    volatile boolean ready;
    ReturnChannel(ContentResolver r,Lan lan,Tree t,Runnable f){
        files=r;link=lan;tree=t;update=f;
    }
    void start()throws Exception{
        socket=link.client.newWebSocket(link.request("/return-files").build(),this);
    }
    synchronized void allow(Tree t){
        tree=t;
        for(Http2Stream s:transfers)s.closeLater(ErrorCode.CANCEL);
        update.run();
    }
    void stop(){
        if(!closed.compareAndSet(false,true))return;
        ready=false;tree=null;
        pipe.cancel();
        if(socket!=null)socket.cancel();
        Http2Connection conn=h2;
        if(conn!=null)new Thread(()->{try{conn.close();}catch(Exception ignored){}},"Close phone folder").start();
        if(link.reverse==this)link.reverse=null;
        update.run();
    }
    @Override public void onOpen(WebSocket socket,Response r){
        if(closed.get()||link.closed){socket.cancel();return;}
        try{
            Sink outgoing=new Sink(){
                public void write(Buffer source,long count)throws IOException{
                    while(count>0){
                        if(closed.get())throw new IOException();
                        int n=(int)Math.min(65536,count);
                        long deadline=android.os.SystemClock.elapsedRealtime()+30000;
                        while(socket.queueSize()>2L*1024*1024){
                            if(closed.get()||android.os.SystemClock.elapsedRealtime()>=deadline)throw new IOException();
                            android.os.SystemClock.sleep(10);
                        }
                        if(!socket.send(source.readByteString(n)))throw new IOException();
                        count-=n;
                    }
                }
                public void flush(){}
                public Timeout timeout(){return Timeout.NONE;}
                public void close(){stop();}
            };
            Socket parent=new Socket(){@Override public synchronized void close(){stop();}};
            h2=new Http2Connection.Builder(false,TaskRunner.INSTANCE)
                .socket(parent,"lanpad.invalid",Okio.buffer(pipe.source()),Okio.buffer(outgoing))
                .listener(new Http2Connection.Listener(){
                    @Override public void onStream(Http2Stream stream){
                        if(closed.get()||!slots.tryAcquire()){stream.closeLater(ErrorCode.REFUSED_STREAM);return;}
                        try{serve(stream);}finally{transfers.remove(stream);slots.release();}
                    }
                }).build();
            h2.start();ready=true;update.run();
        }catch(Exception e){stop();}
    }
    @Override public void onMessage(WebSocket ws,ByteString data){
        try{
            if(data.size()>1048576||closed.get())throw new IOException();
            pipe.sink().timeout().timeout(15,TimeUnit.SECONDS);
            Buffer b=new Buffer().write(data);pipe.sink().write(b,b.size());
        }catch(Exception e){stop();}
    }
    @Override public void onMessage(WebSocket ws,String text){stop();}
    @Override public void onClosing(WebSocket ws,int code,String reason){stop();}
    @Override public void onClosed(WebSocket ws,int code,String reason){stop();}
    @Override public void onFailure(WebSocket ws,Throwable t,Response r){stop();}

    private boolean valid(Tree t){return !closed.get()&&tree==t&&!link.closed;}
    static boolean safe(String n){
        return n!=null&&!n.isEmpty()&&!n.startsWith(".")&&n.length()<=255&&n.indexOf('/')<0&&n.indexOf('\\')<0&&n.indexOf(0)<0;
    }
    private ArrayList<Entry> children(Tree t,String id)throws Exception{
        Lan.require(valid(t),"授权已停止");
        Uri u=DocumentsContract.buildChildDocumentsUriUsingTree(t.uri,id);
        ArrayList<Entry> result=new ArrayList<>();
        String[] cols={Document.COLUMN_DOCUMENT_ID,Document.COLUMN_DISPLAY_NAME,Document.COLUMN_MIME_TYPE,Document.COLUMN_SIZE,Document.COLUMN_LAST_MODIFIED};
        try(Cursor c=files.query(u,cols,null,null,null)){
            Lan.require(c!=null,"无法访问文件夹");
            while(c.moveToNext()){
                Entry e=new Entry(c);
                if(safe(e.name)&&e.id!=null&&!e.id.isEmpty())result.add(e);
                Lan.require(result.size()<=12000,"目录过大");
            }
        }
        return result;
    }
    static List<Header> headers(int status,String type,long size){
        List<Header> h=new ArrayList<>();
        h.add(new Header(":status",Integer.toString(status)));
        h.add(new Header("content-type",type));
        if(size>=0)h.add(new Header("content-length",Long.toString(size)));
        return h;
    }
    static void reply(Http2Stream s,int status,Object data)throws IOException{
        byte[] bytes=data.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8);
        // The second argument ends the HTTP/2 stream. Keep it open for the JSON body.
        s.writeHeaders(headers(status,"application/json; charset=utf-8",bytes.length),false,true);
        try(BufferedSink sink=Okio.buffer(s.getSink())){sink.write(bytes);}
    }
    void serve(Http2Stream stream){
        boolean replied=false;
        try{
            stream.readTimeout().timeout(15,TimeUnit.SECONDS);stream.writeTimeout().timeout(40,TimeUnit.SECONDS);
            Headers h=stream.takeHeaders();
            String method=h.get(":method"),route=h.get(":path");
            if(!("GET".equals(method)||"HEAD".equals(method))||route==null||route.length()>8192||!route.matches("/(info|list|download|preview)(\\?[^#]*)?")){
                reply(stream,403,"\"仅允许只读访问\"");return;
            }
            Tree t=tree;
            Uri req=Uri.parse("https://lanpad.invalid"+route);
            String action=req.getPath();
            if("/info".equals(action)){
                JSONArray folders=new JSONArray();
                if(t!=null&&valid(t))folders.put(new JSONObject().put("id",t.id).put("name",t.name).put("write",false));
                reply(stream,200,new JSONObject().put("ok",true).put("reverse",true).put("host",false).put("docs",false).put("room","").put("device","Android · "+Build.MODEL).put("folders",folders));return;
            }
            if(t==null||!valid(t)||!t.id.equals(req.getQueryParameter("fid"))){reply(stream,403,"\"文件夹未授权\"");return;}
            transfers.add(stream);
            String path=req.getQueryParameter("path");
            String[] seg=path==null||path.isEmpty()?new String[0]:path.split("/",-1);
            Lan.require(seg.length<=32,"路径过长");
            String id=DocumentsContract.getTreeDocumentId(t.uri);Entry current=null;
            for(String name:seg){
                Lan.require(safe(name)&&(current==null||current.dir),"文件不可用");
                Entry result=null;
                for(Entry item:children(t,id))if(name.equals(item.name)){
                    Lan.require(result==null,"文件名重复");result=item;
                }
                Lan.require(result!=null,"文件已变化");
                current=result;id=current.id;
            }
            Lan.require(valid(t),"授权已停止");
            if("/list".equals(action)){
                Lan.require(current==null||current.dir,"请选择文件夹");
                JSONArray items=new JSONArray();
                for(Entry e:children(t,id))items.put(new JSONObject().put("name",e.name).put("dir",e.dir).put("size",e.size).put("time",e.time));
                Lan.require(valid(t),"授权已停止");reply(stream,200,items);return;
            }
            Lan.require(current!=null&&!current.dir&&current.size>=0,"文件不可用");
            Uri item=DocumentsContract.buildDocumentUriUsingTree(t.uri,current.id);
            String type="/preview".equals(action)?Transfers.mime(current.name):"application/octet-stream";
            String etag="\""+Lan.hash((current.id+":"+current.time+":"+current.size).getBytes("UTF-8"))+"\"";
            if(h.get("if-match")!=null&&!etag.equals(h.get("if-match"))){reply(stream,412,"\"文件已变更\"");return;}
            long total=current.size,start=0,end=total-1;
            boolean partial=false;
            if(h.get("range")!=null){
                Matcher m=Pattern.compile("bytes=(\\d*)-(\\d*)").matcher(h.get("range"));
                if(!m.matches()||total==0){reply(stream,416,"\"范围无效\"");return;}
                if(m.group(1).isEmpty())start=Math.max(0,total-Long.parseLong(m.group(2)));
                else{start=Long.parseLong(m.group(1));if(!m.group(2).isEmpty())end=Math.min(end,Long.parseLong(m.group(2)));}
                if(start>end){reply(stream,416,"\"范围无效\"");return;}partial=true;
            }
            long left=end-start+1;
            List<Header> out=headers(partial?206:200,type,left);
            out.add(new Header("accept-ranges","bytes"));out.add(new Header("etag",etag));
            out.add(new Header("content-disposition",("/preview".equals(action)?"inline":"attachment")+"; filename*=UTF-8''"+Uri.encode(current.name)));
            if(partial)out.add(new Header("content-range","bytes "+start+"-"+end+"/"+total));
            try(InputStream in=files.openInputStream(item)){
                Lan.require(in!=null&&valid(t),"文件不可用");
                boolean body=!"HEAD".equals(method)&&left>0;
                stream.writeHeaders(out,!body,true);replied=true;
                if(!body)return;
                while(start>0){
                    if(!valid(t))throw new IOException();
                    long skipped=in.skip(start);
                    if(skipped==0){if(in.read()==-1)throw new EOFException();skipped=1;}
                    start-=skipped;
                }
                try(BufferedSink sink=Okio.buffer(stream.getSink())){
                    byte[] b=new byte[65536];
                    while(left>0){
                        if(!valid(t))throw new IOException();
                        int n=in.read(b,0,(int)Math.min(left,b.length));
                        if(n<0)throw new EOFException();left-=n;sink.write(b,0,n);
                    }
                }
            }
        }catch(Exception e){
            if(!replied)try{reply(stream,400,"\"手机文件不可用或授权已停止\"");return;}catch(Exception ignored){}
            stream.closeLater(ErrorCode.CANCEL);
        }
    }
}
