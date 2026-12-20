package org.shaper.mail;
import java.net.*;
import java.util.concurrent.*;
import java.io.*;
import java.nio.file.*;

public final class ModelStopTest {
    static final String HASH="bef57ec7f53a6d40beb640a780a639c83bc29ac8a9816f1fc6c5c6dcd93c4721";
    public static void main(String[] args) throws Exception {
        Path dir=Files.createTempDirectory("mail-stop-");
        File target=dir.resolve("file").toFile(), part=dir.resolve("file.part").toFile();
        URL url=URI.create("https://example.test/fixture").toURL();
        CountDownLatch reading=new CountDownLatch(1),disconnected=new CountDownLatch(1);
        ModelTransfer.Cancellation cancelled=new ModelTransfer.Cancellation();
        HttpURLConnection stream=new HttpURLConnection(url){
            public void connect(){}
            public void disconnect(){disconnected.countDown();}
            public boolean usingProxy(){return false;}
            public int getResponseCode(){return 200;}
            public long getContentLengthLong(){return 6;}
            public InputStream getInputStream(){
                return new InputStream(){
                    public int read() throws IOException{
                        reading.countDown();
                        try {disconnected.await(1800,TimeUnit.MILLISECONDS);}
                        catch(InterruptedException e){throw new IOException(e);}
                        throw new IOException("fixture read ended");
                    }
                };
            }
        };
        Files.writeString(target.toPath(),"old");
        ExecutorService pool=Executors.newSingleThreadExecutor();
        try{
            Future<Boolean> job=pool.submit(()->{
                try {return new ModelTransfer(u->stream).install(url,part,target,6,HASH,cancelled,(n,s)->{});}
                catch(IOException e){if(!cancelled.get())throw e;return false;}
            });
            if(!reading.await(3,TimeUnit.SECONDS))throw new AssertionError("no read");
            long start=System.nanoTime();
            if (!cancelled.request())throw new AssertionError("Cancellation refused");
            if(job.get(4,TimeUnit.SECONDS)||part.exists()||!"old".equals(Files.readString(target.toPath())))throw new AssertionError("replacement");
            System.out.println("cancel to install return: "+(System.nanoTime()-start)/1000000+" ms");
            if(!disconnected.await(1,TimeUnit.SECONDS) || System.nanoTime()-start>1200000000L)throw new AssertionError("Blocked read did not stop");
            ModelTransfer.Cancellation retry=new ModelTransfer.Cancellation();
            Files.writeString(part.toPath(),"abcdef");
            if(!ModelTransfer.finish(part,target,6,HASH,retry))throw new AssertionError("retry");
            if(retry.request() || retry.get())throw new AssertionError("too late to cancel");
            if(!ModelTransfer.verified(target,6,HASH))throw new AssertionError("damaged target");
        } finally {
            pool.shutdownNow();
            Files.deleteIfExists(part.toPath());
            Files.deleteIfExists(target.toPath());
            Files.delete(dir);
        }
    }
}
