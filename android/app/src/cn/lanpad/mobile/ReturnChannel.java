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
import java.util.concurrent.atomic.AtomicBoolean;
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
    final PhoneShare share;
    final Lan link;
    final Runnable update;
    final Pipe pipe=new Pipe(2L*1024*1024);
    final Semaphore slots=new Semaphore(6);
    final AtomicBoolean closed=new AtomicBoolean();
    volatile Tree tree;
    volatile WebSocket socket;
    volatile Http2Connection h2;
    volatile boolean ready;
    ReturnChannel(ContentResolver r,Lan lan,Tree t,Runnable f){
        link=lan;tree=t;update=f;
        boolean nearby=lan.info!=null&&lan.info.optBoolean("nearbyLink");
        String name=nearby&&lan.nearbyName!=null&&!lan.nearbyName.isEmpty()?lan.nearbyName:"Android · "+Build.MODEL;
        share=new PhoneShare(r,name,true,nearby);
        share.allow(t);
    }
    void start()throws Exception{
        socket=link.client.newWebSocket(link.request("/return-files").build(),this);
    }
    synchronized boolean allow(Tree t){
        if(closed.get()||link.closed||link.reverse!=this)return false;
        share.allow(t);tree=t;
        update.run();
        return true;
    }
    synchronized void stop(){
        if(!closed.compareAndSet(false,true))return;
        ready=false;tree=null;share.close();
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
                        try{serve(stream);}finally{slots.release();}
                    }
                }).build();
            if(closed.get()||link.closed){h2.close();return;}
            h2.start();
            synchronized(this){
                if(closed.get()||link.closed)return;
                ready=true;
            }
            update.run();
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

    static boolean safe(String name){return PhoneShare.safe(name);}

    private void serve(Http2Stream stream){
        try{
            stream.readTimeout().timeout(15,TimeUnit.SECONDS);
            stream.writeTimeout().timeout(40,TimeUnit.SECONDS);
            Headers h=stream.takeHeaders();
            if(closed.get()||link.closed){stream.closeLater(ErrorCode.CANCEL);return;}
            String method=h.get(":method");
            share.serve(method,h.get(":path"),h.get("range"),h.get("if-match"),new PhoneShare.Response(){
                @Override public OutputStream begin(int status,String type,long length,Map<String,String> extra)throws IOException{
                    if(closed.get()||link.closed)throw new IOException("Link closed");
                    List<Header> headers=new ArrayList<>();
                    headers.add(new Header(":status",Integer.toString(status)));
                    headers.add(new Header("content-type",type));
                    headers.add(new Header("content-length",Long.toString(length)));
                    for(Map.Entry<String,String> entry:extra.entrySet())headers.add(new Header(entry.getKey(),entry.getValue()));
                    // END_STREAM is only set when no DATA frames are expected.
                    boolean end="HEAD".equals(method)||length==0;
                    stream.writeHeaders(headers,end,true);
                    return end?new ByteArrayOutputStream(0):Okio.buffer(stream.getSink()).outputStream();
                }
                @Override public void cancel(){stream.closeLater(ErrorCode.CANCEL);}
            });
        }catch(Exception failure){stream.closeLater(ErrorCode.CANCEL);}
    }
}
