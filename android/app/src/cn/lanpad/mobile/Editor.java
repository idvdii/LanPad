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
    volatile boolean allowed,done;
    boolean inside,unsaved,loaded,attempted,unavailable;
    volatile int epoch=0;
    int sent=0;
    final Deque<String> queue=new ArrayDeque<>();
    long pendingBytes;
    String state="正在连接";
    Editor(MainActivity context,Lan l){a=context;link=l;allowed=l.info.optBoolean("docs");}
    void start(){openSocket();}
    void rights(boolean value){
        if(!value&&a.preview!=null&&a.preview.doc)a.preview.dismiss();
        allowed=value;resetView();++epoch;if(channel!=null)channel.cancel();openSocket();
    }
    void destroy(){done=true;++epoch;if(channel!=null)channel.cancel();resetView();}
    void resetView(){
        choosing=null;Call old=sending;if(old!=null)old.cancel();sending=null;
        inside=loaded=unsaved=attempted=unavailable=false;pendingBytes=0;queue.clear();
        if(view!=null){
            if(view.getParent() instanceof ViewGroup)((ViewGroup)view.getParent()).removeView(view);
            view.removeJavascriptInterface("Pad");view.stopLoading();view.destroy();view=null;
        }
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
                    if(view==v){resetView();attempted=unavailable=true;if(a.tab==2)a.show(2);}return true;
                }
            });
            view.addJavascriptInterface(new DocBridge(view),"Pad");
            final WebView initial=view;
            view.loadUrl(Preview.BASE+"editor.html");
            // Some older system WebViews initialize but cannot execute the editor.
            a.ui.postDelayed(()->{
                if(!done&&!loaded&&view==initial){
                    resetView();attempted=unavailable=true;
                    if(a.tab==2)a.show(2);
                }
            },8500);
        }catch(Exception|LinkageError e){resetView();attempted=unavailable=true;}
    }
    private volatile Call sending;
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
        if(!inside||!allowed||a.tab!=2||ticket==null||!ticket.matches("[0-9]{1,18}"))return;
        if(choosing!=null||sending!=null){a.note("请等待上一项插入完成");return;}
        choosing=ticket;
        try{
            Intent pick=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(picture?"image/*":"*/*");
            a.startActivityForResult(pick,MainActivity.ATTACH);
        }catch(Exception e){picked(null);a.note("无法打开系统文件选择器");}
    }
    void picked(Uri data){
        String token=choosing;if(token==null)return;
        int id=epoch;
        if(!allowed||done||view==null||a.link!=link){choosing=null;return;}
        if(data==null){choosing=null;js("window.assetResult('"+token+"',null)");return;}
        status("正在插入附件");
        a.async(()->{
            Transfers.Local file=new Transfers.Local(a.getContentResolver(),data);
            Lan.require(file.size>=0&&file.size<=64*1048576L,"请选择大小已知且不超过 64 MB 的附件");
            Lan.require(ReturnChannel.safe(file.name),"附件名称不可用");
            RequestBody body=new RequestBody(){
                @Override public MediaType contentType(){return MediaType.parse("application/octet-stream");}
                @Override public long contentLength(){return file.size;}
                @Override public void writeTo(okio.BufferedSink sink)throws IOException{
                    try(InputStream in=a.getContentResolver().openInputStream(data)){
                        if(in==null)throw new IOException("Empty file");
                        byte[] buf=new byte[65536];long count=0;int n;
                        while((n=in.read(buf))!=-1){
                            if(!allowed||done||id!=epoch||link.closed||count+n>file.size)throw new InterruptedIOException();
                            sink.write(buf,0,n);count+=n;
                        }
                        if(count!=file.size)throw new IOException("File changed");
                    }
                }
            };
            Call call=link.newCall(link.request("/attach?name="+Uri.encode(file.name)).post(body).build());
            sending=call;
            try{
                Lan.require(allowed&&!done&&id==epoch&&!link.closed,"会话已结束");
                try(Response res=call.execute()){
                    Lan.check(res);
                    org.json.JSONObject obj=new org.json.JSONObject(Lan.small(res,4096));
                    String name=obj.getString("name"),key=obj.getString("id");
                    Lan.require(name.equals(file.name)&&Preview.asset(key,name)!=null,"附件信息有误");
                    return new org.json.JSONObject().put("name",name).put("id",key).toString();
                }
            }finally{if(sending==call)sending=null;}
        },result->{
            if(done||id!=epoch||!allowed||a.link!=link)return;
            choosing=null;js("window.assetResult('"+token+"',"+result+")");
        },error->{
            if(done||id!=epoch||!allowed||a.link!=link)return;
            choosing=null;js("window.assetResult('"+token+"',null)");status(unsaved?"正在保存":"已同步");a.note(Lan.describe(error));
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
            a.post(()->{if(!current())return;loaded=true;status(state);while(!queue.isEmpty())js(queue.removeFirst());pendingBytes=0;});
        }
        @JavascriptInterface public void inside(boolean value){
            a.post(()->{if(current()){inside=value;if(a.tab==2)a.tabs.setVisibility(value?View.GONE:View.VISIBLE);}});
        }
        @JavascriptInterface public void send(String data){
            if(data==null||data.length()>22*1024*1024)return;
            a.post(()->{
                if(!current())return;
                try{
                    byte[] b=Base64.decode(data,Base64.NO_WRAP);
                    if(b.length<2||b[0]!=1)return;
                    unsaved=true;
                    if(channel!=null&&channel.send(ByteString.of(b))){sent++;status("正在保存");}
                    else status("等待重连");
                }catch(IllegalArgumentException ignored){}
            });
        }
    }
    void js(String s){if(view!=null&&!done)view.evaluateJavascript(s,null);}
    void status(String text){state=text;if(loaded)js("window.syncState&&syncState("+org.json.JSONObject.quote(text)+")");}
    void receive(ByteString bytes){
        if(!allowed||bytes.size()<2||(bytes.getByte(0)!=0&&bytes.getByte(0)!=1))return;
        if(bytes.size()>12*1024*1024||pendingBytes+bytes.size()>16*1024*1024){status("文档过大，请在电脑上查看");return;}
        String call="window.rx&&rx('"+bytes.base64()+"')";
        if(loaded)js(call);
        else{queue.add(call);pendingBytes+=bytes.size();}
    }
    void openSocket(){
        if(done||link!=a.link||link.closed)return;
        String room=link.info.optString("room");
        if(!room.matches("[a-f0-9]{64}\\.yjs"))return;
        int id=++epoch;sent=0;
        try{
            channel=link.sync=link.client.newWebSocket(link.request("/sync/"+room).build(),new WebSocketListener(){
                @Override public void onOpen(WebSocket ws,Response r){a.post(()->{if(id==epoch)status("同步中");});}
                @Override public void onMessage(WebSocket ws,ByteString b){a.post(()->{if(id==epoch)receive(b);});}
                @Override public void onMessage(WebSocket ws,String s){
                    a.post(()->{
                        if(id!=epoch||link!=a.link)return;
                        if(s.equals("folders")||s.equals("limited"))a.reloadInfo(false);
                        else if(s.equals("files")&&a.tab==1&&a.tasks.activeCount()==0)a.files.refresh();
                        else if(s.equals("saved"+sent)){unsaved=false;status("已同步");}
                        else if(s.equals("error"))status("电脑保存失败");
                    });
                }
                @Override public void onClosing(WebSocket ws,int code,String reason){ws.close(1000,"");}
                @Override public void onClosed(WebSocket ws,int c,String s){retry();}
                @Override public void onFailure(WebSocket ws,Throwable e,Response r){retry();}
                private void retry(){
                    a.post(()->{if(id!=epoch||done)return;channel=null;status("等待重连");a.reloadInfo(false);
                        a.ui.postDelayed(()->{if(!done&&id==epoch)openSocket();},3200);
                    });
                }
            });
        }catch(Exception e){status("无法连接");}
    }
}
