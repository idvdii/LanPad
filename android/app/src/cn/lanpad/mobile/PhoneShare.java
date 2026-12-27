package cn.lanpad.mobile;

import android.content.ContentResolver;
import android.content.res.AssetFileDescriptor;
import android.database.Cursor;
import android.net.Uri;
import android.os.CancellationSignal;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import java.io.*;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.*;

import static java.nio.charset.StandardCharsets.UTF_8;

/**
 * One session's explicit, read-only SAF grant. Both transports authenticate the
 * session before dispatching here. Peer input selects display names, never a
 * document id, filesystem path or content URI.
 */
final class PhoneShare {
    interface Response {
        OutputStream begin(int status,String type,long length,Map<String,String> headers)throws IOException;
        void cancel();
    }

    private final ContentResolver files;
    private final String localName;
    private final boolean reverse,nearbyLink;
    private final Set<Exchange> active=new HashSet<>();
    private volatile boolean closed;
    volatile ReturnChannel.Tree tree;

    PhoneShare(ContentResolver files,String localName){
        this(files,localName,false,true);
    }
    PhoneShare(ContentResolver files,String localName,boolean reverse,boolean nearbyLink){
        this.files=files;this.localName=localName;
        this.reverse=reverse;this.nearbyLink=nearbyLink;
    }
    boolean ready(){return !closed;}
    void allow(ReturnChannel.Tree next){replace(next,false);}
    void close(){replace(null,true);}

    private void replace(ReturnChannel.Tree next,boolean end){
        List<Exchange> old;
        synchronized(this){
            if(closed)return;
            closed=end;tree=next;
            old=new ArrayList<>(active);
            active.clear();
            for(Exchange e:old)e.revoked=true;
        }
        // No transport callback or potentially blocking provider operation
        // runs while holding the grant lock.
        for(Exchange e:old)e.cancel();
        if(!old.isEmpty())new Thread(()->{
            for(Exchange e:old)e.stopProvider();
        },"LanPad stop phone reads").start();
    }

    static boolean safe(String name){
        if(name==null||name.isEmpty()||name.startsWith(".")||name.length()>255)return false;
        for(int i=0;i<name.length();i++){
            char c=name.charAt(i);
            if(c=='/'||c=='\\'||Character.isISOControl(c))return false;
        }
        return true;
    }

    // Decode query values once. Desktop URLSearchParams uses '+' for spaces
    // while Android's Uri.encode uses '%20'. Separators are checked afterwards.
    static final class Request {
        final String action,fid;
        final String[] path;
        Request(String route)throws IOException{
            if(route==null||route.length()>8192||route.indexOf('#')>=0||route.indexOf('\r')>=0||route.indexOf('\n')>=0)
                throw new IOException("Invalid route");
            int split=route.indexOf('?');
            action=split<0?route:route.substring(0,split);
            if(!"/list".equals(action)&&!"/preview".equals(action)&&!"/download".equals(action)&&!"/info".equals(action))
                throw new IOException("Unknown operation");
            String id=null,relative=null;
            if(split>=0){
                for(String field:route.substring(split+1).split("&")){
                    int separator=field.indexOf('=');
                    if(separator<0)continue;
                    String key=field.substring(0,separator);
                    if("fid".equals(key)){
                        if(id!=null)throw new IOException("Duplicate folder");
                        id=decode(field.substring(separator+1));
                    }else if("path".equals(key)){
                        if(relative!=null)throw new IOException("Duplicate path");
                        relative=decode(field.substring(separator+1));
                    }
                }
            }
            fid=id;
            path=relative==null||relative.isEmpty()?new String[0]:relative.split("/",-1);
            if(path.length>32)throw new IOException("Too many components");
            for(String name:path)if(!safe(name))throw new IOException("Invalid name");
        }
        private static String decode(String text)throws IOException{
            try{return URLDecoder.decode(text,"UTF-8");}
            catch(IllegalArgumentException invalid){throw new IOException("Invalid query");}
        }
    }

    private static final class Entry {
        final String id,name;
        final boolean dir;
        final long size,time;
        Entry(Cursor c){
            id=c.getString(0);name=c.getString(1);dir=Document.MIME_TYPE_DIR.equals(c.getString(2));
            size=c.isNull(3)?-1:c.getLong(3);time=c.getLong(4);
        }
    }

    // Keep only the serialized rows. This avoids retaining a second copy of
    // all metadata plus a whole-directory UTF-16 string for large shares.
    private static final class Listing extends ByteArrayOutputStream {
        private int entries;
        Listing(){write('[');}
        void add(Entry file)throws Exception{
            if(++entries>12000)throw new IOException("Directory too large");
            byte[] item=new JSONObject().put("name",file.name).put("dir",file.dir)
                .put("size",file.size).put("time",file.time).toString().getBytes(UTF_8);
            if(size()+item.length+2>8*1024*1024)throw new IOException("Listing too large");
            if(entries>1)write(',');
            write(item,0,item.length);
        }
    }

    private final class Exchange {
        final ReturnChannel.Tree grant;
        final Response response;
        final boolean head;
        final AtomicBoolean cancelled=new AtomicBoolean();
        volatile boolean revoked;
        volatile InputStream source;
        volatile CancellationSignal signal;
        boolean started;

        Exchange(Response response,boolean head){
            this.grant=tree;this.response=response;this.head=head;
        }
        void check()throws IOException{
            if(closed||revoked||tree!=grant||Thread.currentThread().isInterrupted())throw new IOException("Sharing stopped");
        }
        void cancel(){
            if(cancelled.compareAndSet(false,true))try{response.cancel();}catch(RuntimeException ignored){}
        }
        void stopProvider(){
            CancellationSignal s=signal;
            if(s!=null)try{s.cancel();}catch(RuntimeException ignored){}
            InputStream in=source;
            if(in!=null)try{in.close();}catch(Exception ignored){}
        }
        OutputStream begin(int status,String type,long length,Map<String,String> headers)throws IOException{
            check();
            // begin() may fail half-way through headers. Never attempt a second response.
            started=true;
            return response.begin(status,type,length,headers);
        }
        void json(int status,String body)throws IOException{
            byte[] bytes=body.getBytes(UTF_8);
            if(bytes.length>8*1024*1024)throw new IOException("Listing too large");
            try(OutputStream out=begin(status,"application/json; charset=utf-8",bytes.length,Collections.emptyMap())){
                if(!head){check();out.write(bytes);}
            }
        }
        void info()throws Exception{
            JSONArray folders=new JSONArray();
            if(grant!=null)folders.put(new JSONObject().put("id",grant.id).put("name",grant.name).put("write",false));
            json(200,new JSONObject().put("ok",true).put("host",false).put("phone",true)
                .put("reverse",reverse).put("nearbyLink",nearbyLink).put("docs",false).put("room","")
                .put("device",localName).put("folders",folders).toString());
        }

        // Resolve a unique child within this one parent, or populate a directory
        // listing. For a path lookup, allocate metadata for matching names only.
        Entry children(String parent,String target,Listing listing)throws Exception{
            check();
            Uri uri=DocumentsContract.buildChildDocumentsUriUsingTree(grant.uri,parent);
            String[] columns={Document.COLUMN_DOCUMENT_ID,Document.COLUMN_DISPLAY_NAME,
                Document.COLUMN_MIME_TYPE,Document.COLUMN_SIZE,Document.COLUMN_LAST_MODIFIED};
            Entry selected=null;
            try(Cursor c=files.query(uri,columns,null,null,null,signal)){
                if(c==null)throw new IOException("Missing directory");
                while(c.moveToNext()){
                    check();
                    if(target!=null&&!target.equals(c.getString(1)))continue;
                    Entry file=new Entry(c);
                    if(!safe(file.name)||file.id==null||file.id.isEmpty())continue;
                    if(target!=null){
                        if(selected!=null)throw new IOException("Ambiguous file");
                        selected=file;
                    }else listing.add(file);
                }
            }
            return selected;
        }

        void serve(String method,String route,String range,String ifMatch)throws Exception{
            if(!head&&!"GET".equals(method)){json(403,"\"仅允许只读访问\"");return;}
            Request req;
            try{req=new Request(route);}catch(IOException invalid){json(403,"\"仅允许浏览所选的文件夹\"");return;}
            if("/info".equals(req.action)){info();return;}
            if(grant==null||!grant.id.equals(req.fid)){json(403,"\"文件夹未授权\"");return;}
            signal=new CancellationSignal();
            check();
            String id=DocumentsContract.getTreeDocumentId(grant.uri);
            Entry entry=null;
            for(String name:req.path){
                if(entry!=null&&!entry.dir)throw new IOException("Missing parent");
                entry=children(id,name,null);
                if(entry==null)throw new IOException("Missing child");
                id=entry.id;
            }
            if("/list".equals(req.action)){
                if(entry!=null&&!entry.dir)throw new IOException("Expected folder");
                Listing list=new Listing();
                children(id,null,list);
                list.write(']');
                try(OutputStream out=begin(200,"application/json; charset=utf-8",list.size(),Collections.emptyMap())){
                    if(!head){check();list.writeTo(out);}
                }
                return;
            }
            if(entry==null||entry.dir||entry.size<0)throw new IOException("Expected file");
            sendFile(entry,"/preview".equals(req.action),range,ifMatch);
        }

        void sendFile(Entry entry,boolean preview,String rangeHeader,String ifMatch)throws Exception{
            check();
            String type=preview?Transfers.mime(entry.name):"application/octet-stream";
            String tag="\""+Lan.hash((entry.id+":"+entry.time+":"+entry.size).getBytes(UTF_8))+"\"";
            if(ifMatch!=null&&!"*".equals(ifMatch)&&!tag.equals(ifMatch)){json(412,"\"文件已变更\"");return;}
            ByteRange range=ByteRange.parse(rangeHeader,entry.size);
            if(range==null){
                begin(416,type,0,Collections.singletonMap("content-range","bytes */"+entry.size)).close();
                return;
            }
            Map<String,String> headers=new LinkedHashMap<>();
            headers.put("accept-ranges","bytes");headers.put("etag",tag);
            String encoded=URLEncoder.encode(entry.name,"UTF-8").replace("+","%20").replace("*","%2A");
            headers.put("content-disposition",(preview?"inline":"attachment")+"; filename*=UTF-8''"+encoded);
            if(rangeHeader!=null)headers.put("content-range",range.contentRange());
            int status=rangeHeader==null?200:206;
            if(head||range.size()==0){begin(status,type,range.size(),headers).close();return;}
            Uri item=DocumentsContract.buildDocumentUriUsingTree(grant.uri,entry.id);
            check();
            try(AssetFileDescriptor fd=files.openAssetFileDescriptor(item,"r",signal)){
                if(fd==null)throw new IOException("Cannot open file");
                long actual=fd.getLength();
                if(actual>=0&&actual!=entry.size){json(412,"\"文件已变更\"");return;}
                try(InputStream in=fd.createInputStream()){
                    source=in;
                    check();
                    try(OutputStream out=begin(status,type,range.size(),headers)){
                        try{copy(in,out,range,this::check);}
                        catch(IOException|RuntimeException e){cancel();throw e;}
                    }
                }finally{source=null;}
            }
        }
    }

    interface Guard {void check()throws IOException;}
    static void copy(InputStream in,OutputStream out,ByteRange range,Guard guard)throws IOException{
        long start=range.start,left=range.size();
        byte[] buffer=new byte[(int)Math.min(65536,Math.max(start,left))];
        while(start>0){
            guard.check();
            long skipped=in.skip(start);
            if(skipped<=0){
                // Pipes supplied by document providers may not support skip.
                // Discard a block at a time to reach the requested offset.
                guard.check();
                skipped=in.read(buffer,0,(int)Math.min(start,buffer.length));
                if(skipped<=0)throw new EOFException();
            }
            start-=skipped;
        }
        while(left>0){
            guard.check();
            int n=in.read(buffer,0,(int)Math.min(left,buffer.length));
            if(n<=0)throw new EOFException();
            // A revocation can race a blocking read. Never enqueue that block.
            guard.check();
            out.write(buffer,0,n);left-=n;
        }
    }

    void serve(String method,String route,String range,String ifMatch,Response response){
        Exchange e;
        synchronized(this){
            e=new Exchange(response,"HEAD".equals(method));
            if(!closed)active.add(e);
        }
        try{
            e.check();
            e.serve(method,route,range,ifMatch);
        }catch(Exception failure){
            if(!e.started)try{e.json(400,"\"手机文件不可用或授权已停止\"");return;}catch(Exception ignored){}
            e.cancel();
        }finally{
            synchronized(this){active.remove(e);}
        }
    }
}
