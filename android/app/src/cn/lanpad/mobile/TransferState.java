package cn.lanpad.mobile;

/**
 * One queue ticket per attempt. A canceled waiting item can be retried before
 * its old executor callback runs. Only the new ticket may start the transfer.
 */
class TransferState {
    static final int NEW=-1,WAIT=0,ACTIVE=1,DONE=2,FAILED=3,CANCELED=4;
    private long ticket;
    private String reason;
    volatile int status=NEW;
    volatile String detail="";
    volatile boolean canceled;

    final boolean pending(){int s=status;return s==WAIT||s==ACTIVE;}

    final synchronized long queue(){
        if(pending()||status==DONE)return 0;
        canceled=false;
        reason="已取消";
        detail="等待传输";
        status=WAIT;
        return ++ticket;
    }

    final synchronized boolean begin(long attempt,String label){
        if(ticket!=attempt||status!=WAIT||canceled)return false;
        detail=label;
        status=ACTIVE;
        return true;
    }

    final synchronized boolean requestCancel(String message){
        if(!pending()||canceled)return false;
        reason=message;
        canceled=true;
        if(status==WAIT){detail=message;status=CANCELED;}
        return true;
    }

    final synchronized void succeeded(String message){
        // An acknowledged commit takes precedence over a late cancellation.
        detail=message;
        status=DONE;
    }

    final synchronized void failed(String message,boolean closed){
        failed(message,closed,"");
    }

    final synchronized void failed(String message,boolean closed,String suffix){
        detail=(canceled?reason:closed?"连接已断开，传输已取消":message)+suffix;
        status=canceled||closed?CANCELED:FAILED;
    }
}
