package cn.lanpad.mobile;

import java.io.*;
import java.util.*;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import static java.nio.charset.StandardCharsets.UTF_8;

/** JVM checks. No Android device, local network, SAF grant or personal file is used. */
public final class PhoneShareChecks {
    private static int checks;
    private static void check(boolean value){
        checks++;
        if(!value)throw new AssertionError("Check "+checks);
    }

    private static void rejected(String route){
        try{new PhoneShare.Request(route);throw new AssertionError("Unexpected route");}
        catch(IOException expected){checks++;}
    }
    private static void routes()throws Exception{
        PhoneShare.Request f=new PhoneShare.Request("/list?fid=0123456789abcdef&path=%E4%BC%9A%E8%AE%AE%2Ffile+1%2B2.txt");
        check(f.fid.equals("0123456789abcdef"));
        check(f.action.equals("/list"));
        check(Arrays.equals(f.path,new String[]{"会议","file 1+2.txt"}));
        check(new PhoneShare.Request("/list?fid=abc&path=").path.length==0);
        check(new PhoneShare.Request("/preview?path=%252e%252etxt").path[0].equals("%2e%2etxt"));
        check(new PhoneShare.Request("/download?path=%E9%A1%B9%E7%9B%AE%20A").path[0].equals("项目 A"));
        check(PhoneShare.safe("a.b"));
        for(String value:new String[]{null,"",".","..",".private","a/b","a\\b","a\r","a\n","a\0","a\u007f",new String(new char[256]).replace('\0','x')})
            check(!PhoneShare.safe(value));
        for(String route:new String[]{null,"","/other","/upload","//list","/list#x","/preview?path=%","/list?fid=a&fid=b",
                "/download?path=a&path=b","/download?path=%2e%2e","/list?path=a%2F.b","/list?path=dir%5Citem",
                "/list?path=%2Fdir","/preview?path=dir//item","/preview?path=a%00b","/list?path=a%0ab","/list?path=a/"})rejected(route);
        String depth=String.join("/",Collections.nCopies(32,"folder"));
        check(new PhoneShare.Request("/list?path="+depth).path.length==32);
        rejected("/list?path="+depth+"/item");
        rejected("/list?value="+String.join("",Collections.nCopies(8200,"x")));
    }

    private static byte[] stream(byte[] source,String request,boolean skip)throws Exception{
        ByteArrayInputStream in=new ByteArrayInputStream(source){
            @Override public long skip(long amount){return skip?super.skip(amount):0;}
            @Override public int read(){throw new AssertionError("Unbuffered read");}
        };
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        PhoneShare.copy(in,out,ByteRange.parse(request,source.length),()->{});
        return out.toByteArray();
    }
    private static void bodies()throws Exception{
        byte[] content=new byte[150003];new Random(77).nextBytes(content);
        check(Arrays.equals(stream(content,null,true),content));
        check(Arrays.equals(stream(content,"bytes=5-17",false),Arrays.copyOfRange(content,5,18)));
        check(Arrays.equals(stream(content,"bytes=70000-",true),Arrays.copyOfRange(content,70000,content.length)));
        check(Arrays.equals(stream(content,"bytes=140000-140000",false),new byte[]{content[140000]}));
        check(Arrays.equals(stream(content,"bytes=-512",true),Arrays.copyOfRange(content,content.length-512,content.length)));
        check(stream(new byte[0],null,false).length==0);
        for(String range:new String[]{null,"bytes=13-14"}){
            try{
                PhoneShare.copy(new ByteArrayInputStream(new byte[7]),new ByteArrayOutputStream(),ByteRange.parse(range,15),()->{});
                throw new AssertionError("Truncated source");
            }catch(EOFException expected){checks++;}
        }
        // The source returns a block only after permission was withdrawn.
        boolean[] revoked={false};
        InputStream source=new ByteArrayInputStream(content){
            @Override public int read(byte[] bytes,int offset,int count){
                revoked[0]=true;return super.read(bytes,offset,count);
            }
        };
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        try{
            PhoneShare.copy(source,out,ByteRange.parse(null,content.length),()->{if(revoked[0])throw new IOException();});
            throw new AssertionError("Expected cancellation");
        }catch(IOException expected){check(out.size()==0);}
    }

    private static class Reply implements PhoneShare.Response {
        final ByteArrayOutputStream body=new ByteArrayOutputStream();
        int status,starts,cancelled,closed;
        long length;
        public OutputStream begin(int status,String type,long length,Map<String,String> headers)throws IOException{
            this.status=status;this.length=length;starts++;
            return new FilterOutputStream(body){
                @Override public void close()throws IOException{closed++;super.close();}
            };
        }
        public void cancel(){cancelled++;}
    }
    private static void lifecycle()throws Exception{
        PhoneShare share=new PhoneShare(null,"测试手机");
        check(share.ready()&&share.tree==null);
        for(String method:new String[]{"GET","POST","HEAD"}){
            Reply r=new Reply();
            share.serve(method,"/download?fid=missing&path=1",null,null,r);
            check(r.status==403&&r.starts==1&&r.closed==1&&r.cancelled==0);
            check(r.length>0&&r.body.size()==(method.equals("HEAD")?0:r.length));
        }
        Reply broken=new Reply(){
            @Override public OutputStream begin(int status,String type,long length,Map<String,String> headers)throws IOException{
                starts++;throw new IOException("Disconnected");
            }
        };
        share.serve("GET","/preview?fid=missing",null,null,broken);
        check(broken.starts==1&&broken.cancelled==1);

        CountDownLatch entered=new CountDownLatch(1),release=new CountDownLatch(1);
        Reply slow=new Reply(){
            @Override public OutputStream begin(int status,String type,long length,Map<String,String> headers)throws IOException{
                entered.countDown();
                try{if(!release.await(4,TimeUnit.SECONDS))throw new IOException("Timeout");}
                catch(InterruptedException failure){throw new IOException(failure);}
                return super.begin(status,type,length,headers);
            }
            @Override public void cancel(){super.cancel();release.countDown();}
        };
        Thread request=new Thread(()->share.serve("GET","/list",null,null,slow));
        request.start();
        check(entered.await(4,TimeUnit.SECONDS));
        share.allow(null);
        request.join(4000);
        check(!request.isAlive()&&slow.cancelled==1&&slow.body.size()==0&&slow.closed==1);
        check(share.ready());
        share.close();share.close();share.allow(null);
        check(!share.ready());
        Reply stale=new Reply();
        share.serve("GET","/info",null,null,stale);
        check(stale.cancelled==1&&stale.starts==0);
    }

    public static void main(String[] args)throws Exception{
        routes();bodies();lifecycle();
        System.out.println("PASS "+checks+" phone sharing checks");
    }
}
