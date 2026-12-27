package cn.lanpad.mobile;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.graphics.drawable.*;
import android.graphics.pdf.PdfRenderer;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.*;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.Future;
import okhttp3.*;
import static cn.lanpad.mobile.Ui.*;

/** One viewer for files in a desktop share and documents' attachment copies. */
final class Preview extends Dialog {
    static final int NONE=FileInfo.NONE,IMAGE=FileInfo.IMAGE,VIDEO=FileInfo.VIDEO,AUDIO=FileInfo.AUDIO,
        TEXT=FileInfo.TEXT,OFFICE=FileInfo.OFFICE,PDF=FileInfo.PDF;
    static final int BLACK=0xff0c1216;
    static int kind(String name){
        return FileInfo.kind(name);
    }
    static final class Item {
        final String name,route;
        final long size;
        final Runnable save;
        final int kind;
        Item(String n,long bytes,String url,Runnable fn){name=n;size=bytes;route=url;kind=Preview.kind(n);save=fn;}
    }
    static String asset(String id,String name){
        if(id==null||!id.matches("[0-9a-f]{48}")||name==null||name.length()>260||!ReturnChannel.safe(name))return null;
        return "/asset?id="+id+"&name="+Uri.encode(name);
    }
    static void attachment(MainActivity a,Lan l,String id,String name){
        String url=asset(id,name);if(url==null||!l.info.optBoolean("docs")||l!=a.link)return;
        Runnable save=()->{
            if(l!=a.link||!l.info.optBoolean("docs"))return;
            Transfers.Job job=new Transfers.Job(l,false,"","",name,-1,null);job.attachment=url;
            a.files.saveToPhone(job);
        };
        if(kind(name)==NONE){a.confirm("文件附件",name+"\n该类型暂不支持预览。","保存到手机",save);return;}
        open(a,l,Collections.singletonList(new Item(name,-1,url,save)),0,true);
    }
    static void open(MainActivity a,Lan l,List<Item> items,int pos,boolean doc){
        if(a.isFinishing()||a.isDestroyed()||a.link!=l||l.closed||pos<0||pos>=items.size())return;
        if(a.preview!=null)a.preview.dismiss();
        a.quiet();
        Preview v=new Preview(a,l,items,pos,doc);a.preview=v;
        v.show();v.getWindow().setLayout(MATCH,MATCH);
        if(Build.VERSION.SDK_INT>=30){
            WindowInsetsController c=v.getWindow().getDecorView().getWindowInsetsController();
            if(c!=null)c.setSystemBarsAppearance(0,WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS|WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
        }
        v.root.requestApplyInsets();v.load();
    }
    static void purge(MainActivity a){
        File dir=new File(a.getCacheDir(),"preview-v1");
        File[] list=dir.listFiles();
        if(list!=null)for(File f:list)if(f.isFile()&&f.getName().startsWith("view-"))f.delete();
    }
    final MainActivity a;
    final Lan link;
    final boolean doc;
    final List<Item> items;
    final LinearLayout root,top,nav;
    final TextView title,count;
    final ImageView prev,next;
    final FrameLayout stage;
    PlayerPane player;
    WebView reader;
    volatile int epoch;
    volatile Call loading;
    Future<?> worker;
    volatile File temp;
    volatile boolean closed;
    int index,pages=1,page=0;
    boolean chrome=true;
    Preview(MainActivity host,Lan l,List<Item> data,int start,boolean isDocument){
        super(host,R.style.Scanner);
        a=host;link=l;doc=isDocument;items=data;index=start;
        Window window=getWindow();
        window.setBackgroundDrawable(new ColorDrawable(BLACK));window.setStatusBarColor(Color.TRANSPARENT);window.setNavigationBarColor(BLACK);
        if(Build.VERSION.SDK_INT>=30)window.setDecorFitsSystemWindows(false);
        if(Build.VERSION.SDK_INT>=29)window.setNavigationBarContrastEnforced(false);
        root=a.col();root.setBackgroundColor(BLACK);setContentView(root);
        if(Build.VERSION.SDK_INT>=30)root.setOnApplyWindowInsetsListener((v,ins)->{
            Insets s=ins.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
            v.setPadding(s.left,s.top,s.right,s.bottom);return ins;
        });
        top=a.pad(a.row(),4,4);
        a.add(top,action(R.drawable.i_arrowleft,"关闭预览",this::dismiss),48,48);
        title=a.one(a.text("",16,WHITE,true));title.setGravity(Gravity.CENTER_VERTICAL);a.fill(top,title);
        a.add(top,action(R.drawable.i_download,"保存到手机",()->{
            Item entry=item();dismiss();if(link==a.link)entry.save.run();
        }),48,48);
        a.item(root,top,0);
        stage=a.fill(root,new FrameLayout(a));
        nav=a.pad(a.row(),8,0);
        prev=action(R.drawable.i_chevronleft,"上一项",()->move(-1));next=action(R.drawable.i_chevronright,"下一项",()->move(1));
        a.add(nav,prev,54,50);
        count=a.text("",14,0xffd5e3e2,false);count.setGravity(Gravity.CENTER);a.fill(nav,count);
        a.add(nav,next,54,50);a.item(root,nav,0);
        setOnDismissListener(dialog->close());
    }
    ImageView action(int icon,String label,Runnable click){ImageView i=a.action(icon,label,click);i.setColorFilter(WHITE);return i;}
    private Item current;
    private int currentIndex=-1;
    Item item(){
        if(index!=currentIndex){current=items.get(index);currentIndex=index;}
        return current;
    }
    boolean ok(int id){return !closed&&epoch==id&&a.preview==this&&a.link==link&&!link.closed&&(!doc||link.info.optBoolean("docs"));}
    void toggleChrome(){showChrome(!chrome);}
    void showChrome(boolean value){
        chrome=value;top.setVisibility(chrome?View.VISIBLE:View.GONE);
        boolean pdf=item().kind==PDF;
        int n=pdf?pages:items.size(),at=pdf?page:index;
        nav.setVisibility(chrome&&n>1?View.VISIBLE:View.GONE);
        prev.setEnabled(at>0);prev.setAlpha(at>0?1:.35f);next.setEnabled(at<n-1);next.setAlpha(at<n-1?1:.35f);
        count.setText((at+1)+" / "+n+(pdf?" 页":""));
    }
    void move(int delta){
        if(closed||a.preview!=this||link.closed)return;
        if(item().kind==PDF){
            if(page+delta<0||page+delta>=pages||temp==null)return;
            page+=delta;showChrome(chrome);renderPdf(temp);return;
        }
        if(index+delta<0||index+delta>=items.size())return;
        index+=delta;load();
    }
    void message(String text){
        if(closed)return;
        // A failed swipe or decode may follow a fullscreen image. Restore
        // navigation so the user can still save, skip or close the file.
        showChrome(true);
        stage.removeAllViews();
        TextView msg=a.pad(a.text(text,15,0xffd8e6e5,false),26,20);msg.setGravity(Gravity.CENTER);
        stage.addView(msg,new FrameLayout.LayoutParams(MATCH,WRAP,Gravity.CENTER));
    }
    void spinner(){
        stage.removeAllViews();stage.addView(new ProgressBar(a),new FrameLayout.LayoutParams(a.dp(40),a.dp(40),Gravity.CENTER));
    }
    void pauseMedia(){if(player!=null)player.pause();}
    @Override public void dismiss(){close();super.dismiss();}
    void close(){
        if(closed)return;closed=true;clear();if(a.preview==this)a.preview=null;
    }
    void clear(){
        Call c;
        synchronized(this){epoch++;c=loading;loading=null;}
        if(c!=null)c.cancel();
        if(worker!=null){worker.cancel(true);worker=null;}
        if(player!=null){player.release();player=null;}
        stage.removeAllViews();
        if(reader!=null){reader.stopLoading();reader.destroy();reader=null;}
        File f=temp;temp=null;if(f!=null)f.delete();
    }
    void load(){
        if(closed||a.preview!=this||link.closed)return;
        clear();page=0;pages=1;
        Item entry=item();title.setText(entry.name);title.setTooltipText(entry.name);showChrome(chrome);
        if(entry.kind==VIDEO||entry.kind==AUDIO){
            player=new PlayerPane(this);stage.addView(player,new FrameLayout.LayoutParams(MATCH,MATCH));return;
        }
        int mb=entry.kind==TEXT?8:entry.kind==OFFICE?48:96;
        if(entry.size>mb*1048576L){
            message("文件超过 "+mb+" MiB 的预览上限，可点右上角保存原件。");return;
        }
        spinner();final int id=epoch;
        worker=a.io.submit(()->{
            File local=null;
            try{
                local=fetch(id,entry,mb*1048576);
                if(!ok(id)){local.delete();return;}
                final File f=local;
                final Drawable img=entry.kind==IMAGE?picture(f):null;
                a.ui.post(()->{
                    if(!ok(id)){f.delete();return;}
                    temp=f;
                    if(img!=null)showPicture(img);
                    else if(entry.kind==PDF)renderPdf(f);
                    else showDocument(f,entry,id);
                });
            }catch(Exception|OutOfMemoryError error){
                if(local!=null)local.delete();a.post(()->{if(ok(id))message(error instanceof Lan.Notice?error.getMessage():"未能读取文件，请刷新目录或保存原件后打开。");});
            }
        });
    }
    File fetch(int id,Item entry,int max)throws Exception{
        File dir=new File(a.getCacheDir(),"preview-v1");
        Lan.require(dir.isDirectory()||dir.mkdirs(),"无法创建预览缓存");
        File f=File.createTempFile("view-",".tmp",dir);
        boolean success=false;
        try{
            Call c=link.newCall(link.request(entry.route).build());
            synchronized(this){
                if(!ok(id)){c.cancel();throw new InterruptedIOException();}
                loading=c;
            }
            try(Response r=c.execute()){
                Lan.check(r);Lan.require(r.body()!=null,"没有收到文件");
                long size=r.body().contentLength();
                Lan.require(size<=max,"文件较大，请保存原件后打开");
                Lan.require(entry.size<0||entry.size==size,"文件已更新，请刷新目录");
                Lan.require(size<0||dir.getUsableSpace()>size+5242880,"手机缓存空间不足");
                try(InputStream input=r.body().byteStream();OutputStream output=new BufferedOutputStream(new FileOutputStream(f))){
                    byte[] block=new byte[65536];int n,total=0;
                    while((n=input.read(block))!=-1){
                        if(Thread.currentThread().isInterrupted()||!ok(id))throw new InterruptedIOException();
                        total+=n;Lan.require(total<=max,"超过文件预览上限");output.write(block,0,n);
                    }
                    Lan.require(size<0||total==size,"文件不完整，请重试");
                }
                success=true;return f;
            }
        }finally{
            synchronized(this){if(id==epoch)loading=null;}
            if(!success)f.delete();
        }
    }
    static Drawable picture(File file)throws Exception{
        long pixels=Math.min(13000000L,Runtime.getRuntime().maxMemory()/22);
        if(Build.VERSION.SDK_INT>=28){
            return ImageDecoder.decodeDrawable(ImageDecoder.createSource(file),(decoder,info,src)->{
                long w=info.getSize().getWidth(),h=info.getSize().getHeight();
                double reduction=Math.max(Math.max(w,h)/6400.0,Math.sqrt((double)w*h/(info.isAnimated()?Math.min(pixels,2500000):pixels)));
                if(reduction>1)decoder.setTargetSize(Math.max(1,(int)(w/reduction)),Math.max(1,(int)(h/reduction)));
            });
        }
        BitmapFactory.Options opt=new BitmapFactory.Options();opt.inJustDecodeBounds=true;
        BitmapFactory.decodeFile(file.getPath(),opt);
        Lan.require(opt.outWidth>0&&opt.outHeight>0,"系统无法解码这张图片，请下载后查看。");
        int sample=1;
        while((long)(opt.outWidth/sample)*(opt.outHeight/sample)>pixels||Math.max(opt.outWidth,opt.outHeight)/sample>5500)sample*=2;
        opt.inJustDecodeBounds=false;opt.inSampleSize=sample;
        Bitmap bmp=BitmapFactory.decodeFile(file.getPath(),opt);
        Lan.require(bmp!=null,"系统无法解码这张图片，请下载后查看。");
        try{
            int o=new ExifInterface(file.getPath()).getAttributeInt(ExifInterface.TAG_ORIENTATION,1);
            Matrix m=new Matrix();
            if(o==3||o==4)m.postRotate(180);else if(o==6||o==5)m.postRotate(90);else if(o==8||o==7)m.postRotate(-90);
            if(o==2||o==4||o==5||o==7)m.postScale(-1,1);
            if(!m.isIdentity())bmp=Bitmap.createBitmap(bmp,0,0,bmp.getWidth(),bmp.getHeight(),m,true);
        }catch(IOException ignored){}
        return new BitmapDrawable((android.content.res.Resources)null,bmp);
    }
    void showPicture(Drawable d){
        stage.removeAllViews();stage.addView(new ZoomImage(this,d),new FrameLayout.LayoutParams(MATCH,MATCH));
    }
    void renderPdf(File file){
        int id=++epoch,p=page;spinner();
        if(worker!=null)worker.cancel(true);
        worker=a.io.submit(()->{
            try(ParcelFileDescriptor fd=ParcelFileDescriptor.open(file,ParcelFileDescriptor.MODE_READ_ONLY);
                PdfRenderer pdf=new PdfRenderer(fd);PdfRenderer.Page sheet=pdf.openPage(p)){
                final int n=pdf.getPageCount();
                int w=sheet.getWidth(),h=sheet.getHeight();
                double budget=Math.min(6800000L,Runtime.getRuntime().maxMemory()/32);
                double ratio=Math.min(4800.0/Math.max(w,h),Math.sqrt(budget/((double)w*h)));
                if(!ok(id))return;
                Bitmap bmp=Bitmap.createBitmap(Math.max(1,(int)(w*ratio)),Math.max(1,(int)(h*ratio)),Bitmap.Config.ARGB_8888);
                bmp.eraseColor(WHITE);sheet.render(bmp,null,null,PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                a.ui.post(()->{
                    if(!ok(id)){bmp.recycle();return;}
                    pages=n;showPicture(new BitmapDrawable(a.getResources(),bmp));showChrome(chrome);
                });
            }catch(Exception|OutOfMemoryError error){a.post(()->{if(ok(id))message("无法预览此页，请检查 PDF 是否加密或损坏。");});}
        });
    }
    static final String BASE="https://lanpad.invalid/";
    static WebResourceResponse page(Context context,WebResourceRequest request,String file){
        if(!request.isForMainFrame()||!"GET".equals(request.getMethod())||!(BASE+file).equals(request.getUrl().toString()))return blocked();
        try{
            return new WebResourceResponse("text/html","UTF-8",200,"OK",Collections.singletonMap("Cache-Control","no-store"),context.getAssets().open(file));
        }catch(IOException error){return blocked();}
    }
    static WebResourceResponse blocked(){
        return new WebResourceResponse("text/plain","UTF-8",403,"Forbidden",Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
    }
    static boolean local(WebResourceRequest request){
        Uri u=request.getUrl();
        return !request.isForMainFrame()&&"GET".equals(request.getMethod())&&"https".equals(u.getScheme())&&"lanpad.invalid".equals(u.getEncodedAuthority());
    }
    static void restrict(WebView v){
        WebSettings s=v.getSettings();
        s.setJavaScriptEnabled(true);s.setAllowFileAccess(false);s.setAllowContentAccess(false);s.setDomStorageEnabled(false);
        s.setAllowFileAccessFromFileURLs(false);s.setAllowUniversalAccessFromFileURLs(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setGeolocationEnabled(false);s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        v.setDownloadListener((url,agent,disposition,type,length)->{});
    }
    void showDocument(File file,Item entry,int id){
        try{
            if(WebView.getCurrentWebViewPackage()==null){fallback(file,entry,id);return;}
            WebView w=reader=new WebView(a);
            restrict(w);w.setBackgroundColor(WHITE);
            w.getSettings().setBuiltInZoomControls(true);w.getSettings().setDisplayZoomControls(false);
            w.setWebViewClient(new WebViewClient(){
                @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest req){return true;}
                @Override public boolean shouldOverrideUrlLoading(WebView v,String url){return true;}
                @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
                    if(r.isForMainFrame())return page(a,r,"preview.html");
                    if(!local(r)||!"/payload".equals(r.getUrl().getEncodedPath())||!ok(id))return blocked();
                    try{
                        Map<String,String> headers=new HashMap<>();
                        headers.put("X-LanPad-Name",Uri.encode(entry.name));headers.put("Cache-Control","no-store");
                        // WebView derives Content-Length for a FileInputStream. Sending
                        // our own as well yields e.g. "265, 265" on WebView 124.
                        headers.put("X-LanPad-Size",Long.toString(file.length()));
                        return new WebResourceResponse("application/octet-stream",null,200,"OK",headers,new FileInputStream(file));
                    }catch(IOException e){return blocked();}
                }
                @Override public void onPageFinished(WebView v,String url){
                    if(!ok(id)||v!=reader)return;
                    v.evaluateJavascript("window.lpViewerStarted===true",result->{
                        if(v!=reader||!ok(id)||"true".equals(result))return;
                        stage.removeAllViews();reader=null;v.destroy();fallback(file,entry,id);
                    });
                }
                @Override public boolean onRenderProcessGone(WebView v,RenderProcessGoneDetail why){
                    if(reader==v){stage.removeAllViews();reader=null;v.destroy();if(ok(id))fallback(file,entry,id);}return true;
                }
            });
            stage.removeAllViews();stage.addView(w,new FrameLayout.LayoutParams(MATCH,MATCH));
            w.loadUrl(BASE+"preview.html");
        }catch(Exception|LinkageError error){
            stage.removeAllViews();if(reader!=null){reader.destroy();reader=null;}
            fallback(file,entry,id);
        }
    }
    void fallback(File file,Item entry,int id){
        spinner();
        worker=a.io.submit(()->{
            try{
                OfflineReader content=new OfflineReader(a);
                content.load(file,entry);
                a.post(()->{
                    if(!ok(id))return;
                    stage.removeAllViews();
                    try{stage.addView(content.makeView(),new FrameLayout.LayoutParams(MATCH,MATCH));}
                    catch(RuntimeException|OutOfMemoryError fail){message("简版预览无法显示此文件，可保存原件后查看。");}
                });
            }catch(Exception|OutOfMemoryError e){
                a.post(()->{if(ok(id))message(e instanceof Lan.Notice?e.getMessage():"此文件无法用简版预览打开，请更新系统 WebView 或保存原件后查看。");});
            }
        });
    }
}
