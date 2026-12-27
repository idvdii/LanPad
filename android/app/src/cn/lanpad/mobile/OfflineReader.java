package cn.lanpad.mobile;

import android.graphics.*;
import android.graphics.drawable.BitmapDrawable;
import android.text.*;
import android.text.style.*;
import android.util.Xml;
import android.view.*;
import android.widget.*;
import org.xmlpull.v1.XmlPullParser;
import java.io.*;
import java.nio.ByteBuffer;
import java.nio.charset.*;
import java.util.*;
import java.util.zip.*;
import static cn.lanpad.mobile.Ui.*;

/** A small, local-only reader for devices without a functioning system WebView. */
final class OfflineReader {
    static final int MAX_TEXT=800000, MAX_PART=8*1048576, MAX_TOTAL=20*1048576;
    final List<CharSequence> pages=new ArrayList<>();
    final List<String> names=new ArrayList<>();
    final MainActivity a;
    int pos,events,left=MAX_TOTAL,pixels=2400000,characters=MAX_TEXT;
    ZipFile zip;
    OfflineReader(MainActivity activity){a=activity;}
    static byte[] read(InputStream source,int max)throws Exception{
        try(InputStream stream=source;ByteArrayOutputStream data=new ByteArrayOutputStream()){
            byte[] block=new byte[16384];int n;
            while((n=stream.read(block))!=-1){
                if(Thread.currentThread().isInterrupted())throw new InterruptedIOException();
                Lan.require(data.size()+n<=max,"文件内容较多，请保存原件后查看");data.write(block,0,n);
            }
            return data.toByteArray();
        }
    }
    byte[] part(String path,int max)throws Exception{
        ZipEntry e=zip.getEntry(path);
        if(e==null)return null;
        int cap=Math.min(left,max);
        Lan.require(e.getSize()>=0&&e.getSize()<=cap,"内容超出简版预览限制，请保存原件后查看");
        byte[] b=read(zip.getInputStream(e),cap);left-=b.length;return b;
    }
    interface Event {void tag(XmlPullParser p,boolean start,String name)throws Exception;}
    void scan(String path,Event handler)throws Exception{
        byte[] b=part(path,MAX_PART);if(b==null)return;
        String xml=new String(b,StandardCharsets.UTF_8);
        Lan.require(!xml.contains("<!DOCTYPE")&&!xml.contains("<!ENTITY")&&xml.indexOf(0)<0,"此文档不支持简版预览");
        XmlPullParser p=Xml.newPullParser();
        p.setFeature(XmlPullParser.FEATURE_PROCESS_NAMESPACES,true);
        p.setInput(new StringReader(xml));
        while(true){
            int what=p.next();
            if(Thread.currentThread().isInterrupted())throw new InterruptedIOException();
            if(what==XmlPullParser.END_DOCUMENT)break;
            Lan.require(++events<350000&&p.getDepth()<110,"文档内容复杂，请保存原件后查看");
            if(what==XmlPullParser.START_TAG||what==XmlPullParser.END_TAG)handler.tag(p,what==XmlPullParser.START_TAG,p.getName());
        }
    }
    static String attr(XmlPullParser p,String key){
        String result="";
        for(int i=0;i<p.getAttributeCount();i++)if(p.getAttributeName(i).equals(key)){
            result=p.getAttributeValue(i);
            if(p.getAttributeNamespace(i).endsWith("/relationships"))return result;
        }
        return result;
    }
    static String sibling(String parent,String tail){
        if(tail.isEmpty()||tail.indexOf(':')>=0||tail.indexOf('\\')>=0||tail.startsWith("//"))return "";
        String src=tail.startsWith("/")?tail:parent.substring(0,parent.lastIndexOf('/')+1)+tail;
        List<String> parts=new ArrayList<>();
        for(String item:src.split("/")){
            if(item.isEmpty()||item.equals("."))continue;
            if(item.equals("..")){if(parts.isEmpty())return "";parts.remove(parts.size()-1);}
            else parts.add(item);
        }
        return String.join("/",parts);
    }
    Map<String,String> links(String path)throws Exception{
        int k=path.lastIndexOf('/')+1;
        Map<String,String> names=new HashMap<>();
        scan(path.substring(0,k)+"_rels/"+path.substring(k)+".rels",(p,on,t)->{
            if(on&&t.equals("Relationship")&&!"External".equalsIgnoreCase(attr(p,"TargetMode")))names.put(attr(p,"Id"),sibling(path,attr(p,"Target")));
        });
        return names;
    }
    static void style(SpannableStringBuilder s,int start,float size){
        if(start>=s.length())return;
        s.setSpan(new StyleSpan(Typeface.BOLD),start,s.length(),Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        if(size!=1)s.setSpan(new RelativeSizeSpan(size),start,s.length(),Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
    }
    void append(SpannableStringBuilder text,String value)throws Exception{
        characters-=value.length();Lan.require(characters>=0,"简版预览内容较多，请保存原件后查看");
        text.append(value);
    }
    void image(SpannableStringBuilder text,String path)throws Exception{
        if(path==null||!path.matches("(?i)(word|ppt)/media/[^/]+\\.(jpe?g|png|webp|gif|bmp)")||pixels<50000)return;
        ZipEntry e=zip.getEntry(path);
        if(e==null||e.getSize()>Math.min(left,4*1048576))return;
        byte[] b=part(path,4*1048576);if(b==null)return;
        BitmapFactory.Options options=new BitmapFactory.Options();options.inJustDecodeBounds=true;
        BitmapFactory.decodeByteArray(b,0,b.length,options);
        if(options.outWidth<1||options.outHeight<1)return;
        int rate=1;
        while((long)(options.outWidth/rate)*(options.outHeight/rate)>Math.min(pixels,600000)||Math.max(options.outWidth,options.outHeight)/rate>1800)rate*=2;
        options.inJustDecodeBounds=false;options.inSampleSize=rate;
        Bitmap bmp=BitmapFactory.decodeByteArray(b,0,b.length,options);if(bmp==null)return;
        pixels-=bmp.getWidth()*bmp.getHeight();
        int width=Math.max(1,Math.min(a.getResources().getDisplayMetrics().widthPixels-a.dp(44),a.dp(480)));
        float scale=Math.min(Math.min(width/(float)bmp.getWidth(),a.dp(360)/(float)bmp.getHeight()),a.getResources().getDisplayMetrics().density);
        BitmapDrawable draw=new BitmapDrawable(a.getResources(),bmp);
        draw.setBounds(0,0,Math.max(1,Math.round(bmp.getWidth()*scale)),Math.max(1,Math.round(bmp.getHeight()*scale)));
        if(text.length()>0&&text.charAt(text.length()-1)!='\n')append(text,"\n");
        int start=text.length();append(text,"\uFFFC");
        text.setSpan(new ImageSpan(draw,ImageSpan.ALIGN_BOTTOM),start,start+1,Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
    }
    void document(String path,String label,boolean slide)throws Exception{
        Map<String,String> media=links(path);
        SpannableStringBuilder s=new SpannableStringBuilder();
        int[] paragraph={0},row={0},cell={0},run={0};boolean[] heading={false},bold={false};
        scan(path,(p,open,t)->{
            if(open){
                if(t.equals("p")){paragraph[0]=s.length();heading[0]=slide&&s.length()==0;}
                else if(t.equals("tr"))row[0]=0;
                else if(t.equals("tc")){cell[0]++;if(row[0]++>0)append(s,"   │   ");}
                else if(t.equals("r")){run[0]=s.length();bold[0]=false;}
                else if(t.equals("b"))bold[0]=!attr(p,"val").equals("0");
                else if(t.equals("pStyle"))heading[0]=attr(p,"val").matches("(?i)(heading[1-6]|title|标题[1-6]?)");
                else if(t.equals("t"))append(s,p.nextText());
                else if(t.equals("tab"))append(s,"  ");
                else if(t.equals("br"))append(s,"\n");
                else if(t.equals("blip"))image(s,media.get(attr(p,"embed")));
                return;
            }
            if(t.equals("r")&&bold[0])style(s,run[0],1);
            if(t.equals("tc"))cell[0]=Math.max(0,cell[0]-1);
            if(t.equals("tr"))append(s,"\n");
            if(t.equals("p")){
                if(heading[0])style(s,paragraph[0],1.26f);
                if(cell[0]==0)append(s,"\n");
            }
        });
        add(label,s);
    }
    void add(String title,CharSequence text)throws Exception{
        if(text.length()==0)text="（本页没有可显示的内容）";
        for(int start=0;start<text.length();){
            Lan.require(pages.size()<180,"页数过多，请保存原件后查看");
            int end=TextPages.end(text,start);
            names.add(title);
            pages.add(start==0&&end==text.length()?text:text.subSequence(start,end));
            start=end;
        }
    }
    void slides()throws Exception{
        String book="ppt/presentation.xml";Map<String,String> links=links(book);
        List<String> order=new ArrayList<>();
        scan(book,(p,on,t)->{
            if(on&&t.equals("sldId")){
                String path=links.get(attr(p,"id"));
                if(path!=null&&path.matches("ppt/slides/slide[0-9]+\\.xml"))order.add(path);
            }
        });
        for(String path:order)document(path,"幻灯片",true);
    }
    void sheets()throws Exception{
        List<String> values=new ArrayList<>(),titles=new ArrayList<>(),paths=new ArrayList<>();
        String source="xl/workbook.xml";Map<String,String> links=links(source);
        StringBuilder current=new StringBuilder();
        scan("xl/sharedStrings.xml",(p,on,t)->{
            if(t.equals("si")&&on)current.setLength(0);
            else if(t.equals("t")&&on)current.append(p.nextText());
            else if(t.equals("si")){Lan.require(values.size()<50000,"工作表内容过多");values.add(current.toString());}
        });
        scan(source,(p,on,t)->{
            if(on&&t.equals("sheet")&&!"hidden".equalsIgnoreCase(attr(p,"state"))&&!"veryHidden".equalsIgnoreCase(attr(p,"state"))){
                String path=links.get(attr(p,"id"));
                if(path!=null&&path.matches("xl/worksheets/[^/]+\\.xml")){paths.add(path);titles.add(attr(p,"name"));}
            }
        });
        for(int i=0;i<paths.size();i++){
            SpannableStringBuilder s=new SpannableStringBuilder();
            String[] type={""};int[] col={0},row={0};
            scan(paths.get(i),(p,on,t)->{
                if(on&&t.equals("row")){col[0]=0;row[0]++;}
                if(on&&t.equals("c")){
                    type[0]=attr(p,"t");
                    String key=attr(p,"r");int index=0;
                    for(int k=0;k<key.length()&&k<3&&key.charAt(k)>='A'&&key.charAt(k)<='Z';k++)index=index*26+key.charAt(k)-64;
                    int count=Math.max(1,Math.min(32,index-col[0]));
                    for(int k=0;k<count;k++)if(col[0]++>0)append(s,"    │    ");
                }
                if(on&&(t.equals("v")||t.equals("t"))){
                    String val=p.nextText();
                    if("s".equals(type[0])){
                        try{val=values.get(Integer.parseInt(val));}catch(RuntimeException ignored){val="";}
                    }else if("b".equals(type[0]))val="1".equals(val)?"TRUE":"FALSE";
                    append(s,val);
                }else if(!on&&t.equals("row")){if(row[0]==1)style(s,0,1);append(s,"\n");}
            });
            add(titles.get(i),s);
        }
    }
    void plain(File file,String name)throws Exception{
        byte[] b=read(new FileInputStream(file),MAX_TEXT*2);
        String str;
        if(b.length>1&&((b[0]==-1&&b[1]==-2)||(b[0]==-2&&b[1]==-1)))str=new String(b,"UTF-16");
        else try{str=StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(b)).toString();}
        catch(CharacterCodingException e){str=new String(b,"GB18030");}
        if(str.startsWith("\uFEFF"))str=str.substring(1);
        if(name.matches("(?i).*\\.(md|markdown|mdown)")&&str.length()<150000){
            SpannableStringBuilder s=new SpannableStringBuilder();
            int count=0;
            for(String line:str.replace("\r\n","\n").replace('\r','\n').split("\n",-1)){
                if(++count>5000){add("Markdown 原文",str);return;}
                int n=0;while(n<line.length()&&line.charAt(n)=='#'&&n<6)n++;
                boolean heading=n>0&&n<line.length()&&line.charAt(n)==' ';
                if(heading)line=line.substring(n+1);
                else if(line.startsWith("- [ ] "))line="☐ "+line.substring(6);
                else if(line.startsWith("- [x] ")||line.startsWith("- [X] "))line="☑ "+line.substring(6);
                else if(line.startsWith("- "))line="• "+line.substring(2);
                int start=s.length();
                if(line.startsWith("**")&&line.endsWith("**")&&line.length()>4){line=line.substring(2,line.length()-2);heading=true;}
                append(s,line);
                if(heading)style(s,start,n==1?1.5f:n==2?1.25f:1f);
                append(s,"\n");
            }
            add("Markdown",s);
        }else add("文本",str.isEmpty()?"（空文件）":str);
    }
    void load(File f,Preview.Item entry)throws Exception{
        if(entry.kind==Preview.TEXT){plain(f,entry.name);return;}
        try(ZipFile archive=new ZipFile(f)){
            zip=archive;Lan.require(zip.size()<4800,"文档内容较多，请保存原件后查看");
            if(zip.getEntry("word/document.xml")!=null)document("word/document.xml","Word",false);
            else if(zip.getEntry("ppt/presentation.xml")!=null)slides();
            else if(zip.getEntry("xl/workbook.xml")!=null)sheets();
        }finally{zip=null;}
        Lan.require(!pages.isEmpty(),"此格式需要系统 WebView，请更新后重试或保存原件。");
    }
    View makeView(){
        LinearLayout body=a.col(),bar=a.pad(a.row(),8,2);
        body.setBackgroundColor(WHITE);bar.setBackgroundColor(BG);a.item(body,bar,0);
        TextView prev=a.pad(a.text("上一页",14,TEAL,true),10,10),next=a.pad(a.text("下一页",14,TEAL,true),10,10);
        TextView heading=a.one(a.text("",14,TEAL,true));heading.setGravity(Gravity.CENTER);
        boolean multiple=pages.size()>1;
        if(multiple)a.add(bar,prev,WRAP,48);
        a.fill(bar,heading);
        if(multiple)a.add(bar,next,WRAP,48);
        if(!multiple)bar.setMinimumHeight(a.dp(44));
        a.line(body,0);ScrollView scroll=a.fill(body,new ScrollView(a));
        TextView t=a.pad(a.text("",17,INK,false),18,20);t.setTextIsSelectable(true);t.setLineSpacing(a.dp(7),1.04f);
        scroll.addView(t,new ScrollView.LayoutParams(MATCH,WRAP));
        Runnable show=()->{
            heading.setText(names.get(pos)+(multiple?"  "+(pos+1)+" / "+pages.size():"")+"  ·  简版预览");
            prev.setEnabled(pos>0);prev.setAlpha(pos>0?1:.35f);next.setEnabled(pos+1<pages.size());next.setAlpha(pos+1<pages.size()?1:.35f);
            t.setText(pages.get(pos));scroll.scrollTo(0,0);
        };
        a.tap(prev,()->{if(pos>0){pos--;show.run();}});
        a.tap(next,()->{if(pos+1<pages.size()){pos++;show.run();}});
        show.run();return body;
    }
}
