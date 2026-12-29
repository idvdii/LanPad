package cn.lanpad.mobile;

import java.io.*;
import java.util.*;

/** Isolated Java checks. Uses only synthetic invitations and grants, never a network or device. */
public final class RemoteWireChecks {
    private static final String HOST="100.89.10.1:17752", FP=repeat("AB98",16);
    private static final String SECRET=repeat("fe27",12), ID=repeat("f792",4), KEY=repeat("82ba",16);
    private static final long NOW=1798391680000L, MONTH=30L*86400000;
    private static final String FIRST="LPH1|"+HOST+"|"+FP+"|"+SECRET;
    private static int count;
    private static String repeat(String s,int n){return String.join("",Collections.nCopies(n,s));}
    private static void check(boolean value){
        count++;
        if(!value)throw new AssertionError("home access check "+count);
    }
    private interface Action {void run()throws IOException;}
    private static void rejected(Action action){
        try{action.run();check(false);}
        catch(IOException expected){check(!String.valueOf(expected.getMessage()).contains(SECRET));}
    }
    private static void addresses()throws Exception{
        for(String ip:new String[]{"100.64.0.1","100.127.255.254","100.89.10.1","100.116.0.255",
            "10.0.2.2","10.255.255.254","172.16.0.1","172.31.255.254","192.168.0.1","192.168.5.0","192.168.255.254"}){
            String addr=ip+":17752";
            check(RemoteWire.parse(FIRST.replace(HOST,addr)).address.equals(addr));
        }
        for(String ip:new String[]{"100.63.255.255","100.128.0.0","100.64.0.0","100.127.255.255","100.100.100.100",
            "10.0.0.0","10.255.255.255","172.16.0.0","172.31.255.255","172.15.254.1","172.32.0.1","192.168.0.0","192.168.255.255",
            "0.0.0.0","127.0.0.1","169.254.2.1","203.0.113.1","224.0.0.1","[::1]","localhost","10.1.2.003","10.1.256.1",
            "100.64.1.1.","100.64.1","100.64.-1.1","100.64.01.2","100.64.١.2","100.64.0.1\n","10.0.2.2@example.test"}){
            rejected(()->RemoteWire.parse(FIRST.replace(HOST,ip+":17752")));
        }
        for(String address:new String[]{null,"",":17752","100.65.1.2","100.65.1.2:17652","100.65.1.2:017752",
            "https://"+HOST,HOST+"/",HOST+"?x",HOST+"#x",HOST+"\r",HOST+":1"})check(!RemoteWire.address(address));
        check(!NearbyWire.privateIp("100.89.10.1")&&!NearbyWire.PORT.matcher("17752").matches());
    }
    private static void invitations()throws Exception{
        RemoteWire.Invite i=RemoteWire.parse(FIRST);
        check(i.code.equals(SECRET)&&i.address.equals(HOST)&&i.fp.equals(FP));
        for(String raw:new String[]{null,"",FIRST+"|",FIRST+"\r\n",FIRST.substring(1),FIRST.substring(0,FIRST.length()-1),
            " "+FIRST,FIRST.replace("LPH1","LP53"),FIRST.replace("LPH1","LP54"),FIRST.replace("LPH1","LANPAD1"),
            FIRST.replace(FP,FP.toLowerCase(Locale.ROOT)),FIRST.replace(FP,FP.substring(0,16)),FIRST.replace(FP,FP+"0"),
            FIRST.replace(SECRET,SECRET.toUpperCase(Locale.ROOT)),FIRST.replace(SECRET,KEY),FIRST.replace(SECRET,""),
            FIRST.replace(SECRET,repeat("x",48)),FIRST+"?x",repeat("A",1024)})rejected(()->RemoteWire.parse(raw));
    }
    private static void resources(){
        String room=KEY+".yjs";
        check(RemoteWire.scope("工作台 · E01A",room,"项目 1 + 2",ID,false,false));
        check(!RemoteWire.scope("电脑","", "资料",ID,false,false));
        check(!RemoteWire.scope("电脑",room+"?files=1","资料",ID,false,false));
        check(!RemoteWire.scope("电脑",room,"",ID,false,false));
        check(!RemoteWire.scope("电脑",room,"资料",ID+"0",false,false));
        check(!RemoteWire.scope("电脑",room,"资料",ID,false,true));
        for(Object write:new Object[]{null,true,"false",0})check(!RemoteWire.scope("电脑",room,"资料",ID,write,false));
        for(String name:new String[]{null,""," \t","foo\nbar","a\u0000b","a\u202eb",repeat("a",256)})check(!RemoteWire.label(name));
        for(String route:new String[]{"/home-login","/home-forget"}){
            check(RemoteWire.route(route,null,null));check(!RemoteWire.route(route,room,ID));
        }
        String query="?fid="+ID+"&path=";
        for(String route:new String[]{"/info","/list"+query,"/list"+query+"a%2Fb","/preview"+query+"a.txt",
            "/download"+query+"%E5%AE%B6%2Ffoo%26bar%23.jpg","/sync/"+room+"?files=1"}){
            check(RemoteWire.route(route,room,ID));check(!RemoteWire.route(route,null,null));
        }
        for(String route:new String[]{null,"","//info","/return-files","/login","/nearby-request","/attach?name=x",
            "/upload?fid="+ID,"/chunks?op=start","/rename","/delete","/sync/"+room,"/sync/"+room+"?files=0",
            "/sync/"+room+"?files=1&extra","/sync/x?files=1","/sync/"+repeat("b",64)+".yjs?files=1",
            "/download"+query,"/preview"+query,"/download"+query+"foo&fid="+ID,"/list"+query+"foo#bar",
            "/list?fid="+repeat("0",16)+"&path=","/list?"}){
            check(!RemoteWire.route(route,room,ID));check(!RemoteWire.route(route,null,null));
        }
        check(!RemoteWire.route("/info",null,ID));
        check(!RemoteWire.route("/info",room,null));
    }
    private static void grants()throws Exception{
        RemoteWire.Invite invite=RemoteWire.parse(FIRST);
        RemoteWire.Saved saved=new RemoteWire.Saved(invite,"我的电脑",ID,KEY,NOW+MONTH,NOW);
        check(saved.active(NOW)&&saved.active(NOW+MONTH-1)&&!saved.active(NOW+MONTH));
        check(!saved.active(0)&&saved.active(NOW-300000)&&!saved.active(NOW-300001));
        check(saved.credential().equals(ID+"."+KEY));
        check(saved.sameHost(invite));
        check(new RemoteWire.Saved(invite,"家里",ID,KEY,NOW+MONTH+300000,NOW).active(NOW));
        for(long until:new long[]{0,NOW,NOW-1,NOW+MONTH+300001,NOW+32L*86400000,Long.MAX_VALUE})
            rejected(()->new RemoteWire.Saved(invite,"家里",ID,KEY,until,NOW));
        rejected(()->new RemoteWire.Saved(invite,"家里",ID,SECRET,NOW+MONTH,NOW));
        rejected(()->new RemoteWire.Saved(invite,"家里",ID,KEY+" ",NOW+MONTH,NOW));
        rejected(()->new RemoteWire.Saved(invite,"家里",KEY,KEY,NOW+MONTH,NOW));
        rejected(()->new RemoteWire.Saved(invite,"家里",null,KEY,NOW+MONTH,NOW));
        rejected(()->new RemoteWire.Saved(invite,"家里",ID,null,NOW+MONTH,NOW));
        rejected(()->new RemoteWire.Saved(invite,"家里",ID,FP,NOW+MONTH,NOW));
        rejected(()->new RemoteWire.Saved(invite,"\u2067",ID,KEY,NOW+MONTH,NOW));
        RemoteWire.Invite other=RemoteWire.parse(FIRST.replace(HOST,"10.0.2.2:17752"));
        RemoteWire.Saved second=new RemoteWire.Saved(other,"家里",ID,KEY,NOW+MONTH,NOW);
        check(!saved.sameHost(second));
        check(!saved.sameHost(RemoteWire.parse(FIRST.replace(FP,repeat("DE07",16)))));
        byte[] packed=RemoteWire.pack(Arrays.asList(saved,second));
        List<RemoteWire.Saved> restored=RemoteWire.unpack(packed);
        check(restored.size()==2&&restored.get(1).sameHost(other));
        RemoteWire.Saved entry=restored.get(0);
        check(entry.sameHost(invite)&&entry.name.equals(saved.name)&&entry.credential().equals(saved.credential())&&entry.expires==saved.expires);
        check(!new String(packed,"ISO-8859-1").contains(SECRET));
        check(RemoteWire.unpack(RemoteWire.pack(Collections.emptyList())).isEmpty());
        rejected(()->RemoteWire.pack(Collections.nCopies(RemoteWire.LIMIT+1,saved)));
        rejected(()->RemoteWire.pack(Arrays.asList(saved,saved)));
        rejected(()->RemoteWire.unpack(null));
        rejected(()->RemoteWire.unpack(new byte[16385]));
        rejected(()->RemoteWire.unpack(Arrays.copyOf(packed,packed.length+1)));
        rejected(()->RemoteWire.unpack(Arrays.copyOf(packed,packed.length-1)));
        packed[3]=0;
        rejected(()->RemoteWire.unpack(packed));
    }
    public static void main(String[] args)throws Exception{
        addresses();invitations();resources();grants();
        System.out.println("PASS "+count+" remote invitation and grant checks");
    }
}
