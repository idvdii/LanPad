package cn.lanpad.mobile;

import java.io.*;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.text.Normalizer;
import java.util.Arrays;
import javax.crypto.*;
import javax.crypto.spec.*;
import org.json.JSONArray;

/** LANPAD02 as written by the desktop client. One frame at a time, using the platform provider. */
final class FileEnvelope {
    static final int BLOCK=8*1024*1024, HEADER=4148;
    static final long MAX=128L*1024*1024*1024;
    static final byte[] MAGIC="LANPAD02".getBytes(StandardCharsets.US_ASCII);
    static final SecureRandom RANDOM=new SecureRandom();
    interface Progress {void update(long current,long total)throws IOException;}
    static byte[] random(int n){byte[] b=new byte[n];RANDOM.nextBytes(b);return b;}
    static SecretKey fileKey(char[] pass,byte[] salt)throws GeneralSecurityException{
        char[] normalized=Normalizer.normalize(java.nio.CharBuffer.wrap(pass),Normalizer.Form.NFC).toCharArray();
        PBEKeySpec spec=new PBEKeySpec(normalized,salt,600000,256);
        Arrays.fill(normalized,'\0');
        try{
            byte[] raw=SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();
            try{return new SecretKeySpec(raw,"AES");}finally{Arrays.fill(raw,(byte)0);}
        }finally{spec.clearPassword();}
    }
    static byte[] crypt(boolean open,SecretKey key,byte[] iv,byte[] header,int part,byte[] block,int len)throws GeneralSecurityException{
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(open?Cipher.DECRYPT_MODE:Cipher.ENCRYPT_MODE,key,new GCMParameterSpec(128,iv));
        cipher.updateAAD(header);
        if(part>=0)cipher.updateAAD(ByteBuffer.allocate(4).putInt(part).array());
        return cipher.doFinal(block,0,len);
    }
    static long packedSize(long size){return HEADER+size+28*((size+BLOCK-1)/BLOCK);}
    static String copy(InputStream source,OutputStream out,boolean open,String name,long length,char[] pass,Progress progress)throws Exception{
        DataInputStream in=new DataInputStream(source);
        SecretKey key;
        byte[] header=new byte[HEADER];
        String output;
        long total;
        try{
            if(open){
                in.readFully(header,0,8);
                Lan.require(Arrays.equals(MAGIC,Arrays.copyOf(header,8)),"请使用当前电脑端生成的 .lpad 文件，旧版文件请在电脑上解密");
                in.readFully(header,8,HEADER-8);
                key=fileKey(pass,Arrays.copyOfRange(header,8,24));
                byte[] clear=crypt(true,key,Arrays.copyOfRange(header,24,36),Arrays.copyOf(header,36),-1,
                        Arrays.copyOfRange(header,36,HEADER),HEADER-36);
                try{
                    int n=clear.length;
                    while(n>0&&clear[n-1]==0)n--;
                    JSONArray meta=new JSONArray(StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(clear,0,n)).toString());
                    Lan.require(meta.length()==2&&meta.get(0) instanceof String&&meta.get(1) instanceof Number,"文件信息不完整");
                    output=Transfers.clean(meta.getString(0));
                    total=meta.getLong(1);
                    Lan.require(total>=0&&total<=MAX&&(length<0||length==packedSize(total)),"文件长度不符，请重新获取完整文件");
                }finally{Arrays.fill(clear,(byte)0);}
            }else{
                total=length;
                Lan.require(total>=0&&total<=MAX&&packedSize(total)<=MAX,"文件大小未知或超出上限，请先在手机上保存文件");
                output=Lan.random(12)+".lpad";
                byte[] salt=random(16),iv=random(12);
                key=fileKey(pass,salt);
                byte[] prefix=ByteBuffer.allocate(36).put(MAGIC).put(salt).put(iv).array();
                byte[] meta=new JSONArray().put(name).put(total).toString().getBytes(StandardCharsets.UTF_8);
                Lan.require(meta.length<=4096,"文件名过长");
                byte[] padded=Arrays.copyOf(meta,4096);
                try{ByteBuffer.wrap(header).put(prefix).put(crypt(false,key,iv,prefix,-1,padded,padded.length));}
                finally{Arrays.fill(padded,(byte)0);}
                out.write(header);
            }
            long done=0;
            progress.update(0,total);
            byte[] data=new byte[(int)Math.min(total,BLOCK)+(open?16:0)];
            try{
                for(int index=0;done<total;index++){
                    int count=(int)Math.min(BLOCK,total-done);
                    byte[] iv=open?new byte[12]:random(12);
                    if(open)in.readFully(iv);
                    int read=count+(open?16:0);
                    in.readFully(data,0,read);
                    byte[] result=crypt(open,key,iv,header,index,data,read);
                    try{if(!open)out.write(iv);out.write(result);}
                    finally{if(open)Arrays.fill(result,(byte)0);}
                    done+=count;progress.update(done,total);
                }
                Lan.require(in.read()==-1,"文件大小发生变化，请重新选择");
            }finally{Arrays.fill(data,(byte)0);}
            return output;
        }catch(BadPaddingException bad){
            throw new Lan.Notice("口令不正确或文件已损坏，没有导出内容");
        }catch(EOFException e){
            throw new Lan.Notice("文件不完整，已停止处理");
        }catch(GeneralSecurityException e){
            throw new Lan.Notice("系统暂不支持此文件处理方式，请在电脑上操作");
        }finally{Arrays.fill(pass,'\0');}
    }
}
