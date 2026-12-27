package cn.lanpad.mobile;

import java.util.*;

/** Immutable directory snapshot. Build and sort it on an I/O worker; search it on the UI thread. */
final class DirectoryIndex {
    static final int NAME=0, MODIFIED=1, SIZE=2;
    static final DirectoryIndex EMPTY=new DirectoryIndex(Collections.emptyList(),NAME);

    static final class Entry {
        final String name,searchKey;
        final boolean dir;
        final long bytes,time;
        final int kind;

        Entry(String name,boolean dir,long bytes,long time){
            this.name=name;
            this.dir=dir;
            this.bytes=bytes;
            this.time=time;
            searchKey=name.toLowerCase(Locale.ROOT);
            kind=dir?FileInfo.NONE:FileInfo.kind(name);
        }

        boolean sameFile(Entry previous){
            return !dir&&!previous.dir&&name.equals(previous.name)
                &&bytes==previous.bytes&&time==previous.time;
        }
    }

    final int order;
    final List<Entry> rows;

    DirectoryIndex(List<Entry> entries,int order){
        this.order=order;
        ArrayList<Entry> sorted=new ArrayList<>(entries);
        sorted.sort((x,y)->{
            if(x.dir!=y.dir)return x.dir?-1:1;
            if(order==MODIFIED&&x.time!=y.time)return Long.compare(y.time,x.time);
            if(order==SIZE&&x.bytes!=y.bytes)return Long.compare(y.bytes,x.bytes);
            return x.name.compareToIgnoreCase(y.name);
        });
        rows=Collections.unmodifiableList(sorted);
    }

    List<Entry> find(String query){
        if(query.isEmpty())return rows;
        String key=query.toLowerCase(Locale.ROOT);
        List<Entry> matches=new ArrayList<>();
        for(Entry row:rows)if(row.searchKey.contains(key))matches.add(row);
        return matches;
    }

    /** Avoid silently dropping multi-selection on a live refresh or selecting a changed file. */
    int reconcile(Set<Entry> marked){
        if(marked.isEmpty())return 0;
        Map<String,Entry> selected=new LinkedHashMap<>();
        for(Entry item:marked)selected.put(item.name,item);
        Map<String,Entry> current=new HashMap<>();
        for(Entry row:rows){
            Entry prior=selected.get(row.name);
            if(prior!=null&&row.sameFile(prior))current.put(row.name,row);
        }
        int before=marked.size();
        marked.clear();
        for(String name:selected.keySet()){
            Entry item=current.get(name);
            if(item!=null)marked.add(item);
        }
        return before-marked.size();
    }
}
