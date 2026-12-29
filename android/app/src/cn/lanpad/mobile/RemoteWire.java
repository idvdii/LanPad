package cn.lanpad.mobile;

import java.io.*;
import java.util.*;
import java.util.regex.Pattern;

/** A home invitation names one IP and pins the entire certificate. It is never a LAN code. */
final class RemoteWire {
    static final String PREFIX="LPH1|";
    static final int LIMIT=8;
    private static final Pattern ID=Pattern.compile("[0-9a-f]{16}");
    private static final Pattern KEY=Pattern.compile("[0-9a-f]{64}");
    private static final Pattern ROOM=Pattern.compile("[0-9a-f]{64}\\.yjs");
    private static final long MAX_VALIDITY=30L*24*60*60*1000+300000; // as on desktop, tolerate five minutes of clock skew
    private RemoteWire(){}

    static boolean address(String address){
        if(address==null||address.length()>21||!address.endsWith(":17752"))return false;
        String ip=address.substring(0,address.length()-6);
        String[] octets=ip.split("\\.",-1);
        if(octets.length!=4)return false;
        for(String part:octets)if(!part.matches("0|[1-9][0-9]{0,2}")||Integer.parseInt(part)>255)return false;
        int second=Integer.parseInt(octets[1]);
        if(octets[0].equals("100"))return second>=64&&second<=127&&!ip.equals("100.100.100.100")
            &&!ip.equals("100.64.0.0")&&!ip.equals("100.127.255.255");
        return NearbyWire.privateIp(ip)&&!ip.equals("10.0.0.0")&&!ip.equals("10.255.255.255")
            &&!ip.equals("172.16.0.0")&&!ip.equals("172.31.255.255")
            &&!ip.equals("192.168.0.0")&&!ip.equals("192.168.255.255");
    }
    /** Only credentials can be exchanged before login. Later reads stay in the granted room and folder. */
    static boolean route(String value,String room,String fid){
        if(value==null)return false;
        if(room==null&&fid==null)return value.equals("/home-login")||value.equals("/home-forget");
        if(room==null||fid==null||!ROOM.matcher(room).matches()||!ID.matcher(fid).matches())return false;
        if(value.equals("/info")||value.equals("/sync/"+room+"?files=1"))return true;
        int query=value.indexOf('?');
        if(query<=0)return false;
        String api=value.substring(0,query);
        if(!api.equals("/list")&&!api.equals("/download")&&!api.equals("/preview"))return false;
        String prefix="?fid="+fid+"&path=";
        return value.startsWith(prefix,query)&&(api.equals("/list")||value.length()>query+prefix.length())
            &&value.indexOf('&',query+prefix.length())<0&&value.indexOf('#',query)<0;
    }
    static boolean label(String value){
        if(value==null||value.length()>255||value.trim().isEmpty())return false;
        for(int i=0;i<value.length();i++){
            char c=value.charAt(i);
            if(Character.isISOControl(c)||c>=0x2028&&c<=0x202e||c>=0x2066&&c<=0x2069)return false;
        }
        return true;
    }
    static boolean scope(String device,String room,String folder,String fid,Object write,boolean hasPath){
        return !hasPath&&Boolean.FALSE.equals(write)&&label(device)&&room!=null&&ROOM.matcher(room).matches()
            &&label(folder)&&fid!=null&&ID.matcher(fid).matches();
    }
    private static void require(boolean ok)throws IOException{
        if(!ok)throw new IOException("Invalid home access data");
    }
    static abstract class Endpoint {
        final String address,fp;
        private Endpoint(String addr,String fingerprint)throws IOException{
            require(address(addr)&&fingerprint!=null&&NearbyWire.FP.matcher(fingerprint).matches());
            address=addr;fp=fingerprint;
        }
    }
    static final class Invite extends Endpoint {
        final String code;
        private Invite(String[] parts)throws IOException{
            super(parts[1],parts[2]);
            require(NearbyWire.TOKEN.matcher(parts[3]).matches());
            code=parts[3];
        }
    }
    static Invite parse(String raw)throws IOException{
        require(raw!=null&&raw.length()<=160&&raw.startsWith(PREFIX));
        String[] parts=raw.split("\\|",-1);
        require(parts.length==4);
        return new Invite(parts);
    }

    /** Persist only a separately issued grant, never the invitation or the session cookie. */
    static final class Saved extends Endpoint {
        final String name,id,token;
        final long expires;
        Saved(Endpoint from,String name,String id,String token,long expires,long now)throws IOException{
            this(from.address,from.fp,name,id,token,expires);
            require(active(now));
        }
        private Saved(String addr,String fp,String name,String id,String token,long expires)throws IOException{
            super(addr,fp);
            require(label(name)&&id!=null&&ID.matcher(id).matches()&&token!=null&&KEY.matcher(token).matches()&&expires>0);
            this.name=name;this.id=id;this.token=token;this.expires=expires;
        }
        boolean active(long now){return now>0&&expires>now&&expires-now<=MAX_VALIDITY;}
        boolean sameHost(Endpoint other){return address.equals(other.address)&&fp.equals(other.fp);}
        String credential(){return id+"."+token;}
    }

    static byte[] pack(List<Saved> saved)throws IOException{
        require(saved.size()<=LIMIT);
        ByteArrayOutputStream bytes=new ByteArrayOutputStream();
        try(DataOutputStream out=new DataOutputStream(bytes)){
            out.writeInt(1);
            out.writeInt(saved.size());
            Set<String> hosts=new HashSet<>();
            for(Saved s:saved){
                require(hosts.add(s.address+"|"+s.fp));
                out.writeUTF(s.address);out.writeUTF(s.fp);out.writeUTF(s.name);
                out.writeUTF(s.id);out.writeUTF(s.token);out.writeLong(s.expires);
            }
        }
        return bytes.toByteArray();
    }
    static List<Saved> unpack(byte[] bytes)throws IOException{
        require(bytes!=null&&bytes.length<=16384);
        List<Saved> saved=new ArrayList<>();
        try(DataInputStream in=new DataInputStream(new ByteArrayInputStream(bytes))){
            require(in.readInt()==1);
            int size=in.readInt();
            require(size>=0&&size<=LIMIT);
            for(int i=0;i<size;i++){
                Saved s=new Saved(in.readUTF(),in.readUTF(),in.readUTF(),in.readUTF(),in.readUTF(),in.readLong());
                for(Saved old:saved)require(!old.sameHost(s));
                saved.add(s);
            }
            require(in.read()==-1);
        }
        return saved;
    }
}
