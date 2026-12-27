import java.io.*;
import java.net.*;
import java.util.*;
import java.util.concurrent.*;
import static java.nio.charset.StandardCharsets.US_ASCII;
import static java.nio.charset.StandardCharsets.UTF_8;

/**
 * Test-only adapter for a disposable pair of Android 15 emulators. The host
 * cannot join the guests' virtual Wi-Fi. Relay only LanPad's fixed test ports
 * between the first guest and the host's loopback, preserving the TLS stream.
 * The second guest owns this process and runs no LanPad app during the test.
 */
public final class VirtualLan {
    static final int PAIR=17652, DISCOVERY=17651;
    static final long END=System.nanoTime()+TimeUnit.MINUTES.toNanos(12);
    static final ExecutorService IO=new ThreadPoolExecutor(0,24,10,TimeUnit.SECONDS,
        new SynchronousQueue<>(),new ThreadPoolExecutor.AbortPolicy());
    static InetAddress guest,host,loop;
    static volatile boolean crowded;
    static boolean live(){return System.nanoTime()<END;}
    static void close(Socket s){try{s.close();}catch(IOException ignored){}}
    static void copy(Socket from,Socket to){
        try{
            InputStream in=from.getInputStream();OutputStream out=to.getOutputStream();
            byte[] buf=new byte[65536];int n;
            while((n=in.read(buf))>0)out.write(buf,0,n);
            to.shutdownOutput();
            if(from.isOutputShutdown()){close(from);close(to);}
        }catch(IOException e){close(from);close(to);}
    }
    static void forward(ServerSocket server,InetAddress source,InetAddress target){
        while(live()){
            try{
                Socket client=server.accept();
                if(!source.equals(client.getInetAddress())){close(client);continue;}
                Socket back=new Socket();
                try{
                    back.connect(new InetSocketAddress(target,PAIR),2400);
                    client.setSoTimeout(115000);back.setSoTimeout(115000);
                    IO.execute(()->copy(client,back));IO.execute(()->copy(back,client));
                }catch(IOException|RejectedExecutionException full){close(client);close(back);}
            }catch(IOException e){break;}
        }
    }
    static byte[] probe(byte[] query,InetAddress dest,int port){
        if(!new String(query,US_ASCII).matches("LPD[24]\\?[a-f0-9]{32}"))return null;
        try(DatagramSocket s=new DatagramSocket()){
            s.setSoTimeout(750);
            s.send(new DatagramPacket(query,query.length,dest,port));
            DatagramPacket answer=new DatagramPacket(new byte[193],193);
            s.receive(answer);
            if(answer.getLength()>192||!answer.getAddress().equals(dest)||answer.getPort()!=port)return null;
            return Arrays.copyOf(answer.getData(),answer.getLength());
        }catch(IOException e){return null;}
    }
    static void desktopProbe(ServerSocket server){
        while(live()){
            try(Socket client=server.accept()){
                if(!client.getInetAddress().equals(loop))continue;
                client.setSoTimeout(1600);
                byte[] q=new byte[37];
                new DataInputStream(client.getInputStream()).readFully(q);
                // Only the local, test-owned ADB forward can request this.
                if(q[0]=='X'){System.exit(0);return;}
                if(q[0]=='C'){crowded=true;client.getOutputStream().write(1);continue;}
                byte[] reply=probe(q,guest,DISCOVERY);
                if(reply!=null)client.getOutputStream().write(reply);
            }catch(IOException ignored){}
        }
    }
    static void respond(MulticastSocket socket,int port,byte[] q){
        byte[] answer=probe(q,host,PAIR);
        if(answer==null)return;
        try{
            socket.send(new DatagramPacket(answer,answer.length,guest,port));
            if(!crowded||q[3]!='4')return;
            // UI-only rows. There are no services on these example ports.
            for(int i=0;i<2;i++){
                char[] mark=new char[64];Arrays.fill(mark,i==0?'0':'F');
                String label=i==0?"这是一台用于测试长名称显示的电脑":"资料室";
                String reply="LPD4!|"+new String(q,5,32,US_ASCII)+"|"+new String(mark)+
                    "|"+(17696+i)+"|Mac|0|1|name="+label;
                byte[] data=reply.getBytes(UTF_8);
                socket.send(new DatagramPacket(data,data.length,guest,port));
            }
        }catch(IOException ignored){}
    }
    public static void main(String[] args)throws Exception{
        if(!"1".equals(Class.forName("android.os.SystemProperties").getMethod("get",String.class).invoke(null,"ro.boot.qemu")))throw new IOException("AVD only");
        InetAddress here=InetAddress.getByName("10.0.2.17");
        guest=InetAddress.getByName("10.0.2.16");loop=InetAddress.getByName("127.0.0.1");host=InetAddress.getByName("10.0.2.2");
        NetworkInterface nic=NetworkInterface.getByName("wlan0");
        if(nic==null||!Collections.list(nic.getInetAddresses()).contains(here))throw new IOException("Unexpected virtual Wi-Fi");
        try(ServerSocket pc=new ServerSocket(PAIR,12,here);ServerSocket phone=new ServerSocket(17692,12,loop);
            ServerSocket query=new ServerSocket(17693,12,loop);MulticastSocket receiver=new MulticastSocket(DISCOVERY)){
            receiver.setSoTimeout(1000);
            receiver.joinGroup(new InetSocketAddress("239.255.176.51",DISCOVERY),nic);
            new Thread(()->forward(pc,guest,host)).start();
            new Thread(()->forward(phone,loop,guest)).start();
            new Thread(()->desktopProbe(query)).start();
            System.out.println("READY VirtualLan");
            while(live()){
                try{
                    DatagramPacket packet=new DatagramPacket(new byte[64],64);
                    receiver.receive(packet);
                    if(packet.getLength()!=37||!guest.equals(packet.getAddress()))continue;
                    IO.execute(()->respond(receiver,packet.getPort(),Arrays.copyOf(packet.getData(),37)));
                }catch(SocketTimeoutException|RejectedExecutionException ignored){}
            }
        }finally{IO.shutdownNow();}
        System.exit(0);
    }
}
