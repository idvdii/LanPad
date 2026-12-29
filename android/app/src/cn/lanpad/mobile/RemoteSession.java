package cn.lanpad.mobile;

import android.net.Uri;
import java.util.concurrent.TimeUnit;
import javax.net.ssl.SSLException;
import okhttp3.*;
import org.json.*;

/** Home login uses separate invite and trust credentials. Neither enters the URL or public session info. */
final class RemoteSession {
    private RemoteSession(){}
    static boolean matches(JSONObject value,JSONObject previous){
        if(!Boolean.TRUE.equals(value.opt("remote"))||!Boolean.TRUE.equals(value.opt("ok"))||
           !Boolean.TRUE.equals(value.opt("filesOnlySync"))||!Boolean.FALSE.equals(value.opt("docs"))||!Boolean.FALSE.equals(value.opt("host"))||
           value.has("trusted"))return false;
        for(String flag:new String[]{"phone","reverse","nearbyLink"})
            if(value.has(flag)&&!Boolean.FALSE.equals(value.opt(flag)))return false;
        JSONArray roots=value.optJSONArray("folders");
        if(roots==null||roots.length()!=1)return false;
        JSONObject folder=roots.optJSONObject(0);
        if(folder==null||!RemoteWire.scope(string(value,"device"),string(value,"room"),string(folder,"name"),
            string(folder,"id"),folder.opt("write"),folder.has("path")))return false;
        if(previous==null)return true;
        JSONArray old=previous.optJSONArray("folders");
        JSONObject prior=old==null?null:old.optJSONObject(0);
        return prior!=null&&previous.optString("room").equals(value.optString("room"))&&
            prior.optString("id").equals(folder.optString("id"))&&prior.optString("name").equals(folder.optString("name"));
    }
    private static String string(JSONObject data,String key){
        Object value=data.opt(key);
        return value instanceof String?(String)value:null;
    }
    static boolean permits(String route,JSONObject info){
        if(info==null)return RemoteWire.route(route,null,null);
        JSONArray roots=info.optJSONArray("folders");
        JSONObject folder=roots!=null&&roots.length()==1?roots.optJSONObject(0):null;
        return folder!=null&&RemoteWire.route(route,info.optString("room"),folder.optString("id"));
    }
    private static void valid(Lan l,RemoteWire.Endpoint host)throws Lan.Notice{
        Lan.require(l.remote&&l.address.equals(host.address)&&l.pin.match.equals(host.fp)&&l.cookie.isEmpty(),"请重新选择远程电脑");
        if(host instanceof RemoteWire.Saved)Lan.require(((RemoteWire.Saved)host).active(System.currentTimeMillis()),
            "免确认已过期或手机时间不正确，请检查时间或重新申请连接");
    }
    private static Call call(Lan l,Request.Builder r,boolean waiting){
        return l.client.newBuilder().addInterceptor(chain->{
            // The user can dismiss the sheet between creating a call and registering it with the dispatcher.
            if(l.closed)throw new Lan.Notice("已取消连接");
            return chain.proceed(chain.request());
        }).readTimeout(waiting?105:12,TimeUnit.SECONDS)
            .callTimeout(waiting?115:18,TimeUnit.SECONDS).build().newCall(r.build());
    }
    static RemoteWire.Saved login(Lan l,RemoteWire.Endpoint host,boolean remember)throws Exception{
        valid(l,host);
        boolean first=host instanceof RemoteWire.Invite;
        Request.Builder r=l.request("/home-login").post(Lan.EMPTY).header("X-Device",Uri.encode(Lan.requestName()));
        if(first){
            r.header("X-Home-Invite",((RemoteWire.Invite)host).code);
            if(remember)r.header("X-Home-Remember","1");
        }else r.header("X-Home-Trust",((RemoteWire.Saved)host).credential());
        try(Response res=call(l,r,first).execute()){
            if(res.code()!=200)throw failure(res.code(),first);
            String cookie=res.header("Set-Cookie","").split(";",2)[0];
            Lan.require(cookie.matches("lp17752=[a-f0-9]{48}"),"电脑未返回远程访问凭证，请重新连接");
            l.acceptCookie(cookie);
            JSONObject data=new JSONObject(Lan.small(res,32768));
            Object grant=data.remove("trusted");
            Lan.require(matches(data,null),"电脑未提供有效的只读目录，请在电脑上检查远程访问设置");
            RemoteWire.Saved saved=null;
            if(grant!=null){
                Lan.require(first&&remember&&grant instanceof JSONObject,"未请求记住设备，已停止连接");
                JSONObject t=(JSONObject)grant;
                Object expires=t.opt("expires");
                Lan.require(expires instanceof Long,"免确认有效期无效，请重新申请");
                saved=new RemoteWire.Saved(host,data.getString("device"),string(t,"id"),string(t,"token"),(Long)expires,System.currentTimeMillis());
            }
            synchronized(l){
                if(l.closed)throw new Lan.Notice("已取消连接");
                l.info=data;
            }
            return saved;
        }
    }
    static void forget(Lan l,RemoteWire.Saved host)throws Exception{
        valid(l,host);
        Request.Builder r=l.request("/home-forget").post(Lan.EMPTY).header("X-Home-Trust",host.credential());
        try(Response res=call(l,r,false).execute()){
            if(res.code()!=200)throw failure(res.code(),false);
            Lan.require("true".equals(Lan.small(res,64).trim()),"电脑未确认撤销");
        }
    }
    private static Lan.Notice failure(int code,boolean first){
        switch(code){
            case 401:return new Lan.Notice(first?"邀请已用过、已过期或无效。请在电脑上生成新邀请，再重新扫码或粘贴。":"免确认已到期或被撤销，请忘记这台电脑后使用新邀请");
            case 403:return new Lan.Notice(first?"电脑拒绝了申请或未及时确认。请在电脑上生成新邀请。":"电脑暂不允许远程访问，请检查电脑上的授权");
            case 423:return new Lan.Notice("电脑已暂停远程访问，请在电脑上恢复后重试");
            case 429:return new Lan.Notice("申请过于频繁或设备数量已满。请稍后再试，或在电脑上检查设备数量。");
            default:return new Lan.Notice("电脑未完成请求，请检查电脑的远程访问状态");
        }
    }
    static String describe(Exception error){
        for(Throwable e=error;e!=null;e=e.getCause()){
            if(e instanceof Lan.Notice)return e.getMessage();
            if(e instanceof SSLException||e instanceof java.security.cert.CertificateException)
                return "无法核对电脑证书。请检查两端时间，核实电脑身份后使用新邀请。";
        }
        return "请确认电脑已开机、同桌已开启远程访问，两端的私人网络可以互访。";
    }
}
