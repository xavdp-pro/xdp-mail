package org.shaper.mail;

import java.io.*;
import java.net.*;
import java.util.concurrent.atomic.AtomicBoolean;

// The transport is synthetic. Any attempt to follow the redirect after a route change fails.
public final class ModelRouteTest {
    private static void check(boolean ok) {
        if (!ok) throw new AssertionError();
    }
    private static final class Reply extends HttpURLConnection {
        final boolean redirect;
        boolean closed;
        Reply(URL url, boolean redirect) { super(url); this.redirect=redirect; }
        public void connect() {}
        public void disconnect() { closed=true; }
        public boolean usingProxy() { return false; }
        public int getResponseCode(){ return redirect ? 302 : 200; }
        public String getHeaderField(String name){return "Location".equals(name) ? "/cdn" : null;}
        public long getContentLengthLong(){return 6;}
        public InputStream getInputStream(){
            return new ByteArrayInputStream(new byte[]{1,2,3,4,5,6}) {
                @Override public int read(byte[] b,int off,int len) {
                    return super.read(b,off,Math.min(len,3));
                }
            };
        }
    }

    public static void main(String[] args) throws Exception {
        check("wifi".equals(ModelTransfer.networkType(false,true,true,false)));
        check("cellular".equals(ModelTransfer.networkType(true,true,true,false)));
        check("metered".equals(ModelTransfer.networkType(false,false,true,false)));
        check("ethernet".equals(ModelTransfer.networkType(false,true,false,true)));
        check("metered".equals(ModelTransfer.networkType(false,false,false,false)));
        for (boolean cellular : new boolean[]{true,false}) {
            for (boolean metered : new boolean[]{true,false}) {
                check(ModelTransfer.refusal("cellular",cellular,metered).isEmpty()==cellular);
                check(ModelTransfer.refusal("metered",cellular,metered).isEmpty()==metered);
                for(String type:new String[]{"wifi","ethernet","other"})
                    check(ModelTransfer.refusal(type,cellular,metered).isEmpty());
                for(String type:new String[]{"offline","unknown",""})
                    check(!ModelTransfer.refusal(type,cellular,metered).isEmpty());
            }
        }
        URL url=new URL("https://example.test/model");
        for (boolean redirect:new boolean[]{true,false}) {
            File part=File.createTempFile("mail-route",".part");
            File target=new File(part.getAbsolutePath()+".model");
            Reply reply=new Reply(url,redirect);
            int[] checks={0};
            ModelTransfer transfer=new ModelTransfer(request->{
                check(request==url);
                return reply;
            },()->{
                if (++checks[0]>1) throw new IOException("changed");
            });
            try {
                transfer.install(url,part,target,6,"",new AtomicBoolean(),(n,s)->{});
                throw new AssertionError();
            } catch(IOException e) {
                check("changed".equals(e.getMessage()));
                check(reply.closed && checks[0]==2 && !target.exists());
                check(part.length()==(redirect?0:3));
            } finally {
                part.delete();
                target.delete();
            }
        }
        System.out.println("Network policy, redirect refusal and partial retention passed");
    }
}
