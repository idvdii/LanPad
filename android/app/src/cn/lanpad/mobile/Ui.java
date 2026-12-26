package cn.lanpad.mobile;


import android.app.*;
import android.content.*;
import android.content.res.*;
import android.graphics.*;
import android.graphics.drawable.*;
import android.os.*;
import android.text.*;
import android.util.*;
import android.view.*;
import android.view.inputmethod.*;
import android.widget.*;
import static android.view.ViewGroup.LayoutParams.*;

/** Small native components shared by the phone screens. All pixel values go through dp. */
class Ui extends Activity {
    static final int BG=0xfff5f8f7,INK=0xff132e2a,MUTE=0xff586e6a,SOFT=0xff708681,WHITE=0xffffffff,
        TEAL=0xff096b59,MINT=0xffe1f4ed,LINE=0xffe1e9e6,DARK=0xff0c574b,LIME=0xffcefa9e,
        RED=0xffb63c34,PINK=0xffffedea,BLUE=0xff285bd0,SKY=0xffe9f0ff,ORANGE=0xff955100,CREAM=0xfffff2d9;
    static final int MATCH=MATCH_PARENT,WRAP=WRAP_CONTENT;
    int dp(float x){return Math.round(x*getResources().getDisplayMetrics().density);}
    int unit(int v){return v<0?v:dp(v);}
    LinearLayout col(){LinearLayout l=new LinearLayout(this);l.setOrientation(LinearLayout.VERTICAL);return l;}
    LinearLayout row(){LinearLayout l=new LinearLayout(this);l.setOrientation(LinearLayout.HORIZONTAL);l.setGravity(Gravity.CENTER_VERTICAL);return l;}
    <T extends View>T pad(T v,int l,int t,int r,int b){v.setPadding(dp(l),dp(t),dp(r),dp(b));return v;}
    <T extends View>T pad(T v,int h,int vert){return pad(v,h,vert,h,vert);}
    <T extends View>T add(LinearLayout parent,T v,int w,int h,float weight,int l,int t,int r,int b){
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(unit(w),unit(h),weight);
        lp.setMargins(dp(l),dp(t),dp(r),dp(b));parent.addView(v,lp);return v;
    }
    <T extends View>T add(LinearLayout p,T v,int w,int h){return add(p,v,w,h,0,0,0,0,0);}
    <T extends View>T item(LinearLayout p,T v,int gap){return add(p,v,MATCH,WRAP,0,0,gap,0,0);}
    <T extends View>T fill(LinearLayout p,T v){return p.getOrientation()==LinearLayout.VERTICAL?add(p,v,MATCH,0,1,0,0,0,0):add(p,v,0,WRAP,1,0,0,0,0);}
    void gap(LinearLayout p,int size){if(p.getOrientation()==LinearLayout.VERTICAL)add(p,new Space(this),1,size);else add(p,new Space(this),size,1);}
    void line(LinearLayout parent,int start){
        View v=new View(this);v.setBackgroundColor(LINE);
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(MATCH,Math.max(1,dp(.55f)));lp.leftMargin=dp(start);parent.addView(v,lp);
    }
    GradientDrawable box(int c,float radius){GradientDrawable d=new GradientDrawable();d.setCornerRadius(dp(radius));d.setColor(c);return d;}
    GradientDrawable border(int bg,int stroke,int radius){GradientDrawable d=box(bg,radius);d.setStroke(Math.max(1,dp(.8f)),stroke);return d;}
    <T extends View>T tap(T v,Runnable fn){
        if(fn==null)return v;
        v.setFocusable(true);v.setClickable(true);v.setOnClickListener(view->fn.run());
        v.setForeground(new RippleDrawable(ColorStateList.valueOf(0x29118772),null,box(WHITE,14)));
        return v;
    }
    TextView text(String s,float size,int c,boolean bold){
        TextView t=new TextView(this);t.setText(s);t.setTextColor(c);t.setTextSize(TypedValue.COMPLEX_UNIT_SP,size);
        t.setIncludeFontPadding(false);t.setLineSpacing(dp(2),1);t.setGravity(Gravity.CENTER_VERTICAL);
        if(bold)t.setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));
        if(bold)t.getPaint().setFakeBoldText(true);
        t.setBreakStrategy(Layout.BREAK_STRATEGY_SIMPLE);return t;
    }
    TextView label(String s){return text(s,14,MUTE,false);}
    TextView one(TextView t){t.setSingleLine();t.setEllipsize(TextUtils.TruncateAt.END);return t;}
    TextView badge(String s,int fg,int bg){TextView t=pad(text(s,12,fg,true),10,6);t.setGravity(Gravity.CENTER);t.setBackground(box(bg,16));return t;}
    ImageView icon(int id,int c){
        ImageView i=new ImageView(this);i.setImageResource(id);if(c!=0)i.setColorFilter(c);i.setScaleType(ImageView.ScaleType.FIT_CENTER);return i;
    }
    ImageView tile(int id,int c,int bg){ImageView v=pad(icon(id,c),10,10);v.setBackground(box(bg,13));return v;}
    ImageView action(int id,String label,Runnable fn){
        ImageView i=pad(icon(id,INK),12,12);i.setContentDescription(label);i.setTooltipText(label);i.setMinimumWidth(dp(48));i.setMinimumHeight(dp(48));return tap(i,fn);
    }
    LinearLayout btn(int id,String name,int bg,int fg,Runnable fn){
        LinearLayout v=pad(row(),12,13);v.setGravity(Gravity.CENTER);v.setMinimumHeight(dp(50));
        v.setBackground(bg==WHITE?border(WHITE,LINE,15):box(bg,15));
        if(id!=0){add(v,icon(id,fg),21,21);gap(v,8);}
        TextView t=text(name,15,fg,true);t.setGravity(Gravity.CENTER);add(v,t,WRAP,WRAP);
        v.setContentDescription(name);return tap(v,fn);
    }
    LinearLayout primary(int id,String s,Runnable fn){return btn(id,s,TEAL,WHITE,fn);}
    LinearLayout card(){LinearLayout l=col();l.setBackground(border(WHITE,LINE,19));l.setClipToOutline(true);return l;}
    LinearLayout pairText(String main,String sub){
        LinearLayout c=col();
        TextView t=text(main,16,INK,true);t.setMaxLines(2);t.setEllipsize(TextUtils.TruncateAt.END);
        item(c,t,0);if(sub!=null&&!sub.isEmpty()){TextView h=text(sub,13,MUTE,false);h.setMaxLines(3);h.setEllipsize(TextUtils.TruncateAt.END);item(c,h,5);}
        return c;
    }
    LinearLayout rowItem(int id,int fg,int bg,String main,String secondary,Runnable click){
        LinearLayout r=pad(row(),15,15);r.setMinimumHeight(dp(66));
        if(id!=0){add(r,tile(id,fg,bg),43,43);gap(r,13);}
        fill(r,pairText(main,secondary));
        if(click!=null){gap(r,7);add(r,icon(R.drawable.i_chevronright,SOFT),18,18);}
        return tap(r,click);
    }
    LinearLayout section(String title,String aux,Runnable fn){
        LinearLayout r=row();r.setMinimumHeight(dp(46));
        fill(r,text(title,18,INK,true));
        if(aux!=null){TextView link=pad(text(aux,14,TEAL,true),8,10,0,10);link.setMinHeight(dp(46));add(r,tap(link,fn),WRAP,WRAP);}
        return r;
    }
    LinearLayout empty(int id,String title,String caption){
        LinearLayout t=pad(col(),22,32);t.setGravity(Gravity.CENTER_HORIZONTAL);
        ImageView iv=pad(icon(id,TEAL),18,18);iv.setBackground(box(MINT,24));add(t,iv,74,74);
        TextView a=text(title,19,INK,true);a.setGravity(Gravity.CENTER);item(t,a,18);
        TextView b=text(caption,14,MUTE,false);b.setGravity(Gravity.CENTER);b.setLineSpacing(dp(5),1);item(t,b,9);
        return t;
    }
    ScrollView scroll(LinearLayout content){
        ScrollView s=new ScrollView(this);s.setVerticalScrollBarEnabled(false);s.setOverScrollMode(View.OVER_SCROLL_IF_CONTENT_SCROLLS);
        s.addView(content,new ScrollView.LayoutParams(MATCH,WRAP));return s;
    }
    EditText input(String hint,boolean password){
        EditText e=new EditText(this);e.setHint(hint);e.setHintTextColor(SOFT);e.setTextColor(INK);
        e.setTextSize(15);e.setSingleLine();e.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS|(password?InputType.TYPE_TEXT_VARIATION_PASSWORD:InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD));
        e.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);e.setTypeface(Typeface.DEFAULT);
        e.setBackground(border(BG,LINE,13));pad(e,14,12);e.setMinHeight(dp(52));return e;
    }
    void quiet(){View v=getCurrentFocus();if(v!=null)getSystemService(InputMethodManager.class).hideSoftInputFromWindow(v.getWindowToken(),0);}
    void note(String msg){if(!isFinishing()&&!isDestroyed())Toast.makeText(this,msg,Toast.LENGTH_LONG).show();}
    void confirm(String title,String body,String ok,Runnable yes){
        new AlertDialog.Builder(this).setTitle(title).setMessage(body).setPositiveButton(ok,(d,w)->yes.run()).setNegativeButton("取消",null).show();
    }
    final class Sheet extends Dialog {
        final LinearLayout body;
        final LinearLayout heading;
        Sheet(String title){
            super(Ui.this,android.R.style.Theme_Material_Light_Dialog_NoActionBar);
            LinearLayout wrap=col();GradientDrawable shape=box(WHITE,24);
            float r=dp(24);shape.setCornerRadii(new float[]{r,r,r,r,0,0,0,0});wrap.setBackground(shape);
            View grip=new View(Ui.this);grip.setBackground(box(0xffcfdbd7,2));
            LinearLayout.LayoutParams handle=new LinearLayout.LayoutParams(dp(38),dp(4));handle.gravity=Gravity.CENTER_HORIZONTAL;handle.topMargin=dp(9);wrap.addView(grip,handle);
            heading=pad(row(),20,4,8,1);
            TextView caption=text(title,20,INK,true);caption.setMaxLines(2);caption.setEllipsize(TextUtils.TruncateAt.END);
            fill(heading,caption);add(heading,action(R.drawable.i_x,"关闭",this::dismiss),48,48);item(wrap,heading,4);
            View.OnTouchListener drag=new View.OnTouchListener(){
                float start;
                public boolean onTouch(View view, MotionEvent event){
                    switch(event.getActionMasked()){
                        case MotionEvent.ACTION_DOWN:
                            wrap.animate().cancel();start=event.getRawY()-wrap.getTranslationY();return true;
                        case MotionEvent.ACTION_MOVE:
                            wrap.setTranslationY(Math.max(0,event.getRawY()-start));return true;
                        case MotionEvent.ACTION_UP:
                            if(wrap.getTranslationY()>Math.min(dp(78),wrap.getHeight()*.30f)){cancel();return true;}
                            if(wrap.getTranslationY()<dp(4))view.performClick();
                        case MotionEvent.ACTION_CANCEL:
                            wrap.animate().translationY(0).setDuration(135).start();return true;
                        default:return true;
                    }
                }
            };
            grip.setOnTouchListener(drag);heading.setOnTouchListener(drag);
            body=pad(col(),20,6,20,24);ScrollView inner=scroll(body);
            wrap.addView(inner,new LinearLayout.LayoutParams(MATCH,WRAP));
            setContentView(wrap);setCanceledOnTouchOutside(true);
            Window w=getWindow();w.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));w.setGravity(Gravity.BOTTOM);w.setDimAmount(.36f);
            w.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
            w.setNavigationBarColor(WHITE);
        }
        @Override public void show(){
            if(Ui.this.isFinishing()||Ui.this.isDestroyed())return;
            super.show();getWindow().setLayout(Math.min(getResources().getDisplayMetrics().widthPixels,dp(550)),WRAP);
        }
        void choice(int id,String label,int color,Runnable fn){
            LinearLayout row=pad(row(),6,12);row.setMinimumHeight(dp(55));
            add(row,icon(id,color),22,22);gap(row,15);fill(row,text(label,16,color,false));
            item(body,tap(row,()->{dismiss();fn.run();}),0);
        }
    }
    void edge(View v,boolean dark){
        Window w=getWindow();
        if(Build.VERSION.SDK_INT>=30)w.setDecorFitsSystemWindows(false);
        else w.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE|View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN|View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION|
            (dark?0:View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|(Build.VERSION.SDK_INT>=27?View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR:0)));
        w.setStatusBarColor(Color.TRANSPARENT);
        w.setNavigationBarColor(Build.VERSION.SDK_INT==26?0xff1d3832:Color.TRANSPARENT);
        if(Build.VERSION.SDK_INT>=29)w.setNavigationBarContrastEnforced(false);
        v.setOnApplyWindowInsetsListener((view,ins)->{
            int l,t,r,b;
            if(Build.VERSION.SDK_INT>=30){
                Insets si=ins.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());
                l=si.left;t=si.top;r=si.right;b=si.bottom;
            }else{
                l=ins.getSystemWindowInsetLeft();t=ins.getSystemWindowInsetTop();r=ins.getSystemWindowInsetRight();b=ins.getSystemWindowInsetBottom();
            }
            view.setPadding(l,t,r,b);return ins;
        });
        v.requestApplyInsets();
    }
}
