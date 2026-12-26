package cn.lanpad.mobile;

import android.app.*;
import android.content.*;
import android.net.Uri;
import android.os.*;
import android.text.InputFilter;
import android.view.*;
import android.view.inputmethod.EditorInfo;
import android.widget.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;

import static cn.lanpad.mobile.Ui.*;

/** Local, user-initiated file tools. No network access or persistent folder grant. */
final class LocalFiles {
    static final int SEAL=180,OPEN=181,SHARE=182,SAVE=183;
    final MainActivity a;
    final ContentResolver resolver;
    final File cache;
    volatile File temp;
    volatile boolean busy,destroyed;
    String suggested;
    LocalFiles(MainActivity a){
        this.a=a;resolver=a.getContentResolver();
        cache=new File(a.getCacheDir(),"copies");
        File[] stale=cache.listFiles();
        if(stale!=null)for(File f:stale)if(f.isFile()&&f.getName().startsWith("part-"))f.delete();
    }
    void destroy(){destroyed=true;discard();}
    void discard(){
        File f=temp;temp=null;suggested=null;busy=false;
        if(f!=null)f.delete();
    }
    void menu(){
        Ui.Sheet s=a.new Sheet("本机文件工具");
        a.item(s.body,a.label("无需连接电脑。加解密只在手机上进行，原文件保留。"),4);
        s.choice(R.drawable.i_lockkeyhole,"加密并另存副本",TEAL,()->pick(SEAL));
        s.choice(R.drawable.i_keyround,"解密 .lpad 文件",INK,()->pick(OPEN));
        a.line(s.body,0);
        s.choice(R.drawable.i_share2,"蓝牙与系统分享",INK,()->pick(SHARE));
        a.item(s.body,a.label("蓝牙可用时，在系统分享面板里选择蓝牙和接收设备。"),2);
        s.show();
    }
    void pick(int code){
        if(busy){a.note("请先完成当前文件处理");return;}
        try{
            a.startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*")
                .addCategory(Intent.CATEGORY_OPENABLE).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION),code);
        }catch(Exception e){a.note("无法打开系统文件选择器");}
    }
    boolean activityResult(int code,int result,Intent data){
        if(code<SEAL||code>SAVE)return false;
        Uri u=data==null?null:data.getData();
        if(result!=Activity.RESULT_OK||!MainActivity.acceptable(u)){
            if(code==SAVE){discard();a.note("已取消保存，原文件保留");}
            return true;
        }
        if(code==SAVE){if(temp!=null&&suggested!=null)save(u);}
        else if(code==SHARE)share(u);
        else ask(u,code==OPEN);
        return true;
    }
    void share(Uri file){
        try{
            String type=resolver.getType(file);
            Intent send=new Intent(Intent.ACTION_SEND).setType(type==null?"application/octet-stream":type)
                .putExtra(Intent.EXTRA_STREAM,file).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            send.setClipData(ClipData.newUri(resolver,"同桌",file));
            Intent chooser=Intent.createChooser(send,"分享文件");
            chooser.putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS,new ComponentName[]{new ComponentName(a,MainActivity.class)});
            a.startActivity(chooser);
        }catch(Exception e){a.note("无法分享此文件，请在文件管理器中重新选择");}
    }
    void saved(Uri file,String name){
        Ui.Sheet d=a.new Sheet("文件已保存");
        a.item(d.body,a.label(name),3);
        d.choice(R.drawable.i_externallink,"打开文件",INK,()->{
            try{a.startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(file,Transfers.mime(name)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));}
            catch(Exception e){a.note("没有合适的应用，请在文件管理器中查看");}
        });
        d.choice(R.drawable.i_share2,"蓝牙与系统分享",INK,()->share(file));
        boolean open=name.toLowerCase(Locale.ROOT).endsWith(".lpad");
        d.choice(open?R.drawable.i_keyround:R.drawable.i_lockkeyhole,open?"解密并另存":"加密并另存",TEAL,()->ask(file,open));
        d.choice(R.drawable.i_send,"发送到电脑",TEAL,()->{
            if(!a.shared.isEmpty()&&!a.shared.contains(file)){
                a.confirm("更换待发送文件？","将待发送内容更换为「"+name+"」。","更换",()->prepare(file));
            }else prepare(file);
        });
        d.show();
    }
    void prepare(Uri file){
        a.shared.clear();a.shared.add(file);
        a.show(a.link==null?0:1);
        a.note(a.link==null?"请先连接电脑":"选择可写目录并确认发送");
    }
    void ask(Uri file,boolean open){
        if(busy){a.note("请先完成当前文件处理");return;}
        a.async(()->new Transfers.Local(resolver,file),meta->{
            Ui.Sheet s=a.new Sheet(open?"解密文件":"加密副本");
            s.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
            a.item(s.body,a.rowItem(R.drawable.i_file,TEAL,MINT,meta.name,Transfers.fmt(meta.size),null),1);
            a.item(s.body,a.label(open?"验证通过后再选择保存位置。导出的是明文副本。":"请使用独立的长口令。文件名和内容会一起加密，忘记口令无法找回。"),7);
            EditText password=a.input(open?"输入文件口令":"文件口令，至少 12 个字符",true),again=a.input("再次输入口令",true);
            for(EditText field:new EditText[]{password,again}){
                field.setSaveEnabled(false);
                field.setFilters(new InputFilter[]{new InputFilter.LengthFilter(1024)});
                field.setImeOptions(EditorInfo.IME_ACTION_DONE|EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
            }
            a.item(s.body,password,17);
            if(!open){
                password.setImeOptions(EditorInfo.IME_ACTION_NEXT|EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
                a.item(s.body,again,10);
            }
            Runnable go=()->{
                if(busy||!s.isShowing())return;
                int n=password.length();
                if(n==0||(!open&&Character.codePointCount(password.getText(),0,n)<12)){
                    password.setError(open?"请输入文件口令":"至少需要 12 个字符");return;
                }
                if(!open&&!android.text.TextUtils.equals(password.getText(),again.getText())){again.setError("两次口令不一致");return;}
                char[] secret=new char[n];password.getText().getChars(0,n,secret,0);
                password.getText().clear();again.getText().clear();s.dismiss();
                process(file,meta,secret,open);
            };
            (open?password:again).setOnEditorActionListener((v,action,key)->{
                if(action==EditorInfo.IME_ACTION_DONE||key!=null&&key.getKeyCode()==KeyEvent.KEYCODE_ENTER){
                    if(key==null||key.getAction()==KeyEvent.ACTION_DOWN)go.run();return true;
                }
                return false;
            });
            a.item(s.body,a.primary(R.drawable.i_save,open?"验证并另存":"加密并另存",go),17);
            s.setOnDismissListener(x->{password.getText().clear();again.getText().clear();});
            s.show();password.requestFocus();
        },e->a.note(Lan.describe(e)));
    }
    void process(Uri file,Transfers.Local meta,char[] secret,boolean open){
        busy=true;
        Ui.Sheet s=a.new Sheet(open?"正在验证并解密":"正在加密副本");
        TextView progress=a.label("正在准备…");a.item(s.body,progress,6);
        ProgressBar bar=new ProgressBar(a,null,android.R.attr.progressBarStyleHorizontal);
        bar.setIndeterminate(true);a.add(s.body,bar,MATCH,12,0,0,16,0,0);
        AtomicBoolean cancel=new AtomicBoolean();
        s.setOnDismissListener(v->cancel.set(true));
        a.item(s.body,a.btn(0,"取消",WHITE,MUTE,s::dismiss),18);
        s.show();
        a.async(()->{
            try{
                Lan.require(!destroyed&&!cancel.get(),"已取消");
                Lan.require(cache.isDirectory()||cache.mkdirs(),"没有可用的缓存目录");
                Lan.require(meta.size<0||cache.getUsableSpace()>meta.size+24L*1024*1024,"手机临时空间不足");
                File part=File.createTempFile("part-",".tmp",cache);temp=part;
                if(destroyed){part.delete();throw new IOException();}
                try(InputStream src=resolver.openInputStream(file);OutputStream dst=new FileOutputStream(part)){
                    Lan.require(src!=null,"无法打开原文件");
                    return FileEnvelope.copy(src,dst,open,meta.name,meta.size,secret,(count,total)->{
                        Lan.require(!cancel.get()&&!destroyed&&!Thread.currentThread().isInterrupted(),"已取消");
                        a.post(()->{
                            if(!s.isShowing())return;
                            bar.setIndeterminate(false);bar.setProgress(total==0?100:(int)(100L*count/total));
                            progress.setText(Transfers.fmt(count)+" / "+Transfers.fmt(total));
                        });
                    });
                }
            }catch(OutOfMemoryError oom){throw new Lan.Notice("可用内存不足，请在电脑端处理");}
            finally{Arrays.fill(secret,'\0');}
        },name->{
            if(cancel.get()||!s.isShowing()){discard();return;}
            s.dismiss();suggested=name;
            try{
                a.startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).setType(Transfers.mime(name))
                    .addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE,name),SAVE);
            }catch(Exception e){discard();a.note("无法打开系统保存窗口");}
        },e->{
            boolean visible=s.isShowing();s.dismiss();discard();
            if(visible)a.confirm("未生成副本",Lan.describe(e),"重新输入",()->ask(file,open));
        });
    }
    void save(Uri u){
        final File part=temp;final String name=suggested;
        Ui.Sheet s=a.new Sheet("正在保存副本");
        s.setCancelable(false);s.setCanceledOnTouchOutside(false);
        s.heading.getChildAt(s.heading.getChildCount()-1).setVisibility(View.INVISIBLE);
        a.item(s.body,a.label(name),6);
        ProgressBar bar=new ProgressBar(a,null,android.R.attr.progressBarStyleHorizontal);bar.setIndeterminate(true);
        a.add(s.body,bar,MATCH,12,0,0,16,0,0);s.show();
        a.async(()->{
            try(InputStream src=new FileInputStream(part);OutputStream dst=resolver.openOutputStream(u,"wt")){
                Lan.require(dst!=null,"无法写入保存位置");
                byte[] bytes=new byte[128*1024];int n;
                while((n=src.read(bytes))!=-1){if(destroyed)throw new IOException();dst.write(bytes,0,n);}
                dst.flush();
            }
            return name;
        },result->{s.dismiss();discard();saved(u,result);},
           e->{s.dismiss();discard();a.note("保存未完成，请检查目标空间或重新选择位置");});
    }
}
