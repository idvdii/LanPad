package cn.lanpad.mobile;


import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.*;
import android.content.res.Configuration;
import android.graphics.*;
import android.hardware.Camera;
import android.net.Uri;
import android.os.*;
import android.provider.MediaStore;
import android.view.*;
import android.widget.*;
import com.google.zxing.*;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;

@SuppressWarnings("deprecation")
public final class ScannerActivity extends Ui implements TextureView.SurfaceTextureListener {
    private Camera camera;
    private TextureView preview;
    private ImageView torch;
    private TextView hint;
    private FrameLayout surface;
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private final AtomicBoolean busy=new AtomicBoolean();
    private int width,height;
    private boolean running,finished,light;
    private long last=0;

    @Override protected void onCreate(Bundle b){
        super.onCreate(b);
        FrameLayout main=new FrameLayout(this);main.setBackgroundColor(0xff0e201e);setContentView(main);edge(main,true);
        LinearLayout page=col();main.addView(page,new FrameLayout.LayoutParams(MATCH,MATCH));
        LinearLayout bar=pad(row(),10,7);
        ImageView back=action(R.drawable.i_x,"关闭扫码",this::finish);back.setColorFilter(WHITE);
        add(bar,back,48,48);fill(bar,text("扫描电脑二维码",19,WHITE,true));
        torch=action(R.drawable.i_flashlight,"手电筒",this::toggleLight);torch.setColorFilter(WHITE);torch.setVisibility(View.INVISIBLE);add(bar,torch,48,48);item(page,bar,0);
        surface=fill(page,new FrameLayout(this));
        preview=new TextureView(this);preview.setSurfaceTextureListener(this);surface.addView(preview);
        surface.addView(new Finder(this),new FrameLayout.LayoutParams(MATCH,MATCH));
        hint=text("扫描电脑「连接信息」里的二维码\n远程访问请扫电脑的远程邀请",15,WHITE,false);
        hint.setGravity(Gravity.CENTER);hint.setLineSpacing(dp(5),1);item(page,pad(hint,24,14),0);
        LinearLayout choose=btn(R.drawable.i_image,"从相册识别",0xff24423d,WHITE,this::album);
        add(page,choose,MATCH,WRAP,0,24,4,24,20);
        if(checkSelfPermission(Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED)requestPermissions(new String[]{Manifest.permission.CAMERA},5);
        if(Build.VERSION.SDK_INT>=33)getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0,this::finish);
    }
    private void album(){
        try{startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE),7);}
        catch(Exception e){note("系统没有可用的图片选择器");}
    }
    @Override protected void onActivityResult(int req,int result,Intent data){
        super.onActivityResult(req,result,data);
        if(req!=7||result!=RESULT_OK||data==null||data.getData()==null)return;
        Uri u=data.getData();hint.setText("正在识别二维码…");
        worker.execute(()->{
            try{String raw=fromImage(getContentResolver(),u);runOnUiThread(()->parsed(raw));}
            catch(Exception|OutOfMemoryError e){runOnUiThread(()->hint.setText("未找到同桌二维码，请用清晰的原图重试"));}
        });
    }
    static String fromImage(ContentResolver cr,Uri u)throws Exception{
        Lan.require("content".equals(u.getScheme()),"请在相册中选取图片");
        BitmapFactory.Options o=new BitmapFactory.Options();o.inJustDecodeBounds=true;
        try(InputStream in=cr.openInputStream(u)){BitmapFactory.decodeStream(in,null,o);}
        if(o.outWidth<=0||o.outHeight<=0)throw new IOException();
        int max=Math.max(o.outWidth,o.outHeight);int sample=1;while(max/sample>2650)sample*=2;
        o.inSampleSize=sample;o.inJustDecodeBounds=false;
        Bitmap bm;
        try(InputStream in=cr.openInputStream(u)){bm=BitmapFactory.decodeStream(in,null,o);}
        if(bm==null)throw new IOException();
        int w=bm.getWidth(),h=bm.getHeight();int[] pixels=new int[w*h];
        bm.getPixels(pixels,0,w,0,0,w,h);bm.recycle();
        LuminanceSource src=new RGBLuminanceSource(w,h,pixels);
        try{return decode(src);}catch(Exception e){
            int size=Math.min(w,h);
            return decode(src.crop((w-size)/2,(h-size)/2,size,size));
        }
    }
    static String decode(LuminanceSource src)throws Exception{
        Map<DecodeHintType,Object> hints=new EnumMap<>(DecodeHintType.class);
        hints.put(DecodeHintType.TRY_HARDER,Boolean.TRUE);
        return new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(src)),hints).getText();
    }
    private void parsed(String s){
        if(finished||isFinishing()||isDestroyed())return;
        try{
            if(s.startsWith(RemoteWire.PREFIX))RemoteWire.parse(s);
            else{
                if(!s.startsWith("LANPAD1|")&&!s.startsWith("LP53|"))throw new Exception();
                Lan.Target.read("",s);
            }
            finished=true;
            setResult(RESULT_OK,new Intent().putExtra("ticket",s));finish();
        }catch(Exception e){hint.setText(s!=null&&s.startsWith(RemoteWire.PREFIX)?"远程邀请格式无效，请在电脑上生成新邀请后重新扫码":"这不是同桌连接码，请扫描电脑上的同桌二维码");}
    }
    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] results){
        super.onRequestPermissionsResult(request,permissions,results);
        if(request==5&&results.length>0&&results[0]==PackageManager.PERMISSION_GRANTED)start();
        else hint.setText("未开启相机权限。可从相册识别，或返回粘贴直连码或远程邀请。");
    }
    @Override protected void onResume(){super.onResume();running=true;start();}
    @Override protected void onPause(){running=false;release();super.onPause();}
    @Override protected void onDestroy(){worker.shutdownNow();super.onDestroy();}
    @Override public void onConfigurationChanged(Configuration c){super.onConfigurationChanged(c);release();surface.post(this::start);}
    private void release(){
        Camera old=camera;camera=null;light=false;torch.setVisibility(View.INVISIBLE);
        if(old!=null){try{old.setPreviewCallback(null);old.stopPreview();}catch(RuntimeException ignored){}old.release();}
    }
    void start(){
        if(!running||!preview.isAvailable()||camera!=null||checkSelfPermission(Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED)return;
        try{
            Camera.CameraInfo info=new Camera.CameraInfo();
            int index=-1;
            for(int i=0;i<Camera.getNumberOfCameras();i++){
                Camera.getCameraInfo(i,info);if(info.facing==Camera.CameraInfo.CAMERA_FACING_BACK){index=i;break;}
            }
            if(index<0)throw new IOException();
            camera=Camera.open(index);
            int rotation=getWindowManager().getDefaultDisplay().getRotation()*90;
            int turn=(info.orientation-rotation+360)%360;
            camera.setDisplayOrientation(turn);
            Camera.Parameters p=camera.getParameters();
            Camera.Size best=null;
            for(Camera.Size size:p.getSupportedPreviewSizes()){
                if(best==null||Math.abs(size.width-1280)+Math.abs(size.height-720)<Math.abs(best.width-1280)+Math.abs(best.height-720))best=size;
            }
            width=best.width;height=best.height;p.setPreviewSize(width,height);p.setPreviewFormat(ImageFormat.NV21);
            if(p.getSupportedFocusModes().contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE))p.setFocusMode(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE);
            else if(p.getSupportedFocusModes().contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_VIDEO))p.setFocusMode(Camera.Parameters.FOCUS_MODE_CONTINUOUS_VIDEO);
            if(p.getSupportedFlashModes()!=null&&p.getSupportedFlashModes().contains(Camera.Parameters.FLASH_MODE_TORCH))torch.setVisibility(View.VISIBLE);
            camera.setParameters(p);
            int vw=surface.getWidth(),vh=surface.getHeight();
            double ratio=turn%180==0?(double)width/height:(double)height/width;
            int sw=Math.max(vw,(int)(vh*ratio)),sh=Math.max(vh,(int)(vw/ratio));
            preview.setLayoutParams(new FrameLayout.LayoutParams(sw,sh,Gravity.CENTER));
            camera.setPreviewTexture(preview.getSurfaceTexture());camera.setPreviewCallback(this::frame);camera.startPreview();
            surface.setOnClickListener(v->{if(camera!=null)try{camera.autoFocus((ok,c)->{try{c.cancelAutoFocus();}catch(Exception ignored){}});}catch(Exception ignored){}});
        }catch(Exception e){release();hint.setText("暂时无法打开相机，请从相册选取二维码或粘贴直连码");}
    }
    void frame(byte[] frame,Camera c){
        if(!running||finished||frame==null||c!=camera||SystemClock.elapsedRealtime()-last<250||!busy.compareAndSet(false,true))return;
        last=SystemClock.elapsedRealtime();final int w=width,h=height;
        final byte[] y=Arrays.copyOf(frame,w*h);
        worker.execute(()->{
            try{
                int size=Math.min(w,h);
                String s=decode(new PlanarYUVLuminanceSource(y,w,h,(w-size)/2,(h-size)/2,size,size,false));
                runOnUiThread(()->{if(camera==c&&running)parsed(s);});
            }catch(Exception ignored){}finally{busy.set(false);}
        });
    }
    void toggleLight(){
        try{
            Camera.Parameters p=camera.getParameters();p.setFlashMode(light?Camera.Parameters.FLASH_MODE_OFF:Camera.Parameters.FLASH_MODE_TORCH);
            camera.setParameters(p);light=!light;torch.setColorFilter(light?LIME:WHITE);
        }catch(Exception ignored){note("当前相机无法切换手电筒");}
    }
    @Override public void onSurfaceTextureAvailable(SurfaceTexture s,int w,int h){start();}
    @Override public void onSurfaceTextureSizeChanged(SurfaceTexture s,int w,int h){}
    @Override public void onSurfaceTextureUpdated(SurfaceTexture s){}
    @Override public boolean onSurfaceTextureDestroyed(SurfaceTexture s){release();return true;}
    final class Finder extends View{
        final Paint p=new Paint(Paint.ANTI_ALIAS_FLAG);
        Finder(Context c){super(c);}
        @Override protected void onDraw(Canvas canvas){
            int w=getWidth(),h=getHeight();float side=Math.min(Math.min(w,h)*.79f,dp(322)),x=(w-side)/2,y=(h-side)/2;
            Path overlay=new Path();overlay.setFillType(Path.FillType.EVEN_ODD);
            overlay.addRect(0,0,w,h,Path.Direction.CW);overlay.addRoundRect(new RectF(x,y,x+side,y+side),dp(22),dp(22),Path.Direction.CW);
            p.setStyle(Paint.Style.FILL);p.setColor(0x9b081c19);canvas.drawPath(overlay,p);
            p.setStyle(Paint.Style.STROKE);p.setStrokeWidth(dp(4));p.setStrokeCap(Paint.Cap.ROUND);p.setColor(LIME);
            canvas.save();
            for(int i=0;i<4;i++){
                Path path=new Path();path.moveTo(x,y+dp(42));path.lineTo(x,y+dp(22));path.quadTo(x,y,x+dp(22),y);path.lineTo(x+dp(42),y);
                canvas.drawPath(path,p);canvas.rotate(90,w/2f,h/2f);
            }canvas.restore();
        }
    }
}
