package cn.lanpad.mobile;

import android.content.Context;
import android.net.*;
import android.net.wifi.WifiManager;
import android.os.SystemClock;
import java.io.*;
import java.net.*;
import java.util.*;
import java.util.function.BooleanSupplier;
import static java.nio.charset.StandardCharsets.UTF_8;

/** Local Wi-Fi/Ethernet only. Never enumerate hosts or send a code in a query. */
final class NearbyNetwork {
    final NearbyWire.Subnet subnet;
    final NetworkInterface card;
    final String ip;
    final WifiManager wifi;
    private final Map<String,Long> seen=new HashMap<>();
    private final Map<String,Long> clicked=new HashMap<>();
    private volatile MulticastSocket receiver;
    private WifiManager.MulticastLock lock;
    private long window;
    private int answers;


    private NearbyNetwork(NearbyWire.Subnet net,NetworkInterface iface,WifiManager wifi){
        this.subnet=net;card=iface;ip=net.address.getHostAddress();this.wifi=wifi;
    }
    static NearbyNetwork current(Context context)throws Exception{
        ConnectivityManager cm=context.getSystemService(ConnectivityManager.class);
        if(cm==null)return null;
        ArrayList<Network> networks=new ArrayList<>();
        Network active=cm.getActiveNetwork();
        if(active!=null)networks.add(active);
        for(Network n:cm.getAllNetworks())if(!n.equals(active))networks.add(n);
        for(Network network:networks){
            NetworkCapabilities c=cm.getNetworkCapabilities(network);
            if(c==null||c.hasTransport(NetworkCapabilities.TRANSPORT_VPN)||
               !(c.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)||c.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)))continue;
            LinkProperties links=cm.getLinkProperties(network);
            if(links==null||links.getInterfaceName()==null)continue;
            NetworkInterface card=NetworkInterface.getByName(links.getInterfaceName());
            if(card==null||!card.isUp()||card.isLoopback()||card.isPointToPoint())continue;
            for(LinkAddress addr:links.getLinkAddresses()){
                InetAddress ip=addr.getAddress();
                if(!(ip instanceof Inet4Address)||!NearbyWire.privateIp(ip.getHostAddress())||addr.getPrefixLength()<8||addr.getPrefixLength()>30)continue;
                return new NearbyNetwork(new NearbyWire.Subnet(ip,addr.getPrefixLength()),card,
                    c.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)?context.getApplicationContext().getSystemService(WifiManager.class):null);
            }
        }
        return null;
    }
    String key(){return subnet.key()+"@"+card.getName();}
    boolean accepts(InetAddress peer){return subnet.contains(peer);}
    private static void record(Map<String,Long> map,String key,long duration){
        long now=SystemClock.elapsedRealtime();
        if(map.size()>=128)map.entrySet().removeIf(e->now>=e.getValue());
        if(map.size()<128||map.containsKey(key))map.put(key,now+duration);
    }
    synchronized boolean observed(String ip){return seen.getOrDefault(ip,0L)>SystemClock.elapsedRealtime();}
    synchronized boolean recent(Lan.Device target){
        return clicked.getOrDefault(target.key(),0L)>SystemClock.elapsedRealtime();
    }
    synchronized void stop(){
        MulticastSocket s=receiver;receiver=null;
        if(s!=null)s.close();
        if(lock!=null){
            try{if(lock.isHeld())lock.release();}catch(RuntimeException ignored){}
            lock=null;
        }
        seen.clear();
    }
    synchronized void clear(){stop();clicked.clear();}
    interface Status {
        boolean visible();
        byte[] answer(String nonce);
    }
    synchronized void listen(Status status)throws IOException{
        if(!status.visible()||receiver!=null&&!receiver.isClosed())return;
        MulticastSocket socket=new MulticastSocket(null);
        try{
            socket.setReuseAddress(true);
            socket.bind(new InetSocketAddress(NearbyWire.DISCOVERY_PORT));
            socket.setTimeToLive(1);
            if(wifi!=null)try{
                lock=wifi.createMulticastLock("LanPad nearby");
                lock.setReferenceCounted(false);lock.acquire();
            }catch(RuntimeException ignored){}
            try{socket.joinGroup(new InetSocketAddress(NearbyWire.GROUP,NearbyWire.DISCOVERY_PORT),card);}catch(Exception ignored){}
            receiver=socket;
            new Thread(()->respond(socket,status),"LanPad discovery responses").start();
        }catch(IOException|RuntimeException e){socket.close();stop();throw e;}
    }
    private void respond(MulticastSocket socket,Status status){
        byte[] bytes=new byte[64];
        try{
            while(socket==receiver&&!socket.isClosed()){
                DatagramPacket packet=new DatagramPacket(bytes,bytes.length);
                socket.receive(packet);
                if(packet.getPort()<1024||!accepts(packet.getAddress())||!status.visible())continue;
                String nonce=NearbyWire.query(bytes,packet.getLength());
                if(nonce==null)continue;
                synchronized(this){
                    if(socket!=receiver)break;
                    long now=SystemClock.elapsedRealtime();
                    if(now-window>=1000){window=now;answers=0;}
                    if(++answers>64)continue;
                    record(seen,packet.getAddress().getHostAddress(),25000);
                }
                byte[] reply=status.answer(nonce);
                if(reply!=null&&socket==receiver)try{socket.send(new DatagramPacket(reply,reply.length,packet.getAddress(),packet.getPort()));}
                catch(IOException ignored){}
            }
        }catch(IOException|RuntimeException ignored){}
        finally{synchronized(this){if(socket==receiver)stop();}}
    }
    interface Results {void show(List<Lan.Device> rows);}
    static List<Lan.Device> ordered(Map<String,Lan.Device> peers){
        List<Lan.Device> rows=new ArrayList<>(peers.values());
        rows.sort(Comparator.comparingInt((Lan.Device d)->d.nearby?0:d.ready?1:2).thenComparing(d->d.fp));
        return rows;
    }
    List<Lan.Device> discover(String own,boolean modern,BooleanSupplier active,Results first)throws Exception{
        Map<String,Lan.Device> peers=new LinkedHashMap<>();
        String nonce=Lan.random(16);
        try(MulticastSocket s=new MulticastSocket(null)){
            s.bind(new InetSocketAddress(subnet.address,0));
            s.setBroadcast(true);s.setTimeToLive(1);
            try{s.setNetworkInterface(card);}catch(SocketException ignored){}
            Set<InetAddress> targets=new LinkedHashSet<>();
            targets.add(subnet.broadcast);targets.add(InetAddress.getByName("255.255.255.255"));
            targets.add(InetAddress.getByName(NearbyWire.GROUP));
            long start=SystemClock.elapsedRealtime(),publish=Long.MAX_VALUE;
            int sends=0;
            int[] offsets=modern?new int[]{0,180,550}:new int[]{0,550};
            byte[] receive=new byte[193];
            while(active.getAsBoolean()&&!Thread.currentThread().isInterrupted()){
                long elapsed=SystemClock.elapsedRealtime()-start;
                if(elapsed>=1550||peers.size()>=40)break;
                if(sends<offsets.length&&elapsed>=offsets[sends]){
                    String tag=modern&&sends!=1?"LPD4?":"LPD2?";
                    byte[] q=(tag+nonce).getBytes(UTF_8);
                    for(InetAddress host:targets)try{s.send(new DatagramPacket(q,q.length,host,NearbyWire.DISCOVERY_PORT));}catch(IOException ignored){}
                    sends++;
                }
                if(first!=null&&elapsed>=publish){first.show(ordered(peers));first=null;publish=Long.MAX_VALUE;}
                long due=Math.min(1550,Math.min(sends<offsets.length?offsets[sends]:1550,publish));
                s.setSoTimeout((int)Math.max(1,Math.min(250,due-elapsed)));
                DatagramPacket packet=new DatagramPacket(receive,receive.length);
                try{s.receive(packet);}catch(SocketTimeoutException ignored){continue;}
                if(!active.getAsBoolean())break;
                if(packet.getPort()!=NearbyWire.DISCOVERY_PORT||!accepts(packet.getAddress()))continue;
                NearbyWire.Peer p=NearbyWire.reply(receive,packet.getLength(),packet.getAddress().getHostAddress(),nonce,own);
                if(p==null||p.nearby&&!modern)continue;
                Lan.Device prev=peers.get(p.fp);
                if(prev!=null&&prev.nearby&&!p.nearby)continue;
                Lan.Device d=new Lan.Device(p);
                peers.put(d.fp,d);
                if(d.nearby){
                    synchronized(this){record(clicked,d.key(),20000);}
                    if(first!=null)publish=Math.min(publish,SystemClock.elapsedRealtime()-start+40);
                }
            }
        }
        return ordered(peers);
    }
}
