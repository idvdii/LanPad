package cn.lanpad.mobile;

import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

/** Filename/size handling shared by the file list, uploads and previews. */
final class FileInfo {
    static final int NONE=0, IMAGE=1, VIDEO=2, AUDIO=3, TEXT=4, OFFICE=5, PDF=6;
    private static final Map<String,Integer> FORMATS = new HashMap<>();
    static {
        register(IMAGE, "png jpg jpeg gif webp bmp avif heif heic");
        register(VIDEO, "mp4 m4v mov webm ogv mkv 3gp avi ts m2ts mpg mpeg");
        register(AUDIO, "mp3 m4a ogg flac wav aac opus");
        register(PDF, "pdf");
        register(OFFICE, "doc docx dotx docm rtf odt wps ppt pptx pps ppsx potx pptm odp dps xls xlsx xlsm ods et");
        register(TEXT, "txt text md markdown mdown log ini conf csv tsv json jsonl xml yaml yml toml srt vtt htm html css js jsx mjs cjs tsx vue py java kt go rs sql sh c cc cpp h hpp cs php rb bat ps1 properties gradle tex lua svg");
    }

    private static void register(int kind,String extensions){
        for(String ext:extensions.split(" "))FORMATS.put(ext,kind);
    }

    static int kind(String name){
        int dot=name.lastIndexOf('.');
        if(dot<0)return NONE;
        Integer type=FORMATS.get(name.substring(dot+1).toLowerCase(Locale.ROOT));
        return type==null?NONE:type;
    }

    private static final Pattern INVALID=Pattern.compile("[\\x00-\\x1f<>:\"/\\\\|?*\\u202a-\\u202e\\u2066-\\u2069]");
    private static final Pattern RESERVED=Pattern.compile("(?i)^(con|prn|aux|nul|com[0-9]|lpt[0-9])([.].*)?$");

    static String clean(String s){
        String n=s==null?"":INVALID.matcher(s).replaceAll("_").trim();
        n=n.replaceAll("^[.]+|[. ]+$","");
        if(RESERVED.matcher(n).matches())n="_"+n;
        // Android providers and desktop filesystems use different filename units.
        // Preserve a short suffix and never split surrogate pairs when truncating.
        if(n.length()>255||n.getBytes(StandardCharsets.UTF_8).length>255){
            int dot=n.lastIndexOf('.');
            String ext=dot>0&&n.length()-dot<=24?n.substring(dot):"";
            int budget=255-ext.getBytes(StandardCharsets.UTF_8).length,end=0;
            while(end<n.length()-ext.length()){
                int cp=n.codePointAt(end);
                budget-=cp<0x80?1:cp<0x800?2:cp<0x10000?3:4;
                if(budget<0)break;
                end+=Character.charCount(cp);
            }
            n=n.substring(0,end).replaceAll("[. ]+$","")+ext;
        }
        return n.isEmpty()?"文件-"+System.currentTimeMillis():n;
    }

    static String size(long n){
        if(n<0)return "大小未知";
        if(n<1024)return n+" B";
        String[] units={"KiB","MiB","GiB","TiB"};
        int idx=0;
        double v=n/1024d;
        while(v>=1024&&idx<units.length-1){idx++;v/=1024;}
        return String.format(Locale.US,v>=100?"%.0f %s":"%.1f %s",v,units[idx]);
    }

    private FileInfo(){}
}
