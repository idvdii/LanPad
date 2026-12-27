package cn.lanpad.mobile;

import cn.lanpad.mobile.DirectoryIndex.Entry;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** Checks Android-independent production code against synthetic data. No devices or network needed. */
public final class NativeChecks {
    static int tests;
    static void check(boolean pass,String description){
        if(!pass)throw new AssertionError(description);
        tests++;
    }
    static Entry file(String name,long size,long modified){
        return new Entry(name,false,size,modified);
    }
    static void names(){
        check(FileInfo.kind("PHoto.JpEg")==FileInfo.IMAGE,"Mixed case image");
        check(FileInfo.kind("宽屏.webm")==FileInfo.VIDEO,"WebM");
        check(FileInfo.kind("CSV.csv")==FileInfo.TEXT,"CSV text preview size cap");
        check(FileInfo.kind("doc.PPSX")==FileInfo.OFFICE,"Office slides");
        check(FileInfo.kind("资料")==FileInfo.NONE,"Unknown extension");
        check(FileInfo.kind("a.md.exe")==FileInfo.NONE,"Only consider final extension");
        check(FileInfo.size(0).equals("0 B"),"Zero byte file");
        check(FileInfo.size(1024).equals("1.0 KiB"),"Binary unit");
        check(FileInfo.clean(" .测试/资料？.txt ").equals("测试_资料？.txt"),"Normalize names");
        check(FileInfo.clean("COM0.pdf").equals("_COM0.pdf"),"Reserved device name");
        String longStem=String.join("",Collections.nCopies(120,"日🌏"));
        String shortName=FileInfo.clean(longStem+".docx");
        check(shortName.endsWith(".docx")&&shortName.getBytes(StandardCharsets.UTF_8).length<=255,"Preserve extension within byte limit");
        check(StandardCharsets.UTF_8.newEncoder().canEncode(shortName),"Valid Unicode");
        check(FileInfo.clean(shortName).equals(shortName),"Stable on repeated cleaning");
    }
    static void directory(){
        Entry a=file("A.png",105,300),b=file("B.pdf",200,20),folder=new Entry("Z.png",true,0,1);
        List<Entry> input=Arrays.asList(b,folder,a);
        DirectoryIndex normal=new DirectoryIndex(input,DirectoryIndex.NAME);
        DirectoryIndex byDate=new DirectoryIndex(input,DirectoryIndex.MODIFIED);
        DirectoryIndex bySize=new DirectoryIndex(input,DirectoryIndex.SIZE);
        check(input.get(0)==b,"Do not sort input in place");
        check(folder.kind==FileInfo.NONE,"Do not treat a folder as media");
        check(normal.rows.equals(Arrays.asList(folder,a,b)),"Folder first");
        check(byDate.rows.equals(Arrays.asList(folder,a,b)),"Newest first");
        check(bySize.rows.equals(Arrays.asList(folder,b,a)),"Largest first");
        check(normal.find("pNg").equals(Arrays.asList(folder,a)),"Case-insensitive filter respects order");
        check(normal.find("")==normal.rows,"Clearing filter restores immutable rows without a copy");
        check(normal.find("absent").isEmpty(),"No matches");
        Set<Entry> selected=new LinkedHashSet<>(Arrays.asList(a,b));
        Entry renamed=file("C.pdf",200,20),same=file("A.png",105,300);
        DirectoryIndex update=new DirectoryIndex(Arrays.asList(same,renamed),DirectoryIndex.NAME);
        check(update.reconcile(selected)==1&&selected.contains(same)&&!selected.contains(b),"Drop renamed file only");
        DirectoryIndex changed=new DirectoryIndex(Collections.singletonList(file("A.png",105,301)),DirectoryIndex.NAME);
        check(changed.reconcile(selected)==1&&selected.isEmpty(),"Never carry selection to changed file");
    }

    static void pages(){
        String near=String.join("",Collections.nCopies(TextPages.MAX-1,"a"));
        check(TextPages.end(near,0)==near.length(),"Short text");
        check(TextPages.end(near+"b",0)==TextPages.MAX,"Exact page boundary");
        check(TextPages.end(near+"💻",0)==near.length(),"Avoid split Unicode pair");
        check(TextPages.end(near+"\r\n",0)==near.length(),"Avoid split CRLF");
        check(TextPages.end(near+"\na",0)==TextPages.MAX,"Prefer recent newline");
        String source=near+"💻"+near+"\n"+near;
        StringBuilder restored=new StringBuilder();
        for(int i=0;i<source.length();){
            int stop=TextPages.end(source,i);
            check(stop>i&&stop-i<=TextPages.MAX,"Bounded text layout");
            restored.append(source,i,stop);i=stop;
        }
        check(source.contentEquals(restored),"Pagination preserves all characters");
    }
    static void ranges()throws Exception{
        check(ByteRange.parse(null,0).size()==0,"Empty file without range");
        check(ByteRange.parse("bytes=0-0",0)==null,"No range on empty file");
        check(ByteRange.parse("bytes=0-",17).size()==17,"Open-ended request");
        check(ByteRange.parse("BYTES=-5",17).contentRange().equals("bytes 12-16/17"),"Case-insensitive suffix");
        check(ByteRange.parse("bytes=-100",17).size()==17,"Suffix clamp");
        check(ByteRange.parse("bytes=9-100",17).size()==8,"End clamp");
        for(String header:new String[]{"bytes=-","bytes=-0","bytes=17-","bytes=10-3","bytes=0-1,4-7","bytes=9223372036854775808-"}){
            check(ByteRange.parse(header,17)==null,"Reject invalid range "+header);
        }
        check(ByteRange.verify("bytes 0-16/17",0,524287,-1,17).size()==17,"Learn size of attachment");
        check(ByteRange.verify("bytes 5-15/17",5,15,17,11).start==5,"Exact partial response");
        for(String header:new String[]{null,"bytes 5-16/17","bytes 5-15/18","bytes 5-15/*","bytes 4-14/17"}){
            boolean failed=false;
            try{ByteRange.verify(header,5,15,17,11);}
            catch(java.io.IOException expected){failed=true;}
            check(failed,"Reject changed or malformed response "+header);
        }
    }

    static void syncWindow(){
        check(SyncWindow.filesOnly(true,false,false),"No initial snapshot before opening editor");
        check(SyncWindow.filesOnly(false,true,false),"No document permission");
        check(SyncWindow.filesOnly(true,true,true),"Blocked editor only receives file events");
        check(!SyncWindow.filesOnly(true,true,false),"Ready editor requests a full snapshot");
        SyncWindow window=new SyncWindow();
        check(!window.canSend(),"No outgoing delta before receiving the initial snapshot");
        check(!window.reserve(2),"Too short");
        check(!window.reserve(SyncWindow.MAX_MESSAGE+1),"Oversized message");
        check(window.reserve(SyncWindow.MAX_MESSAGE),"Largest supported message");
        int other=SyncWindow.MAX_BUFFERED-SyncWindow.MAX_MESSAGE;
        check(window.reserve(other)&&!window.reserve(3),"Bound in-flight messages");
        window.release(other);
        check(window.reserve(3),"Free budget after WebView callback");
        window.receivedInitial();
        check(window.canSend()&&!window.acknowledges("saved0"),"Ignore spurious acknowledgements");
        window.sent();window.sent();
        check(window.acknowledges("saved2")&&!window.acknowledges("saved1"),"Only latest write can acknowledge state");
        window.block();
        check(!window.canSend()&&!window.reserve(3)&&!window.acknowledges("saved2"),"Block on dropped document updates");
        check(!new SyncWindow().acknowledges("saved2"),"Never acknowledge prior connection");
    }

    static void transferQueue(){
        TransferState task=new TransferState();
        long first=task.queue();
        check(first>0&&task.pending(),"Task queued");
        check(task.queue()==0,"No double queueing");
        check(task.requestCancel("已取消")&&!task.pending(),"Waiting cancellation");
        long second=task.queue();
        check(second>first,"Retry receives a new ticket");
        check(!task.begin(first,"stale"),"Canceled callback cannot execute after retry");
        check(task.begin(second,"正在上传")&&!task.begin(second,"duplicate"),"Exactly one active executor");
        check(task.requestCancel("已收回授权")&&task.pending(),"Keep service alive until active I/O exits");
        check(task.queue()==0,"No concurrent retry while canceling");
        task.failed("网络中断",false);
        check(task.status==TransferState.CANCELED&&task.detail.equals("已收回授权"),"Keep cancellation reason");
        long third=task.queue();
        check(task.begin(third,"正在上传"),"Retry canceled job");
        task.failed("网络中断",false);
        check(task.status==TransferState.FAILED&&task.detail.equals("网络中断"),"Show network error");
        long fourth=task.queue();
        check(task.begin(fourth,"正在上传"),"Retry failed job");
        task.requestCancel("已取消");
        task.succeeded("已上传到电脑");
        check(task.status==TransferState.DONE&&!task.pending(),"Committed upload supersedes late cancel");
        check(task.queue()==0,"No implicit duplicate after success");
    }

    // Mirrors 5.5.0's repeated case folding and per-keystroke sort, using the
    // same synthetic snapshot as the new index. This times filtering only, not Android drawing.
    static List<Entry> legacy(List<Entry> input,String query){
        List<Entry> out=new ArrayList<>();
        for(Entry row:input)if(row.name.toLowerCase(Locale.ROOT).contains(query.toLowerCase(Locale.ROOT)))out.add(row);
        out.sort((x,y)->x.dir!=y.dir?(x.dir?-1:1):x.name.compareToIgnoreCase(y.name));
        return out;
    }
    static long median(long[] times){
        Arrays.sort(times);
        return times[times.length/2];
    }
    static void benchmark(){
        List<Entry> input=new ArrayList<>();
        for(int i=0;i<20000;i++)input.add(file((i%3==0?"Project-":"Image-")+i+".JPG",i,i));
        Collections.shuffle(input,new Random(55));
        DirectoryIndex indexed=new DirectoryIndex(input,DirectoryIndex.NAME);
        String[] queries={"P","Pr","Pro","Proj","Proje","Projec","Project","Project-"};
        long[] old=new long[11],now=new long[11];
        for(int i=-4;i<old.length;i++){
            int count=0;
            long start=System.nanoTime();
            for(String query:queries)count+=legacy(input,query).size();
            long middle=System.nanoTime();
            for(String query:queries)count-=indexed.find(query).size();
            long stop=System.nanoTime();
            check(count==0,"Benchmark result counts");
            if(i>=0){old[i]=middle-start;now[i]=stop-middle;}
        }
        for(String query:queries)check(legacy(input,query).equals(indexed.find(query)),"Sorted search results");
        System.out.printf(Locale.ROOT,"20,000 entries, 8 successive queries, 11-run median (JVM, cached index): old %.2f ms, new %.2f ms%n",median(old)/1e6,median(now)/1e6);
    }
    public static void main(String[] args)throws Exception{
        names();directory();transferQueue();syncWindow();ranges();pages();
        if(Arrays.asList(args).contains("--benchmark"))benchmark();
        System.out.println("PASS: "+tests+" checks");
    }
}
