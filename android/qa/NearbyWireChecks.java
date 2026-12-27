package cn.lanpad.mobile;

import java.io.*;
import java.net.InetAddress;
import java.util.Arrays;
import static java.nio.charset.StandardCharsets.US_ASCII;
import static java.nio.charset.StandardCharsets.UTF_8;

/** Wire compatibility, input bounds and consent budgets. No network IO. */
public final class NearbyWireChecks {
    static int count;
    static final String NONCE=repeat('a',32),FP=repeat('B',64),OTHER=repeat('D',64),IP="192.168.4.25",HOST=IP+":17652";
    static String repeat(char value,int length){
        char[] chars=new char[length];Arrays.fill(chars,value);return new String(chars);
    }
    static void check(boolean b){if(!b)throw new AssertionError("nearby "+(count+1));count++;}
    static NearbyWire.Peer parse(String platform,String version,String suffix){
        byte[] bytes=(version+"!|"+NONCE+"|"+FP+"|17652|"+platform+"|"+suffix).getBytes(UTF_8);
        return NearbyWire.reply(bytes,bytes.length,IP,NONCE,OTHER);
    }
    static void messages(){
        for(String s:new String[]{"","茶杯","A (2) - 平板","我的_手机","PC.1","备用机（2）"})check(NearbyWire.alias(s));
        for(String s:new String[]{null," x","x ","1|2","\\","...","ABC\n","👋","x\u202e123",repeat('a',17)})check(!NearbyWire.alias(s));
        byte[] q=("LPD4?"+NONCE).getBytes(US_ASCII);
        check(NONCE.equals(NearbyWire.query(q,q.length)));
        check(NearbyWire.query(q,q.length-1)==null);
        q[3]='3';check(NearbyWire.query(q,q.length)==null);
        byte[] bytes=NearbyWire.advertise(NONCE,FP,17652,"备用机");
        NearbyWire.Peer mobile=NearbyWire.reply(bytes,bytes.length,IP,NONCE,OTHER);
        check(mobile.nearby&&!mobile.ready&&mobile.name.equals("备用机")&&mobile.platform.equals("Android"));
        check(NearbyWire.reply(bytes,bytes.length,IP,NONCE,FP)==null);
        check(NearbyWire.reply(bytes,bytes.length,IP,repeat('b',32),OTHER)==null);
        check(NearbyWire.reply(bytes,bytes.length,"8.8.8.8",NONCE,OTHER)==null);
        check(NearbyWire.reply(new byte[193],193,IP,NONCE,OTHER)==null);
        check("Android 手机 · BBBB".equals(NearbyWire.label("Android",FP,"")));
        check("备用机 · BBBB".equals(NearbyWire.label("Android",FP,"备用机")));
        check(parse("Windows","LPD2","1").ready);
        check(!parse("Mac","LPD2","0").nearby);
        check(parse("Windows","LPD4","0|1").nearby);
        check(parse("Windows","LPD4","1|0").ready);
        check(parse("Mac","LPD4","0|1|name=电脑").name.equals("电脑"));
        check(parse("Android","LPD2","1")==null);
        check(parse("Android","LPD3","0|1")==null);
        for(String s:new String[]{"1|1","1|0","0|0","0|2","0|1|foo","0|1|name=../foo","0|1|name=abc|extra"})
            check(parse("Android","LPD4",s)==null);
    }
    static void network()throws Exception{
        for(String s:new String[]{"192.168.2.6","10.0.0.1","172.16.0.3","172.31.255.2"})check(NearbyWire.privateIp(s));
        for(String s:new String[]{null,"","127.0.0.1","172.15.0.1","172.32.2.1","10.0.2.256","10.0.1.02","example.com","10.1.2.3:17652","::1"})
            check(!NearbyWire.privateIp(s));
        NearbyWire.Subnet n=new NearbyWire.Subnet(InetAddress.getByName(IP),23);
        check(n.contains(InetAddress.getByName("192.168.5.254")));
        check(!n.contains(InetAddress.getByName("192.168.4.0")));
        check(!n.contains(n.broadcast));
        check(!n.contains(InetAddress.getByName("192.168.6.34")));
        check("192.168.5.255".equals(n.broadcast.getHostAddress()));
        check((NearbyWire.number(new byte[]{-1,-2,-3,-4})&0xffffffffL)==4294901244L);
    }
    static NearbyWire.Request request(String text)throws IOException{
        return new NearbyWire.Request(new ByteArrayInputStream(text.getBytes(US_ASCII)),HOST);
    }
    static void reject(String text)throws Exception{
        try{request(text);throw new AssertionError("unexpected request");}catch(IOException expected){count++;}
    }
    static void http()throws Exception{
        String line="GET /info HTTP/1.1\r\n";
        String headers="Host: "+HOST+"\r\nOrigin: https://"+HOST+"\r\nX-LanPad: 1\r\n";
        String packet=line+headers+"\r\n";
        check(request(packet).route.equals("/info"));
        check(request("POST /nearby-request HTTP/1.1\r\n"+headers+"Content-Length: 0\r\n\r\n").method.equals("POST"));
        check(request("HEAD /preview?fid=01&path=a%20b HTTP/1.1\r\n"+headers+"\r\n").route.endsWith("a%20b"));
        for(String bad:new String[]{"Host: "+HOST,"X-LanPad: 1"," Foo: 1","x: a\nb","Transfer-Encoding: chunked","Expect: 100-continue","Content-length: 1","x: "+repeat('x',16400)})
            reject(line+headers+bad+"\r\n\r\n");
        for(String bad:new String[]{"GET /upload","DELETE /list","GET /list#x","GET //info","GET /info?"+repeat('a',8192)})
            reject(bad+" HTTP/1.1\r\n"+headers+"\r\n");
        reject(packet.replace("Origin: https","Origin: http"));
        reject(packet.replace("Host: "+HOST,"Host: localhost"));
        reject(packet.replace("X-LanPad: 1\r\n",""));
        reject(packet.substring(0,packet.length()-1));
        reject(packet.replace("HTTP/1.1","HTTP/1.0"));
    }
    static void budgets(){
        NearbyWire.Budget b=new NearbyWire.Budget();
        for(int i=0;i<3;i++)check(b.allow(IP,10));
        check(!b.allow(IP,59999));
        for(int i=0;i<9;i++)check(b.allow("10.1.2."+i,80));
        check(!b.allow("10.1.1.8",200));
        check(b.allow(IP,60010));check(b.allow(IP,60010));check(b.allow(IP,60010));check(!b.allow(IP,60010));
    }
    public static void main(String[] args)throws Exception{
        messages();network();http();budgets();
        System.out.println("PASS "+count+" nearby protocol checks");
    }
}
