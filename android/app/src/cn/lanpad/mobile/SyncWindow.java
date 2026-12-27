package cn.lanpad.mobile;

/** A new window belongs to each WebSocket. It must never acknowledge a previous one. */
final class SyncWindow {
    static final int MAX_MESSAGE=12*1024*1024;
    static final int MAX_BUFFERED=16*1024*1024;
    static final int MAX_BASE64=((MAX_MESSAGE+2)/3)*4;
    private int buffered;
    private int sent;
    private volatile boolean blocked;
    private boolean initial;

    // Called on the socket thread before allocating a base64 string.
    synchronized boolean reserve(int bytes){
        if(blocked||bytes<3||bytes>MAX_MESSAGE||bytes>MAX_BUFFERED-buffered)return false;
        buffered+=bytes;return true;
    }
    synchronized void release(int bytes){buffered=Math.max(0,buffered-bytes);}
    void block(){blocked=true;}
    boolean blocked(){return blocked;}
    void receivedInitial(){initial=true;}
    boolean canSend(){return initial&&!blocked;}
    void sent(){sent++;}
    boolean acknowledges(String value){
        return canSend()&&sent>0&&("saved"+sent).equals(value);
    }
    static boolean filesOnly(boolean allowed,boolean loaded,boolean blocked){
        return !allowed||!loaded||blocked;
    }
}
