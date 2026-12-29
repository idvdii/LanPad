package cn.lanpad.mobile;


import android.net.Uri;
import android.os.Build;
import org.json.*;
import javax.net.ssl.*;
import java.io.*;
import java.net.*;
import java.security.*;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.*;
import java.util.concurrent.TimeUnit;
import okhttp3.*;
import static java.nio.charset.StandardCharsets.UTF_8;

/** Pinned connection to the selected LanPad service. Session cookies stay in memory. */
final class Lan {
    static final String HEX="[A-F0-9]", PIN=HEX+"{26}", FP=HEX+"{64}";
    static final SecureRandom RNG = new SecureRandom();
    static final char[] DIGITS="0123456789abcdef".toCharArray();
    static final MediaType BIN=MediaType.get("application/octet-stream");
    static final RequestBody EMPTY=RequestBody.create(new byte[0],BIN);
    static String hex(byte[] b) {
        char[] out=new char[b.length*2];
        for(int i=0;i<b.length;i++){out[i*2]=DIGITS[(b[i]>>4)&15];out[2*i+1]=DIGITS[b[i]&15];}
        return new String(out);
    }
    static String random(int bytes){byte[] b=new byte[bytes];RNG.nextBytes(b);return hex(b);}
    static String hash(byte[] data) throws Exception{return hex(MessageDigest.getInstance("SHA-256").digest(data));}
    static boolean local(String ip){return NearbyWire.privateIp(ip);}
    static class Notice extends IOException {Notice(String s){super(s);}}
    static final class SessionEnded extends Notice {SessionEnded(){super("会话结束，请重新连接");}}
    static void require(boolean test,String message) throws Notice{if(!test)throw new Notice(message);}
    static String describe(Throwable e){
        for(Throwable x=e;x!=null;x=x.getCause())if(x instanceof Notice)return x.getMessage();
        if(e instanceof SocketTimeoutException)return "连接超时，请确认对方仍在线，或检查申请是否已过期";
        if(e instanceof SSLException||e instanceof CertificateException)return "设备标识已变化或证书已过期，请刷新列表或重新扫码";
        if(e instanceof SecurityException)return "访问权限不足，请检查局域网权限或重新选择文件";
        if(e instanceof ConnectException||e instanceof NoRouteToHostException||e instanceof UnknownHostException)return "无法访问对方，请确认同桌正在运行，检查两端的网络和防火墙。";
        if(e instanceof FileNotFoundException)return "找不到文件，请刷新列表或重新选择";
        for(Throwable x=e;x!=null;x=x.getCause())
            if(x instanceof EOFException||x instanceof SocketException)return "与对方的连接已中断，请检查网络后重试";
        if(e instanceof JSONException)return "未收到有效的同桌数据，请检查双方版本";
        if(e instanceof InterruptedIOException)return "操作已中断，请重试";
        if(e instanceof IOException&&e.getMessage()!=null&&e.getMessage().contains("ENOSPC"))return "手机空间不足";
        return "操作未完成，请确认对方在线、权限有效后重试";
    }
    static class Target {
        final String address, fingerprint, pass;
        final boolean auto;
        Target(String address,String fingerprint,String pass,boolean auto){this.address=address;this.fingerprint=fingerprint;this.pass=pass;this.auto=auto;}
        static Target read(String rawAddress,String rawPass) throws Notice{
            String addr=rawAddress.trim(),pass=rawPass.trim(),fp="";
            if(addr.startsWith("LP53|")||addr.startsWith("LANPAD1|")||addr.startsWith("LP54|")){pass=addr;addr="";}
            require(!pass.startsWith("LP54|"),"这是两台电脑的跨网段配对码。请用「连接信息」里的二维码或直连码。");
            if(pass.startsWith("LP53|")||pass.startsWith("LANPAD1|")){
                String[] p=pass.split("\\|",-1);
                require(p.length==4&&p[2].matches(FP)&&p[3].matches(PIN),"直连码不完整，请重新复制");
                addr=p[1];fp=p[2];pass=p[3];
            }else{
                if(addr.startsWith("https://"))addr=addr.substring(8);
                int pos=addr.indexOf('#');
                if(pos>=0){fp=addr.substring(pos+1).toUpperCase(Locale.ROOT);addr=addr.substring(0,pos);require(fp.matches(FP),"请复制完整的电脑地址和指纹");}
                if(addr.endsWith("/"))addr=addr.substring(0,addr.length()-1);
                if(!addr.contains(":")&&!addr.isEmpty())addr+=":17652";
            }
            String[] a=addr.split(":",-1);
            require(a.length==2&&local(a[0])&&a[1].matches("176(5[2-9]|[6-9][0-9])"),"请使用电脑「连接信息」中的局域网地址和端口");
            boolean auto=pass.toUpperCase(Locale.ROOT).matches(PIN);
            if(auto){
                pass=pass.toUpperCase(Locale.ROOT);
                if(fp.isEmpty())fp=pass.substring(0,16);
                require(fp.startsWith(pass.substring(0,16)),"限时码与电脑不匹配，请重新复制");
            }else{
                require(!pass.isEmpty(),"请输入连接码");
                require(fp.matches(FP)&&pass.codePointCount(0,pass.length())>=12&&pass.codePointCount(0,pass.length())<=64,"请使用限时码，或用含指纹的地址和自定义码");
            }
            return new Target(addr,fp,pass,auto);
        }
    }
    static final class Device {
        final String address,fp,platform,name;
        final boolean ready,nearby;
        Device(String a,String f,String p,boolean r){this(new NearbyWire.Peer(a,f,p,"",r,false));}
        Device(NearbyWire.Peer peer){
            address=peer.address;fp=peer.fp;platform=peer.platform;name=peer.name;ready=peer.ready;nearby=peer.nearby;
        }
        boolean phone(){return "Android".equals(platform);}
        String key(){return fp+"@"+address+"@"+platform;}
        String label(){return NearbyWire.label(platform,fp,name);}
        String ip(){return address.substring(0,address.indexOf(':'));}
        Target localTarget()throws Notice{
            String[] p=address.split(":",-1);
            require(nearby&&p.length==2&&local(p[0])&&NearbyWire.PORT.matcher(p[1]).matches()&&
                NearbyWire.FP.matcher(fp).matches(),"请刷新附近的设备后重试");
            return new Target(address,fp,"",false);
        }
    }

    /** Trust only the QR, code or discovered pin and the selected IP, including all later requests. */
    static final class Pin implements X509TrustManager{
        volatile String match;
        final String ip;
        Pin(Target t){match=t.fingerprint;ip=t.address.split(":")[0];}
        public void checkClientTrusted(X509Certificate[] chain,String auth)throws CertificateException{throw new CertificateException();}
        public X509Certificate[] getAcceptedIssuers(){return new X509Certificate[0];}
        public synchronized void checkServerTrusted(X509Certificate[] chain,String auth)throws CertificateException{
            if(chain==null||chain.length==0)throw new CertificateException();
            X509Certificate leaf=chain[0];
            leaf.checkValidity();
            boolean ok=false;
            Collection<List<?>> sans=leaf.getSubjectAlternativeNames();
            if(sans!=null)for(List<?> san:sans)if(san.size()>1&&Integer.valueOf(7).equals(san.get(0))&&ip.equals(san.get(1)))ok=true;
            if(!ok)throw new CertificateException("IP");
            String fp;
            try{fp=hash(leaf.getEncoded()).toUpperCase(Locale.ROOT);}catch(Exception e){throw new CertificateException(e);}
            if(!fp.startsWith(match))throw new CertificateException("Fingerprint");
            match=fp;
        }
    }
    final String address,base,userAgent;
    final boolean remote;
    final OkHttpClient client;
    private final OkHttpClient reader;
    final Pin pin;
    volatile String cookie="";
    volatile JSONObject info;
    volatile boolean closed;
    volatile WebSocket sync;
    volatile ReturnChannel reverse;
    volatile String nearbyName;
    volatile PhoneShare phoneShare;
    volatile Runnable onClose;
    boolean phone(){return info!=null&&info.optBoolean("phone");}
    boolean nearby(){return info!=null&&info.optBoolean("nearbyLink");}
    Lan(Target t,String version)throws Exception{this(t,version,false);}
    Lan(RemoteWire.Endpoint home,String version)throws Exception{
        this(new Target(home.address,home.fp,"",false),version,true);
    }
    private Lan(Target t,String version,boolean remote)throws Exception{
        this.remote=remote;
        address=t.address; base="https://"+address;pin=new Pin(t);
        userAgent="LanPad-Android/"+(version.matches("[0-9A-Za-z.+_-]+")?version:"unknown");
        SSLContext context=SSLContext.getInstance("TLS");
        context.init(null,new TrustManager[]{pin},null);
        client=new OkHttpClient.Builder().proxy(java.net.Proxy.NO_PROXY).sslSocketFactory(context.getSocketFactory(),pin)
            .connectionSpecs(Collections.singletonList(ConnectionSpec.MODERN_TLS)).followRedirects(false).followSslRedirects(false)
            .connectionPool(new ConnectionPool(4,4500,TimeUnit.MILLISECONDS))
            .retryOnConnectionFailure(false).connectTimeout(10,TimeUnit.SECONDS).writeTimeout(60,TimeUnit.SECONDS)
            .readTimeout(65,TimeUnit.SECONDS).pingInterval(25,TimeUnit.SECONDS).build();
        // Android's document chooser can outlive an idle desktop connection. Only
        // replay reads on a stale socket. Approval and file mutations stay single shot.
        reader=client.newBuilder().retryOnConnectionFailure(true).build();
    }
    Call newCall(Request req){
        return ("GET".equals(req.method())?reader:client).newCall(req);
    }
    Request.Builder request(String route)throws Notice{
        require(!closed&&route.startsWith("/")&&!route.startsWith("//"),"连接已断开");
        require(!remote||RemoteSession.permits(route,info),"远程访问仅可查看和下载指定目录");
        Request.Builder r=new Request.Builder().url(base+route).header("Origin",base).header("X-LanPad","1").header("Accept-Encoding","identity").header("User-Agent",userAgent);
        if(!cookie.isEmpty())r.header("Cookie",cookie);
        return r;
    }
    // Display exactly the requester name the desktop receives. It helps the
    // owner identify a pending request and is never used as a credential.
    static String requestName(){
        String value="Android · "+Build.MODEL;
        return value.substring(0,Math.min(value.length(),40));
    }
    void login(Target t)throws Exception{
        Request.Builder r=request("/login").post(EMPTY).header("X-Device",Uri.encode(requestName()));
        if(t.auto)r.header("X-Pin",t.pass);else r.header("X-Secret",Uri.encode(java.text.Normalizer.normalize(t.pass,java.text.Normalizer.Form.NFC)));
        try(Response res=client.newBuilder().readTimeout(100,TimeUnit.SECONDS).build().newCall(r.build()).execute()){
            String body=small(res,1024*1024);
            if(!res.isSuccessful()){
                if(res.code()==423||body.contains("共享已锁定"))throw new Notice("电脑已暂停共享。请在电脑设置中恢复共享后重新扫码。");
                if(body.contains("请使用同桌的加密地址"))throw new Notice("电脑还没有共享文件夹。请先在电脑上点「共享本机文件夹」。");
                if(body.contains("主机拒绝或请求超时"))throw new Notice("电脑拒绝了请求或审批超时。请在电脑上确认后重新连接。");
                if(body.contains("尝试过多"))throw new Notice("连接码错误次数过多，请等待 5 分钟再试。");
                if(body.contains("已有待处理请求"))throw new Notice("这台电脑还有待处理的请求，请先完成电脑上的审批。");
                if(body.contains("连接码无效")||body.contains("连接码已过期"))throw new Notice("连接码无效或已过期，请使用电脑上新显示的连接码。");
                throw new Notice("电脑未能接受连接，请检查是否已开启共享并确认授权。");
            }
            String c=res.header("Set-Cookie","");
            c=c.split(";",2)[0];
            require(c.matches("lp"+address.split(":")[1]+"=[a-f0-9]{48}"),"电脑尚未共享文件夹，请在电脑上开启共享");
            JSONObject j=new JSONObject(body);
            require(j.optBoolean("ok"),"电脑未开启共享");
            synchronized(this){
                if(closed){logout(c);throw new Notice("连接已取消");}
                cookie=c;info=j;
            }
        }
    }
    interface Comparison {void show(String mark);}
    void joinNearby(Device target,String self,int port,String alias,String ticket,boolean confirming,Comparison show)throws Exception{
        require(nearbyName!=null&&!nearbyName.isEmpty()&&target.fp.equals(pin.match)&&NearbyWire.FP.matcher(self).matches(),"设备信息已变化，请刷新后重试");
        Request.Builder r=request(confirming?"/nearby-confirm":"/nearby-request").post(EMPTY)
            .header("X-Nearby-Host",target.fp).header("X-Nearby-Device","Android "+self)
            .header("X-Nearby-Alias",Uri.encode(alias));
        if(!ticket.isEmpty())r.header("X-Nearby-Return",ticket);
        if(!confirming&&target.phone())r.header("X-Nearby-Port",String.valueOf(port));
        OkHttpClient.Builder wait=client.newBuilder().readTimeout(confirming?12:105,TimeUnit.SECONDS)
            .callTimeout(confirming?18:115,TimeUnit.SECONDS).protocols(Collections.singletonList(Protocol.HTTP_1_1));
        if(!confirming)wait.addNetworkInterceptor(chain->{
            Connection conn=chain.connection();
            if(conn==null||!(conn.socket() instanceof SSLSocket))throw new Notice("无法核对本次连接，请重试");
            String mark=PhoneEndpoint.comparison((SSLSocket)conn.socket());
            if(closed)throw new Notice("已取消连接");
            show.show(mark);
            return chain.proceed(chain.request());
        });
        try(Response res=wait.build().newCall(r.build()).execute()){
            String body=small(res,1024*1024);
            if(!res.isSuccessful()){
                if(body.contains("也在连接"))throw new Notice("对方也在连接，请确认收到的申请");
                if(body.contains("过于频繁"))throw new Notice("申请较频繁，请等一分钟再试");
                if(body.contains("已连接")||body.contains("已经连接"))throw new Notice("这台设备已经连接");
                if(body.contains("拒绝或请求超时"))throw new Notice("对方拒绝了申请或未及时确认");
                if(body.contains("待处理请求"))throw new Notice("对方正在处理另一个申请，请稍后再试");
                throw new Notice("对方暂不能接收申请，请刷新附近设备后重试");
            }
            String c=res.header("Set-Cookie","").split(";",2)[0];
            require(c.matches("lp"+address.split(":")[1]+"=[a-f0-9]{48}"),"附近连接未完成，请重新申请");
            JSONObject j=new JSONObject(body);
            require(j.optBoolean("ok")&&!j.optBoolean("host")&&j.optBoolean("nearbyLink")&&j.optBoolean("phone")==target.phone()
                 &&j.optJSONArray("folders")!=null,"设备信息有变，请重新申请");
            if(target.phone()){
                require(!j.optBoolean("docs")&&!j.optBoolean("reverse")&&target.label().equals(j.optString("device"))&&j.getJSONArray("folders").length()==0,"设备名称或共享信息已变化，请刷新后重试");
            }
            synchronized(this){
                if(closed){logout(c);throw new Notice("已取消连接");}
                cookie=c;info=j;
            }
        }
    }
    static String small(Response r,int cap)throws Exception{
        if(r.body()==null)return "";
        require(r.body().contentLength()<=cap,"内容太大，请对方分开整理");
        InputStream in=r.body().byteStream(); ByteArrayOutputStream out=new ByteArrayOutputStream();
        byte[] buf=new byte[8192];int n;
        while((n=in.read(buf))!=-1){require(out.size()+n<=cap,"列表过大，请对方分开整理");out.write(buf,0,n);}
        return out.toString("UTF-8");
    }
    static void check(Response r)throws Exception{
        if(r.isSuccessful())return;
        if(r.code()==401||r.code()==423)throw new SessionEnded();
        if(r.code()==403)throw new Notice("没有此操作权限，请对方确认授权");
        if(r.code()==413)throw new Notice("文件超出电脑允许的大小");
        if(r.code()==412)throw new Notice("文件已变化，请重试");
        if(r.code()==400){
            String s=small(r,8192);
            try{Object v=new JSONTokener(s).nextValue();if(v instanceof String&&s.length()<170)throw new Notice((String)v);}catch(JSONException ignored){}
        }
        throw new Notice("对方未完成操作 ("+r.code()+")");
    }
    String call(String route,boolean post)throws Exception{
        Request.Builder b=request(route);if(post)b.post(EMPTY);
        try(Response r=newCall(b.build()).execute()){check(r);return small(r,8*1024*1024);}
    }
    JSONObject refresh()throws Exception{
        Call ping=newCall(request("/info").build());
        ping.timeout().timeout(12,TimeUnit.SECONDS);
        try(Response r=ping.execute()){
            check(r);
            JSONObject next=new JSONObject(small(r,1024*1024));
            if(remote&&!RemoteSession.matches(next,info))throw new SessionEnded();
            if(!next.optBoolean("ok")||next.optBoolean("host")||next.optBoolean("phone")!=phone())throw new SessionEnded();
            if(phone()){
                JSONArray folders=next.optJSONArray("folders");
                if(!next.optBoolean("nearbyLink")||next.optBoolean("reverse")||next.optBoolean("docs")||
                   folders==null||folders.length()>1||!device().equals(next.optString("device")))throw new SessionEnded();
                if(folders.length()==1){
                    JSONObject root=folders.optJSONObject(0);
                    if(root==null||root.optBoolean("write")||!root.optString("id").matches("[0-9a-f]{16}"))throw new SessionEnded();
                }
            }
            return next;
        }
    }
    static String path(String fid,String path){return "?fid="+Uri.encode(fid)+"&path="+Uri.encode(path);}
    static String join(String p,String name){return p.isEmpty()?name:p+"/"+name;}
    JSONArray list(String fid,String path)throws Exception{return new JSONArray(call("/list"+path(fid,path),false));}
    String device(){return info==null?"电脑":info.optString("device","电脑");}
    boolean writable(String fid){return permitted(fid,true);}
    boolean permitted(String fid,boolean writing){
        if(writing&&(phone()||remote))return false;
        JSONArray roots=info==null?null:info.optJSONArray("folders");
        if(roots!=null)for(int i=0;i<roots.length();i++){JSONObject f=roots.optJSONObject(i);if(f!=null&&f.optString("id").equals(fid))return !writing||f.optBoolean("write");}
        return false;
    }
    synchronized void acceptCookie(String value)throws Notice{
        // Approval may have succeeded just as the user dismissed the pending request.
        if(closed){logout(value);throw new Notice("已取消连接");}
        cookie=value;
    }
    synchronized void close(){
        if(closed)return;
        closed=true;
        Runnable released=onClose;onClose=null;
        if(released!=null)released.run();
        if(phoneShare!=null)phoneShare.close();
        WebSocket socket=sync;
        ReturnChannel back=reverse;
        if(socket!=null)socket.cancel();
        if(back!=null)back.stop();
        client.dispatcher().cancelAll();
        String c=cookie;cookie="";
        if(!c.isEmpty())logout(c);
        else client.connectionPool().evictAll();
    }
    private void logout(String c){
        new Thread(()->{
            try(Response ignored=client.newBuilder().callTimeout(4,TimeUnit.SECONDS).build().newCall(
                new Request.Builder().url(base+"/logout").header("Origin",base).header("X-LanPad","1").header("Cookie",c).post(EMPTY).build()).execute()){}
            catch(Exception ignored){}finally{client.connectionPool().evictAll();}
        },"LanPad logout").start();
    }
}
