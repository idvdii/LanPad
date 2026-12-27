package cn.lanpad.mobile;

import android.content.ContentResolver;
import android.net.ssl.SSLSockets;
import android.os.Build;
import android.os.SystemClock;
import java.io.*;
import java.net.*;
import java.util.*;
import java.util.concurrent.*;
import javax.net.ssl.*;
import okhttp3.tls.HandshakeCertificates;
import okhttp3.tls.HeldCertificate;
import org.json.JSONObject;
import static java.nio.charset.StandardCharsets.US_ASCII;
import static java.nio.charset.StandardCharsets.UTF_8;

/**
 * One nearby pairing at a time. Invitations never include a folder grant.
 * A desktop remains the workspace host whichever side clicked first.
 * Two phones use independent, pinned read-only HTTPS sessions.
 */
final class PhoneEndpoint implements NearbyNetwork.Status {
    interface Events {
        void review(Attempt request);
        void result(Attempt attempt,Lan link,String error);
        void ended(Lan link);
    }
    static final class Attempt {
        final Lan.Device device;
        final String ticket,mark,alias;
        final long deadline=now()+90000;
        final boolean incoming;
        volatile int decision;
        volatile Lan connection;
        Attempt(Lan.Device d,String alias,String ticket,String mark){
            device=d;this.ticket=ticket;this.mark=mark;this.alias=alias;incoming=mark!=null;
        }
        long left(){return deadline-now();}
    }
    private static final class Grant {
        final Lan link;
        final String token=Lan.random(24),ip;
        final long expires=now()+120*60*1000L;
        final PhoneShare share;
        Grant(Lan link,String ip,ContentResolver files){
            this.link=link;this.ip=ip;
            this.share=link.phoneShare=new PhoneShare(files,link.nearbyName);
        }
    }
    final NearbyNetwork network;
    final String fp,version;
    final int port;
    private final long created=now();
    private final Events events;
    private final ContentResolver files;
    private final SSLServerSocket server;
    private final ThreadPoolExecutor workers=new ThreadPoolExecutor(0,10,15,TimeUnit.SECONDS,
        new SynchronousQueue<>(),task->new Thread(task,"LanPad phone exchange"));
    private final Set<SSLSocket> sockets=ConcurrentHashMap.newKeySet();
    private final NearbyWire.Budget budget;
    private volatile Attempt pending;
    private volatile Grant grant;
    private volatile Lan active;
    private volatile boolean closed,visible;
    volatile String alias="";

    static long now(){return SystemClock.elapsedRealtime();}
    static boolean supported(){return Build.VERSION.SDK_INT>=31;}
    static String comparison(SSLSocket socket)throws IOException{
        if(!supported()||!SSLSockets.isSupportedSocket(socket))throw new Lan.Notice("此设备无法核对本次连接，请改用扫码连接电脑");
        try{
            byte[] bytes=SSLSockets.exportKeyingMaterial(socket,"EXPORTER-LanPad-Nearby-Comparison-v1",new byte[0],4);
            if(bytes==null||bytes.length!=4)throw new IOException();
            long value=NearbyWire.number(bytes)&0xffffffffL;
            return String.format(Locale.ROOT,"%06d",value%1000000);
        }catch(RuntimeException|IOException e){throw new Lan.Notice("无法核对本次连接，请重试");}
    }
    PhoneEndpoint(NearbyNetwork network,ContentResolver files,String version,NearbyWire.Budget budget,Events events)throws Exception{
        this.network=network;this.files=files;this.version=version;this.budget=budget;this.events=events;
        long time=System.currentTimeMillis();
        HeldCertificate cert=new HeldCertificate.Builder().ecdsa256().commonName("LanPad")
            .addSubjectAlternativeName(network.ip).addSubjectAlternativeName("127.0.0.1")
            .validityInterval(time-TimeUnit.HOURS.toMillis(1),time+TimeUnit.HOURS.toMillis(24)).build();
        fp=Lan.hash(cert.certificate().getEncoded()).toUpperCase(Locale.ROOT);
        SSLContext context=new HandshakeCertificates.Builder().heldCertificate(cert).build().sslContext();
        server=(SSLServerSocket)context.getServerSocketFactory().createServerSocket();
        try{
            List<String> supported=Arrays.asList(server.getSupportedProtocols());
            server.setEnabledProtocols(supported.contains("TLSv1.3")?new String[]{"TLSv1.3","TLSv1.2"}:new String[]{"TLSv1.2"});
            server.setReuseAddress(true);
            for(int p=17652;p<=17699;p++){
                try{server.bind(new InetSocketAddress(network.subnet.address,p),12);break;}
                catch(BindException occupied){if(p==17699)throw occupied;}
            }
            port=server.getLocalPort();
            server.setSoTimeout(2000);
        }catch(Exception e){try{server.close();}catch(IOException ignored){}throw e;}
        new Thread(this::accept,"LanPad phone listener").start();
    }
    boolean stale(){return server.isClosed()||closed||now()-created>TimeUnit.HOURS.toMillis(12);}
    String label(){return NearbyWire.label("Android",fp,alias);}
    public boolean visible(){return visible&&!closed&&active==null&&pending==null;}
    public byte[] answer(String nonce){return visible()?NearbyWire.advertise(nonce,fp,port,alias):null;}
    private long visibilityGeneration;
    synchronized long generation(){return visibilityGeneration;}
    void expose(boolean enable,String label,long generation)throws IOException{
        synchronized(this){
            if(generation!=visibilityGeneration||closed)return;
            alias=NearbyWire.alias(label)?label:"";
            visible=enable;
        }
        if(!enable){network.stop();rejectUnattended();}
        else if(active==null)network.listen(this);
    }
    void hide(){
        synchronized(this){visibilityGeneration++;visible=false;}
        network.stop();rejectUnattended();
    }
    private void rejectUnattended(){
        Attempt q=pending;
        if(q!=null&&q.incoming&&q.decision==0)decide(q,false);
    }
    boolean busy(){return pending!=null||active!=null;}
    boolean current(Attempt q){return q!=null&&!closed&&pending==q;}
    synchronized Attempt begin(Lan.Device device)throws IOException{
        Lan.require(!closed&&!busy(),"请先完成当前连接");
        Lan.require(device.nearby&&!device.fp.equals(fp)&&network.recent(device),"设备列表已变化，请刷新后重新连接");
        return pending=new Attempt(device,alias,device.phone()?Lan.random(24):"",null);
    }
    private Lan prepare(Attempt q)throws Exception{
        Lan link=new Lan(q.device.localTarget(),version);
        link.nearbyName=NearbyWire.label("Android",fp,q.alias);
        synchronized(this){
            if(current(q)){q.connection=link;return link;}
        }
        link.close();throw new Lan.Notice("已取消连接");
    }
    void dial(Attempt q,Lan.Comparison show){
        try{
            Lan link=prepare(q);
            link.joinNearby(q.device,fp,port,q.alias,q.ticket,false,show);
            synchronized(this){
                Lan.require(!q.device.phone()||grant!=null&&grant.link==link,"未能建立双向共享，请重试");
            }
            finish(q,link,"");
        }catch(Exception e){finish(q,null,Lan.describe(e));}
    }
    synchronized void decide(Attempt q,boolean accept){
        if(current(q)&&q.incoming&&q.decision==0)q.decision=accept&&q.left()>0&&visible?1:-1;
    }
    void cancel(Attempt q){
        Lan link;
        synchronized(this){
            if(!current(q))return;
            pending=null;q.decision=-1;link=q.connection;
            if(grant!=null&&grant.link==link)grant=null;
        }
        if(link!=null)link.close();
    }
    private void finish(Attempt q,Lan link,String error){
        Lan discard=null;
        synchronized(this){
            if(!current(q)){if(link!=null)link.close();return;}
            pending=null;
            if(link==null||link.closed){
                discard=q.connection;
                if(grant!=null&&grant.link==discard)grant=null;
                link=null;
            }else{
                active=link;Lan owner=link;
                owner.onClose=()->released(owner);
            }
        }
        if(discard!=null)discard.close();
        if(link!=null)network.clear();
        events.result(q,link,error);
    }
    private synchronized void released(Lan link){
        if(active==link)active=null;
        if(grant!=null&&grant.link==link)grant=null;
    }
    private void disconnected(Grant g){
        synchronized(this){
            if(g==null||g!=grant)return;
            grant=null;
            if(active==g.link)active=null;
        }
        g.link.close();
        events.ended(g.link);
    }
    void close(){
        Attempt request;Lan link;
        synchronized(this){
            if(closed)return;
            closed=true;visible=false;request=pending;pending=null;link=active;active=null;grant=null;
            if(request!=null)request.decision=-1;
        }
        network.clear();
        try{server.close();}catch(IOException ignored){}
        workers.shutdownNow();
        if(request!=null&&request.connection!=null)request.connection.close();
        if(link!=null)link.close();
        for(SSLSocket socket:sockets)drop(socket);
    }
    private static void drop(Socket s){try{s.close();}catch(IOException ignored){}}
    private void accept(){
        while(!closed){
            Grant g=grant;
            if(g!=null&&now()>=g.expires)disconnected(g);
            try{
                SSLSocket socket=(SSLSocket)server.accept();
                if(closed||!network.accepts(socket.getInetAddress())||(!visible&&grant==null&&pending==null)){drop(socket);continue;}
                sockets.add(socket);
                try{workers.execute(()->{
                    try{serve(socket);}catch(Exception ignored){}
                    finally{sockets.remove(socket);drop(socket);}
                });}catch(RejectedExecutionException full){sockets.remove(socket);drop(socket);}
            }catch(SocketTimeoutException ignored){}
            catch(IOException dead){break;}
        }
    }

    private static final class Writer implements PhoneShare.Response {
        final SSLSocket socket;
        boolean started;
        Writer(SSLSocket socket){this.socket=socket;}
        @Override public OutputStream begin(int code,String type,long length,Map<String,String> headers)throws IOException{
            if(started)throw new IOException();
            started=true;
            StringBuilder b=new StringBuilder("HTTP/1.1 ").append(code).append(code<400?" OK\r\n":" Error\r\n")
                .append("Connection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n")
                .append("Content-Type: ").append(type).append("\r\nContent-Length: ").append(length).append("\r\n");
            for(Map.Entry<String,String> e:headers.entrySet()){
                if(!e.getKey().matches("[A-Za-z0-9-]+")||!e.getValue().matches("[ -~]*"))throw new IOException();
                b.append(e.getKey()).append(": ").append(e.getValue()).append("\r\n");
            }
            OutputStream out=socket.getOutputStream();
            out.write(b.append("\r\n").toString().getBytes(US_ASCII));
            return out;
        }
        @Override public void cancel(){drop(socket);}
        void json(int code,String body,String cookie)throws IOException{
            byte[] bytes=body.getBytes(UTF_8);
            Map<String,String> h=cookie==null?Collections.emptyMap():Collections.singletonMap("Set-Cookie",cookie+"; Path=/; Secure; HttpOnly; SameSite=Strict");
            OutputStream out=begin(code,"application/json; charset=utf-8",bytes.length,h);
            out.write(bytes);out.flush();
        }
        void error(String reason)throws IOException{json(400,JSONObject.quote(reason),null);}
    }
    private String cookie(Grant g){return "lp"+port+"="+g.token;}
    private void sendGrant(Writer w,Grant g)throws Exception{
        JSONObject info=new JSONObject().put("host",false).put("ok",true).put("phone",true).put("nearbyLink",true)
            .put("reverse",false).put("room","").put("docs",false).put("device",g.link.nearbyName).put("folders",new org.json.JSONArray());
        w.json(200,info.toString(),cookie(g));
    }
    private void serve(SSLSocket socket)throws Exception{
        socket.setSoTimeout(8000);
        socket.startHandshake();
        String ip=socket.getInetAddress().getHostAddress();
        BufferedInputStream in=new BufferedInputStream(socket.getInputStream());
        NearbyWire.Request r=new NearbyWire.Request(in,network.ip+":"+port);
        Writer w=new Writer(socket);
        boolean post="POST".equals(r.method);
        if(post&&r.route.equals("/nearby-request")){invite(ip,r,w,in);return;}
        if(post&&r.route.equals("/nearby-confirm")){confirm(ip,r,w);return;}
        Grant g=grant;
        if(g==null||g.link.closed||!ip.equals(g.ip)||now()>=g.expires||!cookie(g).equals(r.value("cookie"))){
            w.json(401,"false",null);return;
        }
        if(post&&r.route.equals("/logout")){
            try{w.json(200,"true",null);}finally{disconnected(g);}
            return;
        }
        if(post){w.json(403,"false",null);return;}
        socket.setSoTimeout(40000);
        g.share.serve(r.method,r.route,r.headers.get("range"),r.headers.get("if-match"),w);
    }
    // This endpoint belongs only to the already open, user-initiated
    // invitation. It cannot create a second session after a cancellation.
    private void confirm(String ip,NearbyWire.Request r,Writer w)throws Exception{
        Grant g=null;
        synchronized(this){
            Attempt q=pending;
            if(current(q)&&!q.incoming&&q.device.phone()&&q.connection!=null&&!q.connection.closed&&q.left()>0&&
                grant==null&&ip.equals(q.device.ip())&&fp.equals(r.value("x-nearby-host"))&&
                ("Android "+q.device.fp).equals(r.value("x-nearby-device"))&&q.ticket.equals(r.value("x-nearby-return"))){
                g=grant=new Grant(q.connection,ip,files);
            }
        }
        if(g==null){w.error("附近连接不可用");return;}
        try{sendGrant(w,g);}catch(Exception e){disconnected(g);throw e;}
    }

    private void invite(String ip,NearbyWire.Request r,Writer w,BufferedInputStream in)throws Exception{
        String[] identity=r.value("x-nearby-device").split(" ",-1);
        String caller=r.value("x-nearby-port"),ticket=r.value("x-nearby-return");
        String nickname=android.net.Uri.decode(r.value("x-nearby-alias"));
        if(!visible||closed||active!=null||!network.observed(ip)||!fp.equals(r.value("x-nearby-host"))||
           identity.length!=2||!identity[0].matches("Android|Windows|Mac")||!NearbyWire.FP.matcher(identity[1]).matches()||
           fp.equals(identity[1])||!NearbyWire.PORT.matcher(caller).matches()||!NearbyWire.TOKEN.matcher(ticket).matches()||
           !NearbyWire.alias(nickname)||r.headers.containsKey("x-pin")||r.headers.containsKey("x-secret")){
            w.error("附近连接不可用");return;
        }
        Lan.Device remote=new Lan.Device(new NearbyWire.Peer(ip+":"+caller,identity[1],identity[0],nickname,false,true));
        String digits=comparison(w.socket);
        Attempt q=new Attempt(remote,alias,ticket,digits),loser=null;
        String failure=null;
        synchronized(this){
            if(closed||!visible||active!=null||grant!=null)failure="附近连接不可用";
            else if(pending!=null&&(pending.incoming||!pending.device.fp.equals(remote.fp)))failure="已有待处理请求或设备数量已满";
            else if(pending!=null&&fp.compareTo(remote.fp)<0)failure="对方也在连接";
            else if(!budget.allow(ip,now()))failure="附近请求过于频繁";
            else{loser=pending;pending=q;}
        }
        if(failure!=null){w.error(failure);return;}
        if(loser!=null&&loser.connection!=null)loser.connection.close();
        String reason="";
        try{
            events.review(q);
            w.socket.setSoTimeout(300);
            while(current(q)&&q.decision==0&&q.left()>0){
                try{in.read();return;}catch(SocketTimeoutException waiting){}
            }
            if(!current(q)||q.decision!=1||q.left()<=0){
                w.error("主机拒绝或请求超时");
                if(q.left()<=0)reason="申请已过期";
                return;
            }
            Lan link=prepare(q);
            try{
                link.joinNearby(remote,fp,port,q.alias,ticket,true,null);
                Grant approved=null;
                synchronized(this){
                    Lan.require(current(q)&&q.left()>0,"本次申请已过期");
                    if(remote.phone())approved=grant=new Grant(link,ip,files);
                }
                if(approved!=null)sendGrant(w,approved);
                else w.json(200,"{\"ok\":true}",null);
                finish(q,link,"");
            }catch(Exception e){
                reason=Lan.describe(e);
                if(!w.started)w.error("附近连接不可用");
            }
        }finally{if(current(q))finish(q,null,reason);}
    }
}
