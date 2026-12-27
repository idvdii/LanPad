package cn.lanpad.mobile;

/** Keep the phone fallback reader's individual text layouts small. */
final class TextPages {
    static final int MAX=32000;

    // Prefer a nearby newline. If there is none, preserve a whole Unicode
    // code point at the boundary, including a split UTF-16 surrogate pair.
    static int end(CharSequence text,int start){
        int stop=Math.min(text.length(),start+MAX);
        if(stop==text.length())return stop;
        for(int i=stop-1;i>=stop-2048;i--)if(text.charAt(i)=='\n')return i+1;
        if(Character.isHighSurrogate(text.charAt(stop-1))&&Character.isLowSurrogate(text.charAt(stop)))return stop-1;
        if(text.charAt(stop-1)=='\r'&&text.charAt(stop)=='\n')return stop-1;
        return stop;
    }
    private TextPages(){}
}
