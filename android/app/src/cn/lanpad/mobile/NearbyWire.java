package cn.lanpad.mobile;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.*;
import java.util.regex.Pattern;

/** The v4 desktop/phone discovery format. A reply is a hint, never a grant. */
final class NearbyWire {
    static final int DISCOVERY_PORT=17651;
    static final String GROUP="239.255.176.51";
    static final Pattern FP=Pattern.compile("[0-9A-F]{64}"), PORT=Pattern.compile("176(5[2-9]|[6-9][0-9])");
    static final Pattern NONCE=Pattern.compile("[0-9a-f]{32}"), TOKEN=Pattern.compile("[0-9a-f]{48}");
    static final Pattern NAME=Pattern.compile("[\\p{L}\\p{N} _().（）-]{1,16}");
    static final Pattern HAS_WORD=Pattern.compile("[\\p{L}\\p{N}]");

    static boolean alias(String name){
        return name!=null&&(name.isEmpty()||(name.length()<=16&&name.equals(name.trim())&&NAME.matcher(name).matches()
            &&HAS_WORD.matcher(name).find()&&Normalizer.isNormalized(name,Normalizer.Form.NFC)));
    }
    static String label(String platform,String fp,String name){
        String value=!name.isEmpty()?name:"Android".equals(platform)?"Android 手机":platform+" 电脑";
        return value+" · "+fp.substring(0,4);
    }
    static boolean privateIp(String value){
        if(value==null)return false;
        String[] v=value.split("\\.",-1);
        if(v.length!=4)return false;
        for(String s:v)if(!s.matches("0|[1-9][0-9]{0,2}")||Integer.parseInt(s)>255)return false;
        int second=Integer.parseInt(v[1]);
        return v[0].equals("10")||(v[0].equals("192")&&second==168)||(v[0].equals("172")&&second>=16&&second<=31);
    }
    static int number(byte[] b){return (b[0]&255)<<24|(b[1]&255)<<16|(b[2]&255)<<8|(b[3]&255);}
    static final class Subnet {
        final InetAddress address,broadcast;
        final int mask,network;
        Subnet(InetAddress ip,int prefix)throws UnknownHostException{
            if(!(ip instanceof Inet4Address)||!privateIp(ip.getHostAddress())||prefix<8||prefix>30)throw new IllegalArgumentException();
            address=ip;mask=-1<<(32-prefix);network=number(ip.getAddress())&mask;
            int n=network|~mask;
            broadcast=InetAddress.getByAddress(new byte[]{(byte)(n>>>24),(byte)(n>>>16),(byte)(n>>>8),(byte)n});
        }
        boolean contains(InetAddress peer){
            if(!(peer instanceof Inet4Address)||!privateIp(peer.getHostAddress()))return false;
            int n=number(peer.getAddress());
            return (n&mask)==network&&n!=network&&n!=(network|~mask);
        }
        String key(){return address.getHostAddress()+"/"+Integer.bitCount(mask);}
    }
    static String query(byte[] data,int size){
        if(size!=37||size>data.length)return null;
        String q=new String(data,0,size,StandardCharsets.US_ASCII);
        return q.startsWith("LPD4?")&&NONCE.matcher(q.substring(5)).matches()?q.substring(5):null;
    }
    static byte[] advertise(String nonce,String fp,int port,String name){
        if(!NONCE.matcher(nonce).matches()||!FP.matcher(fp).matches()||!PORT.matcher(""+port).matches()||!alias(name))throw new IllegalArgumentException();
        return ("LPD4!|"+nonce+"|"+fp+"|"+port+"|Android|0|1"+(name.isEmpty()?"":"|name="+name)).getBytes(StandardCharsets.UTF_8);
    }
    static final class Peer {
        final String address,fp,platform,name;
        final boolean ready,nearby;
        Peer(String address,String fp,String platform,String name,boolean ready,boolean nearby){
            this.address=address;this.fp=fp;this.platform=platform;this.name=name;this.ready=ready;this.nearby=nearby;
        }
    }
    static Peer reply(byte[] data,int size,String ip,String nonce,String me){
        if(size<1||size>192||size>data.length||!privateIp(ip))return null;
        String[] p=new String(data,0,size,StandardCharsets.UTF_8).split("\\|",-1);
        boolean modern=p[0].equals("LPD4!");
        if(modern?(p.length!=7&&p.length!=8):(!p[0].equals("LPD2!")||p.length!=6))return null;
        if(!p[1].equals(nonce)||!NONCE.matcher(nonce).matches()||p[2].equals(me)||!FP.matcher(p[2]).matches()||
           !PORT.matcher(p[3]).matches()||!p[4].matches("Windows|Mac|Android")||!p[5].matches("[01]"))return null;
        if(modern&&!p[6].matches("[01]"))return null;
        String name="";
        if(p.length==8){
            if(!p[7].startsWith("name=")||!alias(name=p[7].substring(5)))return null;
        }
        boolean direct=modern&&p[6].equals("1");
        if(p[4].equals("Android")&&(!direct||!p[5].equals("0")))return null;
        return new Peer(ip+":"+p[3],p[2],p[4],name,p[5].equals("1"),direct);
    }
    // All requests use a single bounded HTTP/1.1 exchange per TLS socket.
    // Only the specific LanPad file APIs are dispatched by PhoneEndpoint.
    static final class Request {
        final String method,route;
        final Map<String,String> headers=new HashMap<>();
        String value(String k){String v=headers.get(k);return v==null?"":v;}
        Request(InputStream input,String local)throws IOException{
            ByteArrayOutputStream bytes=new ByteArrayOutputStream(512);
            int last=0;
            do{
                int c=input.read();
                if(c<0||bytes.size()>=16384||c>126||c<32&&c!=10&&c!=13)throw new IOException();
                last=(last<<8)|c;
                bytes.write(c);
            }while(last!=0x0d0a0d0a);
            String[] lines=bytes.toString("US-ASCII").split("\r\n");
            if(lines.length==0||lines.length>65)throw new IOException();
            String[] top=lines[0].split(" ",-1);
            if(top.length!=3||!top[0].matches("POST|GET|HEAD")||!top[2].equals("HTTP/1.1")||
                !top[1].matches("/(nearby-request|nearby-confirm|info|list|download|preview|logout)(\\?[^#\\s]*)?")||top[1].length()>8192)throw new IOException();
            method=top[0];route=top[1];
            for(int i=1;i<lines.length;i++){
                int pos=lines[i].indexOf(':');
                if(pos<1||pos>64)throw new IOException();
                String key=lines[i].substring(0,pos).toLowerCase(Locale.ROOT);
                String value=lines[i].substring(pos+1).trim();
                if(!key.matches("[a-z0-9-]+")||value.indexOf('\n')!=-1||value.indexOf('\r')!=-1||headers.put(key,value)!=null)throw new IOException();
            }
            if(!local.equals(value("host"))||!value("origin").equals("https://"+local)||!"1".equals(value("x-lanpad"))||
                headers.containsKey("transfer-encoding")||headers.containsKey("expect")||
                headers.containsKey("content-length")&&!"0".equals(value("content-length")))throw new IOException();
        }
    }
    /** Rate-limit prompts rather than normal data requests. No persisted IP list. */
    static final class Budget {
        final ArrayDeque<String> ips=new ArrayDeque<>();
        final ArrayDeque<Long> times=new ArrayDeque<>();
        synchronized boolean allow(String ip,long now){
            while(!times.isEmpty()&&times.peek()<=now-60000){times.remove();ips.remove();}
            if(times.size()>=12||Collections.frequency(ips,ip)>=3)return false;
            ips.add(ip);times.add(now);return true;
        }
    }
}
