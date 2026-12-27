package cn.lanpad.mobile;

import java.io.IOException;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Single inclusive file ranges used on both sides of an Android connection. */
final class ByteRange {
    private static final Pattern REQUEST=Pattern.compile("bytes=(\\d*)-(\\d*)",Pattern.CASE_INSENSITIVE);
    final long start,end,total;

    private ByteRange(long start,long end,long total){
        this.start=start;this.end=end;this.total=total;
    }
    long size(){return end-start+1;}
    String contentRange(){return "bytes "+start+"-"+end+"/"+total;}

    static ByteRange parse(String header,long total){
        if(total<0)return null;
        if(header==null)return new ByteRange(0,total-1,total);
        if(total==0)return null;
        Matcher m=REQUEST.matcher(header);
        if(!m.matches())return null;
        try{
            String left=m.group(1),right=m.group(2);
            long start=left.isEmpty()?Math.max(0,total-Long.parseLong(right)):Long.parseLong(left);
            long end=left.isEmpty()||right.isEmpty()?total-1:Math.min(total-1,Long.parseLong(right));
            return start<=end?new ByteRange(start,end,total):null;
        }catch(NumberFormatException invalid){return null;}
    }

    static ByteRange verify(String header,long start,long end,long expected,long length)throws IOException{
        int sep=header==null?-1:header.lastIndexOf('/');
        if(sep<=0)throw new IOException("Missing Content-Range");
        long total;
        try{total=Long.parseLong(header.substring(sep+1));}
        catch(NumberFormatException error){throw new IOException("Invalid media size",error);}
        if(total<=0||start<0||start>=total||start>end||(expected>=0&&total!=expected))
            throw new IOException("Media changed");
        ByteRange range=new ByteRange(start,Math.min(end,total-1),total);
        if(!header.equals(range.contentRange())||length!=range.size())
            throw new IOException("Unexpected media range");
        return range;
    }
}
