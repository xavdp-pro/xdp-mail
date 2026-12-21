package org.shaper.mail;

import android.app.ActivityManager;
import android.content.Context;
import android.media.*;
import android.net.*;
import android.os.*;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.*;
import java.net.*;
import java.util.concurrent.*;

@CapacitorPlugin(name="ReadAloud")
public final class ReadAloudPlugin extends Plugin {
    private static final String BASE="https://huggingface.co/rhasspy/piper-voices/resolve/";
    private static final String ORIGINAL="f5a6e9094787fd865d65cb024472f977f9c542b5/";
    private enum Voice {
        FR("fr_FR-siwis-medium",63201294,"641d1ab097da2b81128c076810edb052b385decc8be3381814802a64a73baf99",ORIGINAL+"fr/fr_FR/siwis/medium/"),
        EN("en_US-ljspeech-medium",63531379,"6f52a751e2349abe7a76735eb09dc1875298c77ea2342ffd2fef79ff81b87f22","496a42ec36e99a5b544de784a102fbbb35b9967d/en/en_US/ljspeech/medium/"),
        ES("es_ES-sharvard-medium",76733615,"40febfb1679c69a4505ff311dc136e121e3419a13a290ef264fdf43ddedd0fb1",ORIGINAL+"es/es_ES/sharvard/medium/");
        final String name, hash, path;
        final long size;
        Voice(String n,long s,String h,String p){name=n;size=s;hash=h;path=p;}
        static Voice from(PluginCall c){
            switch(c.getString("language","")){
                case "fr":return FR; case "en":return EN; case "es":return ES;
                default:throw new IllegalArgumentException();
            }
        }
    }
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private final ModelTransfer.Checks checks=new ModelTransfer.Checks();
    private volatile ModelTransfer.Cancellation download;
    private volatile boolean foreground;
    private volatile Playback current;
    private File file(Voice v){return new File(getContext().getFilesDir(),v.name+".onnx");}

    private boolean memory(){
        ActivityManager.MemoryInfo m=new ActivityManager.MemoryInfo();
        getContext().getSystemService(ActivityManager.class).getMemoryInfo(m);
        return !m.lowMemory && m.availMem-m.threshold>=500_000_000L;
    }
    private boolean verified(Voice v) throws Exception {
        File f=file(v);
        return "verified".equals(checks.status(f,v.size)) || (f.length()==v.size && checks.check(f,v.size,v.hash));
    }
    @PluginMethod public void status(PluginCall call){
        worker.execute(()->{
            try{
                Voice v=Voice.from(call);
                JSObject state=new JSObject();
                state.put("ready",verified(v));
                state.put("memory",memory());
                state.put("bytes",v.size);
                call.resolve(state);
            }catch(Exception e){call.reject("voice");}
        });
    }
    @PluginMethod public void remove(PluginCall call){
        worker.execute(()->{
            try{
                File f=file(Voice.from(call));
                for(File item:new File[]{f,new File(f+".part")})if(item.exists()&&!item.delete())throw new IOException();
                checks.forget(f);
                call.resolve();
            }catch(Exception e){call.reject("voice");}
        });
    }
    @PluginMethod public synchronized void install(PluginCall call){
        if(download!=null || current!=null){call.reject("busy");return;}
        ModelTransfer.Cancellation token=new ModelTransfer.Cancellation();
        download=token;
        worker.execute(()->{
            String error=null;
            try{
                Voice v=Voice.from(call);
                ConnectivityManager cm=getContext().getSystemService(ConnectivityManager.class);
                Network route=cm.getActiveNetwork();
                if(route==null || cm.isActiveNetworkMetered())throw new IOException();
                ModelTransfer transfer=new ModelTransfer(url->(HttpURLConnection)route.openConnection(url),()->{
                    if(!route.equals(cm.getActiveNetwork())||cm.isActiveNetworkMetered())throw new IOException();
                });
                File target=file(v);
                if(!transfer.install(new URL(BASE+v.path+v.name+".onnx"),new File(target+".part"),target,
                        v.size,v.hash,token,(bytes,speed)->{}))throw new IOException();
                checks.installed(target);
            }catch(Exception e){error="download";}
            finally{download=null;}
            if(error==null)call.resolve();else call.reject(error);
        });
    }
    @PluginMethod public void cancelDownload(PluginCall call){
        ModelTransfer.Cancellation token=download;
        if(token!=null)token.request();
        call.resolve();
    }

    private static final AudioAttributes ATTR=new AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
    private final class Playback {
        final String id;
        final AudioManager audio=getContext().getSystemService(AudioManager.class);
        final AudioFocusRequest focus=new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(ATTR).setWillPauseWhenDucked(true)
            .setOnAudioFocusChangeListener(change->{if(change<0)stop();}, new Handler(Looper.getMainLooper())).build();
        AudioTrack track;
        boolean paused, stopped;
        long samples;
        Playback(String session){id=session;}
        synchronized void stop(){
            stopped=true;
            if(track!=null){track.pause();track.flush();}
            notifyAll();
        }
        synchronized void pause(boolean value){
            if(stopped)return;
            paused=value;
            if(track!=null){if(value)track.pause();else track.play();}
            notifyAll();
        }
        synchronized void ready() throws InterruptedException {
            while(paused && !stopped && foreground)wait();
            if(stopped || !foreground)throw new InterruptedException();
        }
        synchronized void open() throws Exception {
            ready();
            if(audio.requestAudioFocus(focus)!=AudioManager.AUDIOFOCUS_REQUEST_GRANTED)throw new IOException();
            int min=AudioTrack.getMinBufferSize(22050,AudioFormat.CHANNEL_OUT_MONO,AudioFormat.ENCODING_PCM_FLOAT);
            if(min<=0)throw new IOException();
            track=new AudioTrack.Builder().setAudioAttributes(ATTR).setAudioFormat(new AudioFormat.Builder()
                .setSampleRate(22050).setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                .setEncoding(AudioFormat.ENCODING_PCM_FLOAT).build())
                .setBufferSizeInBytes(Math.max(min,22050*4*2)).setTransferMode(AudioTrack.MODE_STREAM).build();
            track.play();
        }
        void play(float[] pcm)throws Exception{
            if(track==null)open();
            int offset=0;
            while(offset<pcm.length){
                int written;
                synchronized(this){
                    ready();
                    written=track.write(pcm,offset,pcm.length-offset,AudioTrack.WRITE_NON_BLOCKING);
                }
                if(written<0)throw new IOException();
                if(written==0)Thread.sleep(24);
                offset+=written;
                samples+=written;
            }
        }
        void drain()throws Exception{
            if(samples==0)throw new IOException();
            while(Integer.toUnsignedLong(track.getPlaybackHeadPosition())<samples){ready();Thread.sleep(30);}
        }
        synchronized void close(){
            stopped=true;
            if(track!=null){track.release();track=null;}
            audio.abandonAudioFocusRequest(focus);
        }
    }
    @PluginMethod public synchronized void read(PluginCall call){
        if(!foreground || current!=null || download!=null){call.reject("busy");return;}
        Playback p=new Playback(call.getString("id",""));
        current=p;
        worker.execute(()->{
            String error=null;
            try{
                Voice v=Voice.from(call);
                if(!verified(v)||!memory())throw new IOException();
                p.ready();
                try(PiperReader reader=new PiperReader(file(v),getContext().getAssets().open("voices/"+v.name+".json"),getContext())){
                    for(String part:call.getString("text","").split("(?<=[.!?…])\\s+|[\\r\\n]+")){
                        String rest=part.trim();
                        while(!rest.isEmpty()){
                            p.ready();
                            int end=rest.length();
                            if(end>125){end=rest.lastIndexOf(' ',125);if(end<30)end=125;}
                            reader.speak(rest.substring(0,end),p::play);
                            rest=rest.substring(end).trim();
                        }
                    }
                    p.drain();
                }
            }catch(InterruptedException ignored){
                // Stop and lifecycle changes are normal exits.
            }catch(Exception|LinkageError e){error="voice";}
            finally{p.close();current=null;}
            if(error==null)call.resolve();else call.reject(error);
        });
    }
    @PluginMethod public void control(PluginCall call){
        Playback p=current;
        if(p!=null && p.id.equals(call.getString("id",""))){
            switch(call.getString("action","stop")){
                case "pause":p.pause(true);break;
                case "resume":p.pause(false);break;
                default:p.stop();
            }
        }
        call.resolve();
    }
    @Override protected void handleOnResume(){foreground=true;}
    @Override protected void handleOnPause(){foreground=false;Playback p=current;if(p!=null)p.stop();}
    @Override protected void handleOnDestroy(){
        handleOnPause();
        ModelTransfer.Cancellation token=download;
        if(token!=null)token.interrupt();
        worker.shutdown();
    }
}
