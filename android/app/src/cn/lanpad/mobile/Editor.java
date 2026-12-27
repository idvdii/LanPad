package cn.lanpad.mobile;


import android.content.Intent;
import android.net.Uri;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import android.util.Base64;
import java.io.*;
import java.util.*;
import okhttp3.*;
import okio.ByteString;
import static cn.lanpad.mobile.Ui.*;

/** Local-only rich editor. The page never receives credentials or a generic network/file bridge. */
final class Editor {
    final MainActivity a;
    final Lan link;
    volatile WebView view;
    WebSocket channel;
    volatile boolean allowed,done,blocked;
    boolean inside,unsaved,loaded,attempted;
    volatile int epoch=0;
    SyncWindow window;
    String state="正在连接";
    Editor(MainActivity context,Lan l){a=context;link=l;allowed=l.info.optBoolean("docs");}
    void start(){openSocket();}
    void rights(boolean value){
        if(!value&&a.preview!=null&&a.preview.doc)a.preview.dismiss();
        if(!value&&unsaved)a.note("电脑已收回文档权限。最后的修改可能未保存。");
        allowed=value;resetView();restartSocket();
    }
    void destroy(){done=true;++epoch;if(channel!=null)channel.cancel();resetView();}
    void resetView(){
        choosing=null;Call old=sending.getAndSet(null);if(old!=null)old.cancel();
        inside=loaded=unsaved=attempted=blocked=false;
        state="正在连接";
        if(view!=null){
            if(view.getParent() instanceof ViewGroup)((ViewGroup)view.getParent()).removeView(view);
            view.removeJavascriptInterface("Pad");view.stopLoading();view.destroy();view=null;
        }
    }
    void editorUnavailable(){
        if(unsaved)a.note("编辑器已关闭。最后的修改可能未保存。");
        boolean wasLoaded=loaded;
        resetView();attempted=true;
        if(wasLoaded)restartSocket();
        if(a.tab==2)a.show(2);
    }
    void back(){js("window.toList&&toList()");}
    void show(){
        if(!allowed)return;
        if(!attempted)makeView();
        if(view==null){
            a.header("协作",0,"",null);
            LinearLayout box=a.empty(R.drawable.i_filetext,"暂时无法打开编辑器","请更新系统 Android WebView 后重试。文件传输不受影响。");
            a.item(box,a.primary(R.drawable.i_refreshcw,"重新加载",()->{rights(true);a.show(2);}),16);
            a.item(a.body(),box,12);return;
        }
        if(view.getParent() instanceof ViewGroup)((ViewGroup)view.getParent()).removeView(view);
        a.fill(a.page,view);
    }
    void makeView(){
        attempted=true;
        try{
            view=new WebView(a);view.setBackgroundColor(BG);Preview.restrict(view);
            view.setWebViewClient(new WebViewClient(){
                @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest req){return true;}
                @Override public boolean shouldOverrideUrlLoading(WebView v,String url){return true;}
                @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){return r.isForMainFrame()?Preview.page(a,r,"editor.html"):thumbnail(v,r);}
                @Override public boolean onRenderProcessGone(WebView v,RenderProcessGoneDetail why){
                    if(view==v)editorUnavailable();return true;
                }
            });
            view.addJavascriptInterface(new DocBridge(view),"Pad");
            final WebView initial=view;
            view.loadUrl(Preview.BASE+"editor.html");
            // Some older system WebViews initialize but cannot execute the editor.
            a.ui.postDelayed(()->{
                if(!done&&!loaded&&view==initial)editorUnavailable();
            },8500);
        }catch(Exception|LinkageError e){resetView();attempted=true;}
    }
    private final java.util.concurrent.atomic.AtomicReference<Call> sending=new java.util.concurrent.atomic.AtomicReference<>();
    private String choosing;
    private WebResourceResponse thumbnail(WebView owner,WebResourceRequest r){
        if(!Preview.local(r)||!allowed||done||view!=owner||a.link!=link||link.closed)return Preview.blocked();
        Uri u=r.getUrl();String path=u.getEncodedPath();
        if(path==null||!path.matches("/asset/[0-9a-f]{48}"))return Preview.blocked();
        String name=u.getQueryParameter("name"),route=Preview.asset(path.substring(7),name);
        if(route==null||Preview.kind(name)!=Preview.IMAGE)return Preview.blocked();
        Response response=null;
        try{
            response=link.newCall(link.request(route).build()).execute();
            Lan.check(response);
            long length=response.body().contentLength();
            Lan.require(length>0&&length<=24*1048576L&&allowed&&!done&&owner==view&&a.link==link,"无法读取图片");
            String type=Transfers.mime(name);
            if(!type.startsWith("image/"))type="image/"+name.substring(name.lastIndexOf('.')+1).toLowerCase(Locale.ROOT);
            final Response source=response;
            InputStream input=new FilterInputStream(source.body().byteStream()){
                @Override public void close(){source.close();}
            };
            Map<String,String> headers=new HashMap<>();
            headers.put("Content-Length",Long.toString(length));headers.put("Cache-Control","no-store");
            headers.put("X-Content-Type-Options","nosniff");
            return new WebResourceResponse(type,null,200,"OK",headers,input);
        }catch(Exception ignored){if(response!=null)response.close();return Preview.blocked();}
    }
    void choose(String ticket,boolean picture){
        if(ticket==null||!ticket.matches("[0-9]{1,18}"))return;
        if(!inside||!allowed||a.tab!=2||blocked||choosing!=null||sending.get()!=null){
            js("window.assetResult('"+ticket+"',null)");
            if(choosing!=null||sending.get()!=null)a.note("请等待上一项插入完成");
            return;
        }
        choosing=ticket;
        try{
            Intent pick=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(picture?"image/*":"*/*");
            a.startActivityForResult(pick,MainActivity.ATTACH);
        }catch(Exception e){picked(null);a.note("无法打开系统文件选择器");}
    }
    void picked(Uri data){
        String token=choosing;if(token==null)return;
        WebView owner=view;
        if(!allowed||done||view==null||blocked||a.link!=link){choosing=null;return;}
        if(data==null){choosing=null;js("window.assetResult('"+token+"',null)");return;}
        status("正在插入附件");
        a.async(()->{
            Transfers.Local file=new Transfers.Local(a.getContentResolver(),data);
            Lan.require(file.size>=0&&file.size<=64*1048576L,"请选择大小已知且不超过 64 MiB 的附件");
            Lan.require(ReturnChannel.safe(file.name),"附件名称不可用");
            RequestBody body=new RequestBody(){
                @Override public MediaType contentType(){return MediaType.parse("application/octet-stream");}
                @Override public long contentLength(){return file.size;}
                @Override public void writeTo(okio.BufferedSink sink)throws IOException{
                    try(InputStream in=a.getContentResolver().openInputStream(data)){
                        if(in==null)throw new IOException("Empty file");
                        byte[] buf=new byte[65536];long count=0;int n;
                        while((n=in.read(buf))!=-1){
                            if(!allowed||done||blocked||view!=owner||link.closed||count+n>file.size)throw new InterruptedIOException();
                            sink.write(buf,0,n);count+=n;
                        }
                        if(count!=file.size)throw new IOException("File changed");
                    }
                }
            };
            Call call=link.newCall(link.request("/attach?name="+Uri.encode(file.name)).post(body).build());
            Lan.require(owner==view&&sending.compareAndSet(null,call),"附件操作已结束");
            try{
                Lan.require(allowed&&!done&&!blocked&&owner==view&&!link.closed,"会话已结束");
                try(Response res=call.execute()){
                    Lan.check(res);
                    org.json.JSONObject obj=new org.json.JSONObject(Lan.small(res,4096));
                    String name=obj.getString("name"),key=obj.getString("id");
                    Lan.require(name.equals(file.name)&&Preview.asset(key,name)!=null,"附件信息有误");
                    return new org.json.JSONObject().put("name",name).put("id",key).toString();
                }
            }finally{sending.compareAndSet(call,null);}
        },result->{
            if(done||owner!=view||!allowed||blocked||a.link!=link)return;
            choosing=null;js("window.assetResult('"+token+"',"+result+")");
            if("正在插入附件".equals(state))status(channel==null?"等待重连":unsaved?"正在保存":"已同步");
        },error->{
            if(done||owner!=view||!allowed||blocked||a.link!=link)return;
            choosing=null;js("window.assetResult('"+token+"',null)");
            if("正在插入附件".equals(state))status(channel==null?"等待重连":unsaved?"正在保存":"已同步");
            a.note(Lan.describe(error));
        });
    }
    final class DocBridge {
        final WebView owner;
        DocBridge(WebView v){owner=v;}
        boolean current(){return owner==view&&a.link==link&&!done&&allowed;}
        @JavascriptInterface public void openAsset(String id,String name){
            a.post(()->{if(current()&&inside&&a.tab==2)Preview.attachment(a,link,id,name);});
        }
        @JavascriptInterface public void pick(String token,boolean picture){
            a.post(()->{if(current())choose(token,picture);});
        }
        @JavascriptInterface public void ready(){
            a.post(()->{
                if(!current()||loaded)return;
                loaded=true;status("正在连接");restartSocket();
            });
        }
        @JavascriptInterface public void blocked(){
            a.post(()->{if(current())block("同步数据不完整。请复制未保存的内容，再重新连接。");});
        }
        @JavascriptInterface public void inside(boolean value){
            a.post(()->{if(current()){inside=value;if(a.tab==2)a.tabs.setVisibility(value?View.GONE:View.VISIBLE);}});
        }
        @JavascriptInterface public void send(String data){
            // JavascriptInterface calls arrive off the main thread. Decode there
            // so paste/reconnect payloads don't pause navigation or painting.
            final ByteString update;
            try{
                if(data==null||data.length()>SyncWindow.MAX_BASE64)throw new IllegalArgumentException();
                byte[] bytes=Base64.decode(data,Base64.NO_WRAP);
                if(bytes.length<3||bytes.length>SyncWindow.MAX_MESSAGE||bytes[0]!=1)throw new IllegalArgumentException();
                update=ByteString.of(bytes);
            }catch(IllegalArgumentException|OutOfMemoryError e){
                a.post(()->{
                    if(current()){unsaved=true;block("修改过大，无法同步。请复制未保存的内容，再重新连接。");}
                });
                return;
            }
            a.post(()->{
                if(!current()||blocked)return;
                unsaved=true;
                if(channel!=null&&window.canSend()&&channel.send(update)){window.sent();status("正在保存");}
                else status("等待重连");
            });
        }
    }
    void js(String s){if(view!=null&&!done)view.evaluateJavascript(s,null);}
    void status(String text){state=text;if(loaded)js("window.syncState&&syncState("+org.json.JSONObject.quote(text)+")");}
    void block(String reason){
        if(done||blocked)return;
        blocked=true;choosing=null;
        if(window!=null)window.block();
        Call old=sending.getAndSet(null);if(old!=null)old.cancel();
        js("window.syncBlocked&&syncBlocked("+org.json.JSONObject.quote(reason)+")");
        restartSocket();
    }
    void restartSocket(){
        ++epoch;
        if(channel!=null){channel.cancel();channel=null;}
        openSocket();
    }
    void openSocket(){
        if(done||link!=a.link||link.closed)return;
        String room=link.info.optString("room");
        if(!room.matches("[a-f0-9]{64}\\.yjs")){status("同步地址无效，请重新连接");return;}
        int id=++epoch;
        SyncWindow current=window=new SyncWindow();
        boolean fileEvents=SyncWindow.filesOnly(allowed,loaded,blocked);
        String suffix=fileEvents&&link.info.optBoolean("filesOnlySync")?"?files=1":"";
        try{
            channel=link.sync=link.client.newWebSocket(link.request("/sync/"+room+suffix).build(),new WebSocketListener(){
                @Override public void onOpen(WebSocket ws,Response r){a.post(()->{if(id==epoch&&!fileEvents)status("同步中");});}
                @Override public void onMessage(WebSocket ws,ByteString b){
                    // Older desktop builds always send a snapshot on connect.
                    // Ignore it while there is no editor to consume it.
                    if(fileEvents||id!=epoch||current.blocked())return;
                    int size=b.size(),kind=size==0?-1:b.getByte(0);
                    if(kind==2)return;
                    if((kind!=0&&kind!=1)||!current.reserve(size)){
                        current.block();
                        a.post(()->{if(id==epoch)block("文档数据过大或不完整。请复制未保存的内容，在电脑上查看。");});
                        return;
                    }
                    final String call;
                    try{call="window.rx&&rx('"+b.base64()+"')";}
                    catch(OutOfMemoryError e){
                        current.block();
                        a.post(()->{if(id==epoch)block("手机内存不足。请复制未保存的内容，在电脑上查看。");});
                        return;
                    }
                    a.post(()->{
                        if(id!=epoch||current.blocked()||done||view==null)return;
                        if(kind==0)current.receivedInitial();
                        view.evaluateJavascript(call,ignored->current.release(size));
                    });
                }
                @Override public void onMessage(WebSocket ws,String s){
                    a.post(()->{
                        if(id!=epoch||link!=a.link)return;
                        if(s.equals("folders")||s.equals("limited")&&!fileEvents)a.reloadInfo(false);
                        else if(s.equals("files")&&a.tab==1)a.files.scheduleRefresh();
                        else if(current.acknowledges(s)){unsaved=false;status("已同步");}
                        else if(s.equals("error"))status("电脑保存失败");
                    });
                }
                @Override public void onClosing(WebSocket ws,int code,String reason){ws.close(1000,"");}
                @Override public void onClosed(WebSocket ws,int c,String s){retry();}
                @Override public void onFailure(WebSocket ws,Throwable e,Response r){retry();}
                private void retry(){
                    a.post(()->{if(id!=epoch||done)return;channel=null;if(!fileEvents)status("等待重连");a.reloadInfo(false);
                        a.ui.postDelayed(()->{if(!done&&id==epoch)openSocket();},3200);
                    });
                }
            });
        }catch(Exception e){
            if(!fileEvents)status("无法连接");
            a.ui.postDelayed(()->{if(!done&&id==epoch)openSocket();},3200);
        }
    }
}
