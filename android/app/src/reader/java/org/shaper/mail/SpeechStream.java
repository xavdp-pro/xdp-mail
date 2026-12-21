package org.shaper.mail;

import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;

/** One inference worker, one audio sink and at most two waiting PCM segments. */
final class SpeechStream {
    interface Sink { void write(float[] audio) throws Exception; }
    interface Synth { void render(String text, Sink sink) throws Exception; }
    interface Gate { void check() throws InterruptedException; }

    private static boolean boundary(int cp) {
        return Character.isWhitespace(cp) || Character.isSpaceChar(cp);
    }

    // Prefer a clause boundary and keep short sentences intact. Never bisect a surrogate pair.
    static int next(String text, int start, int limitChars) {
        int limit=Math.min(text.length(),start+limitChars);
        int word=-1, clause=-1;
        for(int i=start+1;i<=limit;i++){
            if(i==text.length())return i;
            char prev=text.charAt(i-1);
            if(prev=='\n'||prev=='\r')return i;
            if(!boundary(text.charAt(i)))continue;
            if(".!?…".indexOf(prev)>=0)return i;
            if(",;:–—".indexOf(prev)>=0 && i-start>=12)clause=i;
            word=i;
        }
        if(clause>start)return clause;
        if(word>start)return word;
        return Character.isHighSurrogate(text.charAt(limit-1))?limit-1:limit;
    }

    private static void checkResult(FutureTask<Void> task) throws Exception {
        try{task.get();}
        catch(ExecutionException e){
            if(e.getCause() instanceof Exception)throw (Exception)e.getCause();
            throw e;
        }
    }

    static void run(String text, Synth synth, Sink sink, Gate gate) throws Exception {
        ArrayBlockingQueue<float[]> queue=new ArrayBlockingQueue<>(2);
        float[] end=new float[0];
        FutureTask<Void> output=new FutureTask<>(()->{
            while(true){
                float[] pcm=queue.take();
                if(pcm==end)return null;
                gate.check();
                sink.write(pcm);
            }
        });
        Thread thread=new Thread(output,"Mail speech playback");
        thread.start();
        try{
            Sink enqueue=pcm->{
                while(true){
                    gate.check();
                    if(output.isDone()){checkResult(output);throw new InterruptedException();}
                    if(queue.offer(pcm,40,TimeUnit.MILLISECONDS))return;
                }
            };
            int limit=36;
            for(int i=0;i<text.length();){
                while(i<text.length() && boundary(text.charAt(i)))i++;
                if(i==text.length())break;
                gate.check();
                if(output.isDone())checkResult(output);
                int to=next(text,i,limit);
                synth.render(text.substring(i,to),enqueue);
                limit=to-i<20?28:(to-i<34?52:96);
                i=to;
            }
            enqueue.write(end);
            checkResult(output);
        }finally{
            output.cancel(true);
            thread.interrupt();
            thread.join();
        }
    }
}
