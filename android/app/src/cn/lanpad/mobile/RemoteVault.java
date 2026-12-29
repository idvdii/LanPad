package cn.lanpad.mobile;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import java.io.*;
import java.security.KeyStore;
import java.util.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;

/** Small, app-private grant store. Call only on an IO worker. No plaintext fallback. */
final class RemoteVault {
    private static final String PROVIDER="AndroidKeyStore", ALIAS="lanpad.home.v1";
    private static final int IV_BYTES=12;
    private RemoteVault(){}

    private static AtomicFile file(Context c){
        return new AtomicFile(new File(c.getNoBackupFilesDir(),"home-grants-v1"));
    }
    private static KeyStore store()throws Exception{
        KeyStore store=KeyStore.getInstance(PROVIDER);
        store.load(null);
        return store;
    }
    private static SecretKey key(boolean create)throws Exception{
        SecretKey key=(SecretKey)store().getKey(ALIAS,null);
        if(key!=null)return key;
        if(!create)throw new IOException();
        KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,PROVIDER);
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256).build());
        return generator.generateKey();
    }
    private static List<RemoteWire.Saved> read(Context c)throws Exception{
        AtomicFile file=file(c);
        byte[] data=new byte[16412]; // max plaintext + IV and GCM tag
        int size=0;
        try(FileInputStream in=file.openRead()){
            int n;
            while(size<data.length&&(n=in.read(data,size,data.length-size))>0)size+=n;
            if(size<IV_BYTES+16||in.read()!=-1)throw new IOException();
        }catch(FileNotFoundException absent){
            if(file.getBaseFile().exists()||new File(file.getBaseFile()+".bak").exists())throw absent;
            return new ArrayList<>();
        }
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE,key(false),new GCMParameterSpec(128,data,0,IV_BYTES));
        byte[] clear=cipher.doFinal(data,IV_BYTES,size-IV_BYTES);
        try{return RemoteWire.unpack(clear);}finally{Arrays.fill(clear,(byte)0);}
    }
    private static void write(Context c,List<RemoteWire.Saved> records)throws Exception{
        if(records.isEmpty()){clear(c);return;}
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE,key(true));
        byte[] iv=cipher.getIV();
        if(iv==null||iv.length!=IV_BYTES)throw new IOException();
        byte[] clear=RemoteWire.pack(records),encrypted;
        try{encrypted=cipher.doFinal(clear);}finally{Arrays.fill(clear,(byte)0);}
        AtomicFile file=file(c);
        FileOutputStream out=file.startWrite();
        try{
            out.write(iv);out.write(encrypted);
            file.finishWrite(out);
        }catch(Exception failure){file.failWrite(out);throw failure;}
        // AtomicFile can report a failed finish only in the platform log.
        List<RemoteWire.Saved> actual=read(c);
        if(actual.size()!=records.size())throw new IOException();
        for(int i=0;i<actual.size();i++){
            RemoteWire.Saved x=actual.get(i),y=records.get(i);
            if(!x.sameHost(y)||!x.id.equals(y.id)||!x.token.equals(y.token)||x.expires!=y.expires)throw new IOException();
        }
    }
    static synchronized List<RemoteWire.Saved> list(Context c)throws Exception{
        List<RemoteWire.Saved> records=read(c);
        long now=System.currentTimeMillis();
        if(records.removeIf(s->s.expires<=now))write(c,records);
        return records;
    }
    static synchronized List<RemoteWire.Saved> prepare(Context c,RemoteWire.Endpoint host)throws Exception{
        List<RemoteWire.Saved> records=list(c);
        for(RemoteWire.Saved s:records)if(s.sameHost(host))
            throw new Lan.Notice("已记住这台电脑。请从「远程访问」点名称连接，或先忘记旧授权。");
        if(records.size()>=RemoteWire.LIMIT)throw new Lan.Notice("最多记住 "+RemoteWire.LIMIT+" 台电脑，请先忘记不再使用的电脑。");
        key(true);
        return records;
    }
    static synchronized void remember(Context c,RemoteWire.Saved grant)throws Exception{
        List<RemoteWire.Saved> records=prepare(c,grant);
        records.add(0,grant);
        write(c,records);
    }
    static synchronized void remove(Context c,RemoteWire.Saved grant)throws Exception{
        List<RemoteWire.Saved> records=read(c);
        if(records.removeIf(s->s.sameHost(grant)&&s.id.equals(grant.id)))write(c,records);
    }
    static synchronized void clear(Context c)throws Exception{
        AtomicFile file=file(c);
        file.delete();
        if(file.getBaseFile().exists()||new File(file.getBaseFile()+".bak").exists())throw new IOException();
        KeyStore ks=store();
        if(ks.containsAlias(ALIAS))ks.deleteEntry(ALIAS);
    }
}
