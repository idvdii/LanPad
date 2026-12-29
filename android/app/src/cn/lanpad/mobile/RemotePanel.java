package cn.lanpad.mobile;

import android.content.*;
import android.text.InputFilter;
import android.view.inputmethod.EditorInfo;
import android.widget.*;
import java.io.IOException;
import java.text.SimpleDateFormat;
import java.util.*;

import static cn.lanpad.mobile.Ui.*;

/** The home visit starts only after a tap. No discovery, background dialing or clipboard polling. */
final class RemotePanel {
    private final MainActivity a;
    RemotePanel(MainActivity owner){a=owner;}

    private boolean idle(){return a.link==null&&!a.connecting&&!a.isFinishing()&&!a.isDestroyed();}

    void open(){
        if(!idle())return;
        Ui.Sheet s=a.new Sheet("远程访问");
        LinearLayout known=a.col();
        a.item(s.body,known,0);
        a.item(s.body,a.text("连接家里的电脑",17,INK,true),6);
        a.item(s.body,a.label("两端先加入同一个私人网络（如 Tailscale）。在电脑的「远程访问」中选好文件夹，再生成邀请。请在出门前完成首次确认。"),8);
        a.item(s.body,a.primary(R.drawable.i_scanline,"扫描远程邀请",()->{s.dismiss();a.scan();}),16);
        a.item(s.body,a.btn(R.drawable.i_clipboardpaste,"粘贴远程邀请",WHITE,TEAL,()->paste(s)),10);
        s.choice(R.drawable.i_keyboard,"手动输入邀请",INK,this::manual);
        a.item(s.body,a.label("已设置路由的私网也可使用。远程只能查看和下载电脑文件，电脑需开机并保持同桌运行。"),6);
        s.show();
        a.async(()->RemoteVault.list(a),records->{
            if(!s.isShowing()||records.isEmpty())return;
            a.item(known,a.text("已记住的电脑",17,INK,true),4);
            for(RemoteWire.Saved saved:records){
                LinearLayout row=a.row();
                String until=new SimpleDateFormat("yyyy-MM-dd HH:mm",Locale.ROOT).format(new Date(saved.expires));
                LinearLayout button=a.rowItem(R.drawable.i_monitor,TEAL,MINT,saved.name,saved.address+"\n免确认至 "+until,
                    ()->{s.dismiss();connect(saved,false);});
                button.setContentDescription("连接 "+saved.name);
                a.fill(row,button);
                a.add(row,a.action(R.drawable.i_trash2,"忘记 "+saved.name,()->{s.dismiss();forget(saved);}),48,48);
                a.item(known,row,2);
            }
            a.line(known,0);a.gap(known,12);
        },e->{
            if(!s.isShowing())return;
            a.item(known,a.text("无法读取已记住的电脑。仍可用邀请单次连接。",14,RED,false),4);
            s.choice(R.drawable.i_trash2,"清除本机免确认记录",RED,()->
                a.confirm("清除本机记录？","此操作无法撤销电脑端的授权。请在各台电脑的「远程访问」中另行撤销。","仅清除本机",()->
                    a.async(()->{RemoteVault.clear(a);return true;},ok->a.note("已清除本机记录"),err->a.note("清除失败，请检查手机存储"))));
        });
    }

    private void paste(Ui.Sheet sheet){
        try{
            ClipData value=a.getSystemService(ClipboardManager.class).getPrimaryClip();
            CharSequence text=value==null||value.getItemCount()==0?null:value.getItemAt(0).getText();
            if(text==null||text.length()>260)throw new IOException();
            RemoteWire.Invite invite=RemoteWire.parse(text.toString().trim());
            sheet.dismiss();review(invite);
        }catch(Exception invalid){a.note("未找到有效的远程邀请，请在电脑的「远程访问」复制邀请");}
    }
    private void manual(){
        Ui.Sheet s=a.new Sheet("输入远程邀请");
        EditText field=a.input("粘贴 LPH1 开头的完整邀请",true);
        field.setSaveEnabled(false);
        field.setFilters(new InputFilter[]{new InputFilter.LengthFilter(260)});
        field.setImeOptions(EditorInfo.IME_ACTION_DONE|EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
        a.item(s.body,field,6);
        a.item(s.body,a.label("邀请仅可使用一次，10 分钟内有效。请勿公开分享。"),12);
        Runnable next=()->{
            try{
                RemoteWire.Invite invite=RemoteWire.parse(field.getText().toString().trim());
                field.setText("");s.dismiss();review(invite);
            }catch(IOException invalid){field.setError("邀请格式不正确，请复制完整内容");}
        };
        field.setOnEditorActionListener((v,action,key)->{if(action!=EditorInfo.IME_ACTION_DONE)return false;next.run();return true;});
        a.item(s.body,a.primary(R.drawable.i_link,"查看邀请",next),16);
        s.show();
    }
    void accept(String raw){
        try{review(RemoteWire.parse(raw));}
        catch(IOException invalid){a.confirm("无法读取远程邀请","请在电脑「远程访问」中重新生成邀请。","查看连接方法",this::open);}
    }
    private void review(RemoteWire.Invite invite){
        if(!idle())return;
        Ui.Sheet s=a.new Sheet("连接远程电脑？");
        a.item(s.body,a.rowItem(R.drawable.i_monitor,TEAL,MINT,invite.address,"设备标识  "+MainActivity.deviceMark(invite.fp),null),0);
        a.item(s.body,a.label("请核对电脑「远程访问」里的设备标识。标识相同再申请，只能查看和下载指定文件夹的内容。"),8);
        CheckBox remember=new CheckBox(a);
        remember.setText("申请 30 天内免确认");remember.setTextColor(INK);remember.setTextSize(16);
        remember.setMinHeight(a.dp(48));remember.setChecked(false);remember.setSaveEnabled(false);
        a.item(s.body,remember,12);
        a.item(s.body,a.label("仅在自己的手机上勾选。电脑批准后，拿到已解锁手机的人也能远程访问。可在电脑上随时撤销。"),3);
        a.item(s.body,a.primary(R.drawable.i_link,"申请连接",()->{s.dismiss();connect(invite,remember.isChecked());}),18);
        s.show();
    }

    private void connect(RemoteWire.Endpoint host,boolean remember){
        if(!idle())return;
        a.localNetwork(()->run(host,remember,false));
    }
    private void forget(RemoteWire.Saved saved){
        if(!idle())return;
        Ui.Sheet s=a.new Sheet("忘记这台电脑？");
        a.item(s.body,a.pairText(saved.name,saved.address),6);
        a.item(s.body,a.label("撤销后需用新邀请重新连接，已下载的文件不受影响。"),14);
        a.item(s.body,a.primary(R.drawable.i_link2off,"撤销授权并忘记",()->{
            s.dismiss();a.localNetwork(()->run(saved,false,true));
        }),18);
        s.choice(R.drawable.i_trash2,"仅从手机移除",RED,()->offline(saved));
        s.show();
    }
    private void offline(RemoteWire.Saved host){
        a.confirm("仅从手机移除？","此操作不会撤销电脑端的免确认授权。请在电脑上的「远程访问」另行核对。","仅从手机移除",()->remove(host,false));
    }
    private void remove(RemoteWire.Saved saved,boolean revoked){
        a.async(()->{RemoteVault.remove(a,saved);return true;},ok->a.note(revoked?"已撤销授权并忘记这台电脑":"已从手机移除"),
            error->a.note(revoked?"电脑已撤销授权。手机记录未清除，请重试「仅从手机移除」。":"手机记录未能清除，请稍后重试"));
    }
    private void store(RemoteWire.Saved saved){
        a.async(()->{RemoteVault.remember(a,saved);return true;},
            ok->a.note("已记住这台电脑，下次在「远程访问」点名称即可连接"),
            e->a.confirm("未能保存免确认记录","本次仍可访问。请在电脑的「远程访问」撤销本次免确认授权，再检查手机存储或系统密钥设置。","知道了",()->{}));
    }

    private void run(RemoteWire.Endpoint host,boolean remember,boolean revoke){
        if(!idle())return;
        boolean first=host instanceof RemoteWire.Invite;
        a.connecting=true;a.near.pause();final int id=++a.attempt;
        Ui.Sheet s=a.new Sheet(revoke?"正在撤销授权":first?"等待电脑确认":"正在连接远程电脑");
        LinearLayout row=a.row();a.add(row,new ProgressBar(a),34,34);a.gap(row,12);
        a.fill(row,a.pairText(first?Lan.requestName():((RemoteWire.Saved)host).name,host.address));
        a.item(s.body,row,8);
        if(first)a.item(s.body,a.label("请在电脑上核对申请设备并同意。申请最多等待 90 秒。"),16);
        a.item(s.body,a.btn(0,revoke?"取消":"取消连接",WHITE,MUTE,s::dismiss),20);
        s.setOnDismissListener(x->{if(a.attempt==id&&a.connecting)a.cancelLogin();});
        s.show();
        a.async(()->{
            if(remember){
                try{RemoteVault.prepare(a,host);}
                catch(Lan.Notice e){throw e;}
                catch(Exception e){throw new Lan.Notice("手机暂时无法安全保存免确认记录。请取消勾选后重试。");}
            }
            Lan temp=new Lan(host,a.version);
            synchronized(a){
                if(a.attempt!=id){temp.close();throw new IOException();}
                a.dialing=temp;
            }
            try{
                if(revoke){
                    RemoteSession.forget(temp,(RemoteWire.Saved)host);
                    temp.close();
                    return new Result(null,null);
                }
                return new Result(temp,RemoteSession.login(temp,host,remember));
            }catch(Exception failure){temp.close();throw failure;}
        },result->{
            if(a.attempt!=id||!s.isShowing()){
                if(result.link!=null)result.link.close();
                return;
            }
            a.connecting=false;a.dialing=null;s.dismiss();
            if(revoke){a.near.update();remove((RemoteWire.Saved)host,true);return;}
            a.joined(result.link);
            if(result.saved!=null)store(result.saved);
            else if(remember)a.note("电脑只批准了本次访问，没有开启免确认");
        },failure->{
            if(a.attempt!=id)return;
            a.connecting=false;a.dialing=null;s.dismiss();a.near.update();
            Ui.Sheet retry=a.new Sheet(revoke?"未能确认电脑已撤销":"远程连接未成功");
            a.item(retry.body,a.label(RemoteSession.describe(failure)),6);
            if(revoke){
                a.item(retry.body,a.label("当前仍保留手机记录。也可以只从手机移除，稍后再到电脑撤销。"),8);
                retry.choice(R.drawable.i_trash2,"仅从手机移除",RED,()->offline((RemoteWire.Saved)host));
            }else if(first)retry.choice(R.drawable.i_scanline,"扫描新邀请",TEAL,a::scan);
            retry.choice(R.drawable.i_network,"返回远程访问",INK,this::open);
            retry.show();
        });
    }
    private static final class Result {
        final Lan link;
        final RemoteWire.Saved saved;
        Result(Lan link,RemoteWire.Saved saved){this.link=link;this.saved=saved;}
    }
}
