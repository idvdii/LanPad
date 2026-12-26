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
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.*;
import okhttp3.*;
import okio.ByteString;
import static java.nio.charset.StandardCharsets.UTF_8;

/** Direct connection to the user's actual LanPad service. Credentials stay in memory. */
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
    static boolean local(String ip){
        String[] p=ip.split("\\.",-1);
        if(p.length!=4)return false;
        for(String n:p)if(!n.matches("0|[1-9][0-9]{0,2}")||Integer.parseInt(n)>255)return false;
        int second=Integer.parseInt(p[1]);
        return p[0].equals("10")||(p[0].equals("192")&&second==168)||(p[0].equals("172")&&second>=16&&second<=31);
    }
    static final class Notice extends IOException {Notice(String s){super(s);}}
    static void require(boolean test,String message) throws Notice{if(!test)throw new Notice(message);}
    static String describe(Throwable e){
        for(Throwable x=e;x!=null;x=x.getCause())if(x instanceof Notice)return x.getMessage();
        if(e instanceof SocketTimeoutException)return "连接超时，请确认电脑仍在线，或检查审批是否已过期";
        if(e instanceof SSLException||e instanceof CertificateException)return "电脑证书与连接信息不符或已过期，请重新扫码";
        if(e instanceof SecurityException)return "访问权限不足，请检查局域网权限或重新选择文件";
        if(e instanceof ConnectException||e instanceof NoRouteToHostException||e instanceof UnknownHostException)return "无法访问电脑，请确认 Wi-Fi、地址和防火墙放行。跨网段时，请从手机扫码连接可访问的电脑。";
        if(e instanceof FileNotFoundException)return "找不到文件，请刷新列表或重新选择";
        for(Throwable x=e;x!=null;x=x.getCause())
            if(x instanceof EOFException||x instanceof SocketException)return "与电脑的连接已中断，请检查网络后重试";
        if(e instanceof JSONException)return "未收到有效的同桌数据，请检查电脑版本";
        if(e instanceof InterruptedIOException)return "操作已中断，请重试";
        if(e instanceof IOException&&e.getMessage()!=null&&e.getMessage().contains("ENOSPC"))return "手机空间不足";
        return "操作未完成，请确认电脑在线、权限有效后重试";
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
        String address,fp,platform; boolean ready;
        Device(String a,String f,String p,boolean r){address=a;fp=f;platform=p;ready=r;}
    }
    static List<Device> discover() throws Exception{
        String nonce=random(16);
        byte[] q=("LPD2?"+nonce).getBytes(UTF_8);
        Map<String,Device> found=new LinkedHashMap<>();
        LinkedHashSet<String> targets=new LinkedHashSet<>();
        targets.add("255.255.255.255"); targets.add("239.255.176.51");
        Enumeration<NetworkInterface> all=NetworkInterface.getNetworkInterfaces();
        while(all!=null&&all.hasMoreElements()){
            NetworkInterface i=all.nextElement();
            if(!i.isUp()||i.isLoopback()||i.isVirtual()||i.isPointToPoint())continue;
            for(InterfaceAddress a:i.getInterfaceAddresses())
                if(a.getBroadcast()!=null&&local(a.getAddress().getHostAddress()))targets.add(a.getBroadcast().getHostAddress());
        }
        try(MulticastSocket s=new MulticastSocket(0)){
            s.setBroadcast(true);s.setTimeToLive(1);s.setSoTimeout(220);
            long start=android.os.SystemClock.elapsedRealtime();int sends=0;
            while(android.os.SystemClock.elapsedRealtime()-start<2100&&!Thread.currentThread().isInterrupted()&&found.size()<40){
                if(sends<2&&android.os.SystemClock.elapsedRealtime()-start>=sends*720){
                    for(String host:targets)try{s.send(new DatagramPacket(q,q.length,InetAddress.getByName(host),17651));}catch(IOException ignored){}
                    sends++;
                }
                DatagramPacket reply=new DatagramPacket(new byte[164],164);
                try{s.receive(reply);}catch(SocketTimeoutException e){continue;}
                String ip=reply.getAddress().getHostAddress();
                if(!local(ip)||reply.getPort()!=17651||reply.getLength()>160)continue;
                String[] p=new String(reply.getData(),0,reply.getLength(),UTF_8).split("\\|",-1);
                if(p.length==6&&p[0].equals("LPD2!")&&p[1].equals(nonce)&&p[2].matches(FP)&&p[3].matches("176(5[2-9]|[6-9][0-9])")&&p[4].matches("Windows|Mac")&&p[5].matches("[01]"))
                    found.put(p[2],new Device(ip+":"+p[3],p[2],p[4],p[5].equals("1")));
            }
        }
        return new ArrayList<>(found.values());
    }

    /** Trust only the QR/code pin and the selected IP, including all later requests. */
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
    final String address,base;
    final OkHttpClient client;
    private final OkHttpClient reader;
    final Pin pin;
    volatile String cookie="";
    volatile JSONObject info;
    volatile boolean closed;
    volatile WebSocket sync;
    volatile ReturnChannel reverse;
    Lan(Target t)throws Exception{
        address=t.address; base="https://"+address;pin=new Pin(t);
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
        Request.Builder r=new Request.Builder().url(base+route).header("Origin",base).header("X-LanPad","1").header("Accept-Encoding","identity").header("User-Agent","LanPad-Android/5.5.0");
        if(!cookie.isEmpty())r.header("Cookie",cookie);
        return r;
    }
    void login(Target t)throws Exception{
        Request.Builder r=request("/login").post(EMPTY).header("X-Device",Uri.encode("Android · "+Build.MODEL));
        if(t.auto)r.header("X-Pin",t.pass);else r.header("X-Secret",Uri.encode(java.text.Normalizer.normalize(t.pass,java.text.Normalizer.Form.NFC)));
        try(Response res=client.newBuilder().readTimeout(100,TimeUnit.SECONDS).build().newCall(r.build()).execute()){
            String body=small(res,1024*1024);
            if(!res.isSuccessful()){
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
            cookie=c;info=j;
        }
    }
    static String small(Response r,int cap)throws Exception{
        if(r.body()==null)return "";
        require(r.body().contentLength()<=cap,"内容太大，请在电脑端分开整理");
        InputStream in=r.body().byteStream(); ByteArrayOutputStream out=new ByteArrayOutputStream();
        byte[] buf=new byte[8192];int n;
        while((n=in.read(buf))!=-1){require(out.size()+n<=cap,"列表过大，请在电脑端分开整理");out.write(buf,0,n);}
        return out.toString("UTF-8");
    }
    static void check(Response r)throws Exception{
        if(r.isSuccessful())return;
        if(r.code()==401||r.code()==423)throw new Notice("会话结束，请重新连接");
        if(r.code()==403)throw new Notice("没有此操作权限，请在电脑上确认授权");
        if(r.code()==413)throw new Notice("文件超出电脑允许的大小");
        if(r.code()==412)throw new Notice("文件已变化，请重试");
        if(r.code()==400){
            String s=small(r,8192);
            try{Object v=new JSONTokener(s).nextValue();if(v instanceof String&&s.length()<170)throw new Notice((String)v);}catch(JSONException ignored){}
        }
        throw new Notice("电脑未完成操作 ("+r.code()+")");
    }
    String call(String route,boolean post)throws Exception{
        Request.Builder b=request(route);if(post)b.post(EMPTY);
        try(Response r=newCall(b.build()).execute()){check(r);return small(r,8*1024*1024);}
    }
    JSONObject refresh()throws Exception{
        JSONObject next=new JSONObject(call("/info",false));
        require(next.optBoolean("ok"),"会话结束，请重新连接");info=next;return next;
    }
    static String path(String fid,String path){return "?fid="+Uri.encode(fid)+"&path="+Uri.encode(path);}
    static String join(String p,String name){return p.isEmpty()?name:p+"/"+name;}
    JSONArray list(String fid,String path)throws Exception{return new JSONArray(call("/list"+path(fid,path),false));}
    String device(){return info==null?"电脑":info.optString("device","电脑");}
    boolean writable(String fid){
        JSONArray roots=info==null?null:info.optJSONArray("folders");
        if(roots!=null)for(int i=0;i<roots.length();i++){JSONObject f=roots.optJSONObject(i);if(f!=null&&f.optString("id").equals(fid))return f.optBoolean("write");}
        return false;
    }
    void close(){
        if(closed)return;
        closed=true;
        if(sync!=null)sync.cancel();
        if(reverse!=null)reverse.stop();
        client.dispatcher().cancelAll();
        if(!cookie.isEmpty()){
            final String c=cookie;cookie="";
            new Thread(()->{
                try(Response ignored=client.newBuilder().callTimeout(4,TimeUnit.SECONDS).build().newCall(
                    new Request.Builder().url(base+"/logout").header("Origin",base).header("X-LanPad","1").header("Cookie",c).post(EMPTY).build()).execute()){}
                catch(Exception ignored){}finally{client.connectionPool().evictAll();}
            },"LanPad logout").start();
        }else client.connectionPool().evictAll();
    }
}
