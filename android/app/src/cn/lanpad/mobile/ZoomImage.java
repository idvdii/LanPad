package cn.lanpad.mobile;

import android.graphics.Matrix;
import android.graphics.drawable.Animatable;
import android.graphics.drawable.Drawable;
import android.view.*;
import android.widget.ImageView;

/** Fit on open, pinch about the finger position and keep the edges in view. */
final class ZoomImage extends ImageView {
    final GestureDetector gestures;
    final ScaleGestureDetector pinch;
    final Matrix transform=new Matrix();
    float scale=1,dx=0,dy=0,base=1;
    int w,h;
    boolean multiple;
    final Preview preview;
    ZoomImage(Preview p,Drawable source){
        super(p.a);preview=p;setScaleType(ScaleType.MATRIX);
        w=Math.max(1,source.getIntrinsicWidth());h=Math.max(1,source.getIntrinsicHeight());
        setImageDrawable(source);setContentDescription(p.item().name+" · 双击或双指缩放");
        gestures=new GestureDetector(getContext(),new GestureDetector.SimpleOnGestureListener(){
            @Override public boolean onDown(MotionEvent e){return true;}
            @Override public boolean onSingleTapConfirmed(MotionEvent e){performClick();return true;}
            @Override public boolean onDoubleTap(MotionEvent e){
                zoom(scale>1.03f?1:Math.max(2.6f,Math.min(6f,1/base)),e.getX(),e.getY());return true;
            }
            @Override public boolean onScroll(MotionEvent a,MotionEvent b,float x,float y){
                if(!pinch.isInProgress()&&scale>1.001f){dx-=x;dy-=y;update();}
                return true;
            }
            @Override public boolean onFling(MotionEvent start,MotionEvent end,float vx,float vy){
                if(!multiple&&scale<=1.02f&&start!=null&&Math.abs(vx)>Math.abs(vy)*1.4f&&Math.abs(vx)>p.a.dp(190)&&Math.abs(end.getX()-start.getX())>p.a.dp(48)){
                    p.move(vx>0?-1:1);return true;
                }
                return false;
            }
        });
        pinch=new ScaleGestureDetector(getContext(),new ScaleGestureDetector.SimpleOnScaleGestureListener(){
            @Override public boolean onScale(ScaleGestureDetector d){
                zoom(scale*d.getScaleFactor(),d.getFocusX(),d.getFocusY());return true;
            }
        });
        pinch.setQuickScaleEnabled(false);setOnClickListener(v->p.toggleChrome());
        if(source instanceof Animatable)((Animatable)source).start();
    }
    void zoom(float value,float x,float y){
        float next=Math.max(1,Math.min(9,value)),ratio=next/scale;
        dx=(dx-x+getWidth()/2f)*ratio+x-getWidth()/2f;
        dy=(dy-y+getHeight()/2f)*ratio+y-getHeight()/2f;
        scale=next;update();
    }
    void update(){
        if(getWidth()<1||getHeight()<1)return;
        base=Math.min(getWidth()/(float)w,getHeight()/(float)h);
        float factor=base*scale,limitX=Math.max(0,(w*factor-getWidth())/2),limitY=Math.max(0,(h*factor-getHeight())/2);
        dx=Math.max(-limitX,Math.min(limitX,dx));dy=Math.max(-limitY,Math.min(limitY,dy));
        transform.setScale(factor,factor);transform.postTranslate((getWidth()-w*factor)/2+dx,(getHeight()-h*factor)/2+dy);setImageMatrix(transform);
    }
    @Override protected void onSizeChanged(int w,int h,int oldW,int oldH){super.onSizeChanged(w,h,oldW,oldH);update();}
    @Override public boolean onTouchEvent(MotionEvent e){
        if(e.getActionMasked()==MotionEvent.ACTION_DOWN)multiple=false;
        if(e.getPointerCount()>1)multiple=true;
        pinch.onTouchEvent(e);gestures.onTouchEvent(e);return true;
    }
    @Override protected void onDetachedFromWindow(){
        Drawable d=getDrawable();if(d instanceof Animatable)((Animatable)d).stop();
        super.onDetachedFromWindow();
    }
}
