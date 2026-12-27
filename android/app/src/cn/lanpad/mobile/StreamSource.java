package cn.lanpad.mobile;

import android.media.MediaDataSource;
import java.io.*;
import java.util.*;
import okhttp3.*;

/** Random access for MediaPlayer. Keep only a short window in RAM. */
final class StreamSource extends MediaDataSource {
    static final int CHUNK=512*1024;
    final Lan link;
    final String route;
    final LinkedHashMap<Long,byte[]> blocks=new LinkedHashMap<>(8,.75f,true);
    volatile Call active;
    volatile boolean closed;
    volatile long length;
    String version;
    StreamSource(Lan l,String path,long n){link=l;route=path;length=n;}
    private void check()throws IOException{
        if(closed||link.closed||Thread.currentThread().isInterrupted())throw new IOException("Closed");
    }
    @Override public synchronized long getSize()throws IOException{
        check();
        if(length<0)chunk(0);
        return length;
    }
    private byte[] chunk(long start)throws IOException{
        check();
        byte[] buf=blocks.get(start);
        if(buf!=null)return buf;
        long end=start+CHUNK-1;
        if(length>=0)end=Math.min(end,length-1);
        Request.Builder builder=link.request(route).header("Range","bytes="+start+"-"+end);
        if(version!=null)builder.header("If-Match",version);
        active=link.newCall(builder.build());check();
        try(Response r=active.execute()){
            if(r.code()!=206||r.body()==null)throw new IOException("Range unavailable");
            ByteRange range=ByteRange.verify(r.header("Content-Range"),start,end,length,r.body().contentLength());
            String tag=r.header("ETag");
            if(tag==null||tag.isEmpty()||version!=null&&!version.equals(tag))throw new IOException("Changed media");
            int need=(int)range.size();
            buf=new byte[need];new DataInputStream(r.body().byteStream()).readFully(buf);
            check();
            version=tag;length=range.total;
            if(blocks.size()>=5)blocks.remove(blocks.keySet().iterator().next());
            blocks.put(start,buf);return buf;
        }finally{active=null;}
    }
    @Override public synchronized int readAt(long pos,byte[] dst,int off,int count)throws IOException{
        check();if(pos<0||off<0||count<0||off>dst.length-count)throw new IOException("Invalid media read");
        if(count==0)return 0;
        if(length>=0&&pos>=length)return -1;
        long start=pos-pos%CHUNK;
        byte[] buf=chunk(start);int skip=(int)(pos-start),n=Math.min(count,buf.length-skip);
        if(n<=0)return -1;
        System.arraycopy(buf,skip,dst,off,n);return n;
    }
    @Override public void close(){
        closed=true;
        Call call=active;if(call!=null)call.cancel();
        // The reader may be in a blocking HTTP call. Do not wait on the UI thread.
    }
}
